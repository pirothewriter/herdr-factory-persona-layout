// factory-review mod의 changes-load.js(exec 주입 로더·안전 검사)를 앱 없이 검증한다. exec·readTextFile 은 가짜로 주입한다.
import { describe, expect, it } from "vitest";
import { isSafeRef, isSafeRepoPath, loadChanges, repoPathFor } from "../mods/factory-review/changes-load.js";

const FACTORY = "C:/f/factory";
const SLUG = "20261203-테스트";
const REPO = `${FACTORY}/.worktrees/herdr-custom-ui/${SLUG}`;

/**
 * 호출을 기록하는 가짜 exec. numstat·name-status 에 각각 응답한다.
 * @param {{ numstat?: string, nameStatus?: string, code?: number, stderr?: string, reject?: Error, stdout?: string }} [o]
 */
function fakeExec(o = {}) {
  /** @type {{ cmd: string, args: string[], opts: any }[]} */
  const calls = [];
  const exec = async (/** @type {string} */ cmd, /** @type {string[]} */ args, /** @type {any} */ opts) => {
    calls.push({ cmd, args, opts });
    if (o.reject) throw o.reject;
    if (o.code) return { code: o.code, stdout: "", stderr: o.stderr ?? "" };
    const stdout = o.stdout ?? (args.includes("--numstat") ? (o.numstat ?? "") : (o.nameStatus ?? ""));
    return { code: 0, stdout, stderr: "" };
  };
  return { exec, calls };
}

/** @param {Record<string, string | Error | null>} files */
function fakeRead(files) {
  /** @type {string[]} */
  const reads = [];
  const readTextFile = async (/** @type {string} */ p) => {
    reads.push(p);
    const v = files[p];
    if (v instanceof Error) throw v;
    return v === undefined ? null : v;
  };
  return { readTextFile, reads };
}

const NUM = "5\t1\tmods/a/x.js\n3\t0\ttests/x.test.mjs\n";
const NAME = "M\tmods/a/x.js\nA\ttests/x.test.mjs\n";

/** @param {Record<string, unknown>} [over] */
const base = (over = {}) => {
  const e = fakeExec({ numstat: NUM, nameStatus: NAME });
  const r = fakeRead({ [`${REPO}/mods/a/x.js`]: "export const a = 1;\n", [`${REPO}/tests/x.test.mjs`]: 'import { a } from "../mods/a/x.js";\n' });
  return { e, r, args: { exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug: SLUG, ...over } };
};

describe("안전 검사", () => {
  it("isSafeRef: 정상 값은 통과, 위험한 값은 거부", () => {
    expect(isSafeRef("main")).toBe(true);
    expect(isSafeRef("factory/20261203-x")).toBe(true);
    for (const bad of ["-x", "a..b", "a b", "a\nb", "a;b", "$(x)", "", "a".repeat(201)]) expect(isSafeRef(bad)).toBe(false);
    expect(isSafeRef("a".repeat(200))).toBe(true);
    expect(isSafeRef(undefined)).toBe(false);
    expect(isSafeRef(3)).toBe(false);
  });
  it("isSafeRepoPath: 비어 있지 않고 제어 문자·.. 구간·긴 값은 거부", () => {
    expect(isSafeRepoPath("C:/a/b c/한글")).toBe(true);
    for (const bad of ["a\\..\\b", "C:\\a\\..\\b", "", "a/../b", "..", "a\u0000b", "a\nb", "a".repeat(501)]) expect(isSafeRepoPath(bad)).toBe(false);
    expect(isSafeRepoPath("a".repeat(500))).toBe(true);
    expect(isSafeRepoPath("a..b/c")).toBe(true);
    expect(isSafeRepoPath(null)).toBe(false);
  });
});

describe("repoPathFor", () => {
  it("repoProp 이 안전하면 우선한다", () => {
    expect(repoPathFor({ factory: FACTORY, unit: "u", slug: SLUG, repoProp: "D:/other/repo" })).toBe("D:/other/repo");
  });
  it("안전하지 않은 repoProp 은 무시하고 worktree 경로를 쓴다", () => {
    expect(repoPathFor({ factory: FACTORY, unit: "u", slug: SLUG, repoProp: "a/../b" })).toBe(`${FACTORY}/.worktrees/u/${SLUG}`);
  });
  it("unit 기본값과 factory 끝 구분자 제거", () => {
    expect(repoPathFor({ factory: `${FACTORY}/`, slug: SLUG })).toBe(REPO);
    expect(repoPathFor({ factory: `${FACTORY}///`, unit: undefined, slug: SLUG })).toBe(REPO);
  });
  it("위험한 unit·slug 는 null", () => {
    expect(repoPathFor({ factory: FACTORY, unit: "a b", slug: SLUG })).toBeNull();
    expect(repoPathFor({ factory: FACTORY, unit: "a;b", slug: SLUG })).toBeNull();
    expect(repoPathFor({ factory: FACTORY, slug: "a;b" })).toBeNull();
    expect(repoPathFor({ factory: FACTORY, slug: "../x" })).toBeNull();
    expect(repoPathFor({ factory: FACTORY, slug: "" })).toBeNull();
  });
});

describe("exec 호출 형태", () => {
  it("git 을 args 배열·cwd=repo·timeout 과 함께 numstat, name-status 두 번 호출한다", async () => {
    const { e, args } = base({ timeout: 12345 });
    const r = await loadChanges(args);
    expect(r.phase).toBe("ready");
    expect(e.calls).toHaveLength(2);
    for (const c of e.calls) {
      expect(c.cmd).toBe("git");
      expect(Array.isArray(c.args)).toBe(true);
      expect(c.opts.cwd).toBe(REPO);
      expect(c.opts.timeout).toBe(12345);
      expect(c.args.slice(0, 4)).toEqual(["-c", "core.fsmonitor=false", "-c", "core.quotepath=false"]);
      expect(c.args).toContain("-M");
      expect(c.args[c.args.length - 1]).toBe("main...HEAD");
    }
    expect(e.calls.some((c) => c.args.includes("--numstat"))).toBe(true);
    expect(e.calls.some((c) => c.args.includes("--name-status"))).toBe(true);
    expect(e.calls.every((c) => c.args.every((a) => !/\s/.test(a) || a === "core.fsmonitor=false"))).toBe(true);
  });
  it("모델에 numstat 결과가 반영된다", async () => {
    const { args } = base();
    const r = await loadChanges(args);
    expect(r.model?.totals.files).toBe(2);
    expect(r.model?.base).toBe("main");
  });
});

describe("base 선택", () => {
  const flowPath = `${FACTORY}/doc/specs/${SLUG}/04-flow.json`;
  it("flow.base > baseProp > main", async () => {
    let t = base({ baseProp: "dev" });
    await loadChanges(t.args);
    expect(t.e.calls[0].args.at(-1)).toBe("dev...HEAD");

    t = base({ baseProp: "dev", readTextFile: fakeRead({ [flowPath]: JSON.stringify({ version: 1, base: "factory/parent" }) }).readTextFile });
    const r = await loadChanges(t.args);
    expect(t.e.calls[0].args.at(-1)).toBe("factory/parent...HEAD");
    expect(r.model?.base).toBe("factory/parent");
  });
  it("안전하지 않은 baseProp 은 noRepo 이고 exec 에 가지 않는다(main 으로 폴백하지 않음)", async () => {
    for (const bad of ["-x", "a..b", "a b", "a;b"]) {
      const t = base({ baseProp: bad });
      const r = await loadChanges(t.args);
      expect(r).toEqual({ phase: "noRepo", reason: "기준 브랜치 이름이 안전하지 않습니다" });
      expect(t.e.calls).toHaveLength(0);
    }
  });
  it("flow 의 base 가 validateFlow 에서 걸러지면 없는 것으로 보고 baseProp 을 쓴다", async () => {
    const t = base({ baseProp: "dev", readTextFile: fakeRead({ [flowPath]: JSON.stringify({ version: 1, base: "-x" }) }).readTextFile });
    const r = await loadChanges(t.args);
    expect(r.phase).toBe("ready");
    expect(t.e.calls[0].args.at(-1)).toBe("dev...HEAD");
  });
});

describe("실패 경로", () => {
  it("code≠0 → noRepo + stderr 첫 줄", async () => {
    const e = fakeExec({ code: 128, stderr: "fatal: not a git repository\nsecond" });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r).toEqual({ phase: "noRepo", reason: "fatal: not a git repository" });
  });
  it("code≠0 이고 stderr 가 비면 기본 이유", async () => {
    const e = fakeExec({ code: 1 });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r).toEqual({ phase: "noRepo", reason: "변경을 읽지 못했습니다" });
  });
  it("reject(없는 cwd) → worktree가 없습니다, 예외 없음", async () => {
    const e = fakeExec({ reject: new Error("cannot run git: 디렉터리 이름이 올바르지 않습니다") });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.phase).toBe("noRepo");
    expect(r.reason).toBe("worktree가 없습니다");
  });
  it("reject(timeout) → noRepo", async () => {
    const e = fakeExec({ reject: new Error("git took longer than 0.001 s and was stopped") });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.phase).toBe("noRepo");
    expect(r.reason).not.toBe("worktree가 없습니다");
    expect(typeof r.reason).toBe("string");
  });
  it("flow 의 위험한 base 와 baseProp 이 모두 위험하면 noRepo 이고 exec 에 가지 않는다", async () => {
    const flowPath = `${FACTORY}/doc/specs/${SLUG}/04-flow.json`;
    const t = base({ baseProp: "a..b", readTextFile: fakeRead({ [flowPath]: JSON.stringify({ version: 1, base: "-x" }) }).readTextFile });
    const r = await loadChanges(t.args);
    expect(r.phase).toBe("noRepo");
    expect(t.e.calls).toHaveLength(0);
  });
  it("8 MiB 로 잘린 stdout 은 noRepo", async () => {
    const e = fakeExec({ stdout: "x".repeat(8388608) });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.phase).toBe("noRepo");
    expect(r.reason).toContain("너무 큽니다");
  });
  it("8 MiB 경계: 8388607 바이트는 ready, 8388608 은 noRepo", async () => {
    for (const [n, phase] of /** @type {const} */ ([[8388607, "ready"], [8388608, "noRepo"]])) {
      const e = fakeExec({ stdout: "x".repeat(n) });
      const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
      expect(r.phase).toBe(phase);
    }
  });
  it("빈 stdout 은 ready", async () => {
    const e = fakeExec({ stdout: "" });
    const r = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.phase).toBe("ready");
  });
  it("exec 가 이상한 값을 돌려줘도 예외 없이 noRepo", async () => {
    const r = await loadChanges({ exec: /** @type {any} */ (async () => null), readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.phase).toBe("noRepo");
  });
});

describe("flow 읽기", () => {
  const flowPath = `${FACTORY}/doc/specs/${SLUG}/04-flow.json`;
  it("없음(null) → flow null, errors 오염 없음", async () => {
    const { args } = base();
    const r = await loadChanges(args);
    expect(r.model?.flow).toBeNull();
    expect(r.model?.errors).toEqual([]);
  });
  it("깨진 JSON → errors 에 기록하고 ready", async () => {
    const { args } = base({ readTextFile: fakeRead({ [flowPath]: "{not json" }).readTextFile });
    const r = await loadChanges(args);
    expect(r.phase).toBe("ready");
    expect(r.model?.flow).toBeNull();
    expect(r.model?.errors.some((x) => x.includes("04-flow.json"))).toBe(true);
  });
  it("읽기 reject(1 MiB 초과) → errors 에 기록하고 ready", async () => {
    const { args } = base({ readTextFile: fakeRead({ [flowPath]: new Error("too big") }).readTextFile });
    const r = await loadChanges(args);
    expect(r.phase).toBe("ready");
    expect(r.model?.errors.some((x) => x.includes("04-flow.json"))).toBe(true);
  });
  it("정상 → flow·states·unverified 가 모델에 들어간다", async () => {
    const json = { version: 1, flow: [{ text: "시작" }], states: [{ from: "a", to: "b" }], unverified: ["미확인"] };
    const { args } = base({ readTextFile: fakeRead({ [flowPath]: JSON.stringify(json) }).readTextFile });
    const r = await loadChanges(args);
    expect(r.model?.flow).toEqual([{ text: "시작" }]);
    expect(r.model?.states).toEqual([{ from: "a", to: "b" }]);
    expect(r.model?.unverified).toEqual(["미확인"]);
  });
  it("validateFlow 오류(version 틀림)는 errors 로", async () => {
    const { args } = base({ readTextFile: fakeRead({ [flowPath]: JSON.stringify({ version: 2 }) }).readTextFile });
    const r = await loadChanges(args);
    expect(r.phase).toBe("ready");
    expect(r.model?.flow).toBeNull();
    expect(r.model?.errors.length).toBeGreaterThan(0);
  });
});

describe("본문 읽기", () => {
  it("변경된 .js·.mjs 만 repo 기준 경로로 읽고 그래프·짝이 만들어진다", async () => {
    const { r, args } = base();
    const res = await loadChanges(args);
    expect(r.reads).toContain(`${REPO}/mods/a/x.js`);
    expect(r.reads).toContain(`${REPO}/tests/x.test.mjs`);
    expect(res.model?.reading[0]).toMatchObject({ path: "mods/a/x.js", test: "tests/x.test.mjs", untested: false });
  });
  it("읽기 reject·null 은 errors 로 가고 전체는 ready", async () => {
    const e = fakeExec({ numstat: NUM, nameStatus: NAME });
    const r = fakeRead({ [`${REPO}/mods/a/x.js`]: new Error("1 MiB 초과") }); // 테스트 파일은 null
    const res = await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug: SLUG });
    expect(res.phase).toBe("ready");
    expect(res.model?.errors.length).toBeGreaterThanOrEqual(2);
    expect(res.model?.errors.some((x) => x.includes("mods/a/x.js"))).toBe(true);
    expect(res.model?.errors.some((x) => x.includes("tests/x.test.mjs"))).toBe(true);
  });
  it("삭제(D)된 파일은 읽지 않고 빈 문자열로 처리해 errors 를 오염시키지 않는다", async () => {
    const e = fakeExec({ numstat: "0\t4\tmods/a/gone.js\n1\t0\tmods/a/x.js\n", nameStatus: "D\tmods/a/gone.js\nM\tmods/a/x.js\n" });
    const r = fakeRead({ [`${REPO}/mods/a/x.js`]: "export const a = 1;\n" });
    const res = await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug: SLUG });
    expect(res.phase).toBe("ready");
    expect(r.reads).not.toContain(`${REPO}/mods/a/gone.js`);
    expect(res.model?.errors).toEqual([]);
  });
  it("동시 읽기는 한 번에 최대 8개", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `mods/a/f${i}.js`);
    const e = fakeExec({ numstat: names.map((n) => `1\t0\t${n}`).join("\n") + "\n", nameStatus: names.map((n) => `M\t${n}`).join("\n") + "\n" });
    /** @type {string[]} */
    const reads = [];
    let active = 0;
    let peak = 0;
    const readTextFile = async (/** @type {string} */ p) => {
      if (p.endsWith("04-flow.json")) return null;
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return "export {};\n";
    };
    const res = await loadChanges({ exec: e.exec, readTextFile: async (p) => (reads.push(p), readTextFile(p)), factory: FACTORY, slug: SLUG });
    expect(res.phase).toBe("ready");
    for (const n of names) expect(reads).toContain(`${REPO}/${n}`);
    expect(res.model?.errors).toEqual([]);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(8);
  });
});

describe("주입 경로·방어 보강", () => {
  const flowPath = `${FACTORY}/doc/specs/${SLUG}/04-flow.json`;
  it("readFlow 가 flow 를 주면 readTextFile 은 04-flow.json 을 읽지 않는다", async () => {
    const e = fakeExec({ numstat: NUM, nameStatus: NAME });
    const r = fakeRead({});
    const readFlow = async () => JSON.stringify({ version: 1, flow: [{ text: "주입" }] });
    const res = await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug: SLUG, readFlow });
    expect(res.model?.flow).toEqual([{ text: "주입" }]);
    expect(r.reads.some((x) => x.endsWith("04-flow.json"))).toBe(false);
  });
  it("exec 가 동기 throw 해도 예외 없이 noRepo", async () => {
    const exec = /** @type {any} */ (() => {
      throw new Error("boom");
    });
    const res = await loadChanges({ exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG });
    expect(res.phase).toBe("noRepo");
  });
  it("비 JS 파일(README.md)은 읽지 않는다", async () => {
    const e = fakeExec({ numstat: "1\t0\tREADME.md\n1\t0\tmods/a/x.js\n", nameStatus: "M\tREADME.md\nM\tmods/a/x.js\n" });
    const r = fakeRead({ [`${REPO}/mods/a/x.js`]: "export {};\n" });
    await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug: SLUG });
    expect(r.reads.some((x) => x.endsWith("README.md"))).toBe(false);
    expect(r.reads).toContain(`${REPO}/mods/a/x.js`);
  });
  it("readTextFile 이 동기 throw 해도 예외가 전파되지 않고, 못 읽은 파일은 errors 로 간다", async () => {
    const e = fakeExec({ numstat: NUM, nameStatus: NAME });
    const readTextFile = /** @type {any} */ (() => {
      throw new Error("boom");
    });
    const res = await loadChanges({ exec: e.exec, readTextFile, factory: FACTORY, slug: SLUG });
    expect(res.phase).toBe("ready");
    expect(res.model?.errors.length).toBeGreaterThan(0);
  });
  it("factory 끝 구분자가 있어도 04-flow.json 경로가 정상", async () => {
    const e = fakeExec({ numstat: NUM, nameStatus: NAME });
    const r = fakeRead({ [flowPath]: JSON.stringify({ version: 1, flow: [{ text: "경로" }] }) });
    const res = await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: `${FACTORY}/`, slug: SLUG });
    expect(r.reads).toContain(flowPath);
    expect(res.model?.flow).toEqual([{ text: "경로" }]);
  });
});

describe("주입 방어", () => {
  it("셸 메타 문자 slug·unit 은 exec·readTextFile 까지 가지 않는다", async () => {
    for (const slug of ["a;b", "$(x)", "a b", "../x"]) {
      const e = fakeExec({ numstat: NUM, nameStatus: NAME });
      const r = fakeRead({});
      const res = await loadChanges({ exec: e.exec, readTextFile: r.readTextFile, factory: FACTORY, slug });
      expect(res.phase).toBe("noRepo");
      expect(e.calls).toHaveLength(0);
      expect(r.reads).toHaveLength(0);
    }
    const e = fakeExec();
    const res = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: SLUG, unit: "u;rm" });
    expect(res.phase).toBe("noRepo");
    expect(e.calls).toHaveLength(0);
  });
  it("위험한 slug 는 안전한 repoProp 이 있어도 막힌다", async () => {
    const e = fakeExec();
    const res = await loadChanges({ exec: e.exec, readTextFile: fakeRead({}).readTextFile, factory: FACTORY, slug: "a;b", repoProp: "D:/ok" });
    expect(res.phase).toBe("noRepo");
    expect(e.calls).toHaveLength(0);
  });
  it("repoProp 은 cwd 로 쓰이고 위험하면 worktree 경로로 대체된다", async () => {
    const t = base({ repoProp: "D:/ok/repo" });
    await loadChanges(t.args);
    expect(t.e.calls[0].opts.cwd).toBe("D:/ok/repo");
  });
});

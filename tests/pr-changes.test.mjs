// scripts/pr-changes.mjs CLI를 임시 폴더의 실제 git 저장소에서 실행해 검증한다. 전역 git 설정·실제 설정 폴더는 건드리지 않는다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildChangeModel } from "../mods/factory-review/changes.js";

const CLI = fileURLToPath(new URL("../scripts/pr-changes.mjs", import.meta.url));
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "NUL", GIT_CONFIG_SYSTEM: "NUL", GIT_CONFIG_NOSYSTEM: "1" };

/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", env: GIT_ENV });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
/** @param {string} repo @param {string} rel @param {string} body */
const put = (repo, rel, body) => {
  const p = join(repo, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, body);
};
/** @param {string[]} args */
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: GIT_ENV });
/** @param {string} out */
const parse = (out) => JSON.parse(out);

/** @type {string} */
let tmp;
/** @type {string} */
let repo;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "pr-changes-"));
  repo = join(tmp, "repo");
  mkdirSync(repo);
  git(repo, ["init", "-q", "-b", "main"]);
  put(repo, "README.md", "# r\n");
  put(repo, "src/gone.js", "export const g = 1;\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "init"]);
  // feat1: main 위에 한 단계
  git(repo, ["checkout", "-q", "-b", "feat1"]);
  put(repo, "src/a.js", "export const a = 1;\n");
  put(repo, "src/b.js", 'import { a } from "./a.js";\nexport const b = a;\n');
  put(repo, "tests/b.test.mjs", 'import { b } from "../src/b.js";\nb;\n');
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "feat1"]);
  // feat2: feat1 위에 쌓음. 한글 경로 추가 + 파일 삭제
  git(repo, ["checkout", "-q", "-b", "feat2"]);
  put(repo, "문서/한글 파일.md", "안녕\n");
  git(repo, ["rm", "-q", "src/gone.js"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "feat2"]);
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const KEYS = Object.keys(buildChangeModel({ numstat: "", nameStatus: "" })).sort();

describe("pr-changes CLI", () => {
  it("정상: 종료 코드 0, 한 줄 JSON, ChangeModel과 키 집합 동일", () => {
    const r = run(["--repo", repo, "--base", "main"]);
    expect(r.status).toBe(0);
    expect(r.stdout.trim().split("\n")).toHaveLength(1);
    const m = parse(r.stdout);
    expect(Object.keys(m).sort()).toEqual(KEYS);
    expect(m.base).toBe("main");
    expect(m.head).toMatch(/^[0-9a-f]{4,}$/);
    expect(m.files.map((/** @type {{path:string}} */ x) => x.path)).toContain("src/a.js");
    expect(m.totals.files).toBe(m.files.length);
  });

  it("쌓인 브랜치: base=부모 브랜치면 이 브랜치 몫만", () => {
    const m = parse(run(["--repo", repo, "--base", "feat1"]).stdout);
    const paths = m.files.map((/** @type {{path:string}} */ x) => x.path).sort();
    expect(paths).toEqual(["src/gone.js", "문서/한글 파일.md"].sort());
  });

  it("한글 경로가 따옴표·이스케이프 없이 나온다", () => {
    const m = parse(run(["--repo", repo, "--base", "feat1"]).stdout);
    const paths = m.files.map((/** @type {{path:string}} */ x) => x.path);
    expect(paths).toContain("문서/한글 파일.md");
    expect(paths.some((/** @type {string} */ p) => p.includes("\\") || p.includes('"'))).toBe(false);
  });

  it("삭제된 .js 파일이 있는 PR에서 errors가 비어 있다", () => {
    const r = run(["--repo", repo, "--base", "feat1"]);
    expect(r.status).toBe(0);
    const m = parse(r.stdout);
    expect(m.files.find((/** @type {{path:string}} */ x) => x.path === "src/gone.js").status).toBe("D");
    expect(m.errors).toEqual([]);
  });

  it("사용 오류는 종료 코드 2", () => {
    for (const args of [
      [],
      ["--repo"],
      ["--repo", repo, "--bogus"],
      ["--repo", repo, "--base", "-x"],
      ["--repo", repo, "--base", "a..b"],
      ["--repo", repo, "--base", "a b"],
      ["--repo", repo, "--base"],
      // L2 지적 P2: 셸 메타 문자·git 리비전 문법도 안전 검사 정규식에서 걸러진다
      ["--repo", repo, "--base", "a;b"],
      ["--repo", repo, "--base", "a$(x)"],
      ["--repo", repo, "--base", "main~1"],
      ["--repo", repo, "--base", "a:b"],
      ["--repo", repo, "--base", "a^b"],
    ]) {
      const r = run(args);
      expect(r.status, JSON.stringify(args)).toBe(2);
      expect(r.stdout).toBe("");
    }
  });

  // 존재 이유: L2 지적 P1 — base 가 HEAD 의 조상이 아니게 앞서간 경우 3점(base...HEAD)은 분기점 이후 이 브랜치 몫만 낸다.
  // 2점(base..HEAD)으로 바꾸면 main 에만 있는 커밋의 파일(c.js)까지 섞여 나온다.
  it("base가 앞서간 경우 3점 diff: main에만 있는 변경이 섞이지 않는다", () => {
    const r2 = join(tmp, "diverged");
    mkdirSync(r2);
    git(r2, ["init", "-q", "-b", "main"]);
    put(r2, "a.txt", "a-content");
    git(r2, ["add", "-A"]);
    git(r2, ["commit", "-q", "-m", "init"]);
    git(r2, ["checkout", "-q", "-b", "feat"]);
    put(r2, "b.txt", "b-content");
    git(r2, ["add", "-A"]);
    git(r2, ["commit", "-q", "-m", "b"]);
    git(r2, ["checkout", "-q", "main"]);
    put(r2, "c.txt", "c-content");
    git(r2, ["add", "-A"]);
    git(r2, ["commit", "-q", "-m", "c"]);
    git(r2, ["checkout", "-q", "feat"]);
    const m = parse(run(["--repo", r2, "--base", "main"]).stdout);
    expect(m.files.map((/** @type {{path:string}} */ x) => x.path)).toEqual(["b.txt"]);
  });

  // 존재 이유: L2 지적 P2 — 이름 변경은 -M 으로 R 한 건(oldPath 포함)이 되어야 한다. -M 이 빠지면 삭제+추가 두 건이 된다.
  it("이름 변경은 R 한 건과 oldPath", () => {
    const r3 = join(tmp, "renamed");
    mkdirSync(r3);
    git(r3, ["init", "-q", "-b", "main"]);
    put(r3, "old/name.txt", "line1 line2 line3 line4 same-content-for-rename-detection");
    git(r3, ["add", "-A"]);
    git(r3, ["commit", "-q", "-m", "init"]);
    git(r3, ["checkout", "-q", "-b", "feat"]);
    git(r3, ["mv", "old/name.txt", "old/renamed.txt"]);
    git(r3, ["commit", "-q", "-m", "mv"]);
    const m = parse(run(["--repo", r3, "--base", "main"]).stdout);
    expect(m.files).toHaveLength(1);
    expect(m.files[0]).toMatchObject({ status: "R", path: "old/renamed.txt", oldPath: "old/name.txt" });
  });

  it("git 실패는 종료 코드 4와 stderr 한 줄 이상", () => {
    const notRepo = join(tmp, "plain");
    mkdirSync(notRepo);
    const a = run(["--repo", notRepo, "--base", "main"]);
    expect(a.status).toBe(4);
    expect(a.stderr.trim().length).toBeGreaterThan(0);
    const b = run(["--repo", repo, "--base", "no-such-branch"]);
    expect(b.status).toBe(4);
    expect(b.stderr.trim().length).toBeGreaterThan(0);
  });

  it("flow 처리: 정상 · 파일 없음 · 깨진 JSON", () => {
    const good = join(tmp, "flow.json");
    writeFileSync(good, JSON.stringify({ version: 1, flow: [{ text: "단계 하나", files: ["src/a.js"] }], unverified: ["미확인 항목"] }));
    const m1 = parse(run(["--repo", repo, "--base", "main", "--flow", good]).stdout);
    expect(m1.flow).toEqual([{ text: "단계 하나", files: ["src/a.js"] }]);
    expect(m1.unverified).toEqual(["미확인 항목"]);

    const r2 = run(["--repo", repo, "--base", "main", "--flow", join(tmp, "nope.json")]);
    expect(r2.status).toBe(0);
    const m2 = parse(r2.stdout);
    expect(m2.flow).toBeNull();
    expect(m2.errors.length).toBeGreaterThan(0);

    const bad = join(tmp, "bad.json");
    writeFileSync(bad, "{not json");
    const r3 = run(["--repo", repo, "--base", "main", "--flow", bad]);
    expect(r3.status).toBe(0);
    const m3 = parse(r3.stdout);
    expect(m3.flow).toBeNull();
    expect(m3.errors.length).toBeGreaterThan(0);
  });

  it("base 우선순위: --base → flow.base → main", () => {
    const flowPath = join(tmp, "flow-base.json");
    writeFileSync(flowPath, JSON.stringify({ version: 1, base: "feat1", flow: [{ text: "x" }] }));
    expect(parse(run(["--repo", repo, "--flow", flowPath]).stdout).base).toBe("feat1");
    expect(parse(run(["--repo", repo, "--base", "main", "--flow", flowPath]).stdout).base).toBe("main");
    expect(parse(run(["--repo", repo]).stdout).base).toBe("main");
  });
});

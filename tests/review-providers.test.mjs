// factory-review provider를 앱·파일 시스템 없이 검증한다. read는 맵 기반 가짜를 주입한다(실제 파일 경계는 지나지 않는다).
// 합성 fixture는 tests/fixtures/review-합성/, 실제 증거를 정리한 사본은 tests/fixtures/review-실제사본/.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { fromGithubPr, github, localEvidence } from "../mods/factory-review/providers.js";

/** @typedef {import("../mods/factory-review/providers.js").ProviderContext} ProviderContext */

const SLUG = "합성-slug";
const ROOT = "/합성/팩토리";
const TODAY = "20261202";

/** @param {string} dir @param {string} name */
const fixture = (dir, name) => fs.readFileSync(new URL(`./fixtures/${dir}/${name}`, import.meta.url), "utf8");
/** @param {string} name */
const synth = (name) => fixture("review-합성", name);
/** @param {string} name */
const real = (name) => fixture("review-실제사본", name);

/** @param {string} id */
const evPath = (id) => `${ROOT}/logs/evidence/${SLUG}/${id}.json`;
const TASKS_PATH = `${ROOT}/doc/specs/${SLUG}/03-tasks.md`;
const RUNS_PATH = `${ROOT}/logs/runs/${TODAY}.jsonl`;

/** 합성 fixture 전체를 올린 맵(값이 Error면 reject, null이면 파일 없음) @returns {Map<string, string|null|Error>} */
function synthMap() {
  return new Map(/** @type {[string, string|null|Error][]} */ ([
    [TASKS_PATH, synth("03-tasks-합성.md")],
    [evPath("1.1"), synth("증거-1.1-합성.json")],
    [evPath("1.2"), synth("증거-1.2-합성.json")],
    [evPath("1.3"), null],
    [evPath("1.4"), new Error("File exceeds 1 MiB limit")],
    [evPath("1.5"), "{ 깨진 json"],
    [evPath("1.6"), new Error("EACCES")],
    [evPath("9.9"), synth("증거-미등록-합성.json")],
    [`${ROOT}/logs/evidence/${SLUG}/herdr-custom-ui-fast.json`, "{}"],
    [`${ROOT}/logs/evidence/${SLUG}/herdr-custom-ui-gate.json`, "{}"],
    [`${ROOT}/logs/evidence/${SLUG}/_budget.json`, "{}"],
    [RUNS_PATH, synth("런로그-합성.jsonl")],
  ]));
}

/**
 * 맵 기반 가짜 컨텍스트. 읽은 경로를 reads에 쌓는다(맵에 없는 경로는 null).
 * @param {Map<string, string|null|Error>} map
 * @param {Partial<ProviderContext>=} over
 * @returns {{ ctx: ProviderContext, reads: string[] }}
 */
function makeCtx(map, over = {}) {
  /** @type {string[]} */
  const reads = [];
  /** @type {ProviderContext} */
  const ctx = {
    factory: ROOT,
    slug: SLUG,
    today: TODAY,
    read: async (path) => {
      reads.push(path);
      const v = map.get(path);
      if (v instanceof Error) throw v;
      return v === undefined ? null : v;
    },
    ...over,
  };
  return { ctx, reads };
}

describe("localEvidence (합성 fixture)", () => {
  it("합성 정상 slug는 03-tasks.md 순서대로 모델을 만든다", async () => {
    const { ctx } = makeCtx(synthMap());
    const m = await localEvidence.load(ctx);
    expect(m.source).toBe("local-evidence");
    expect(m.slug).toBe(SLUG);
    expect(m.tasks.map((t) => t.id)).toEqual(["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"]);
    const [t11, t12] = m.tasks;
    expect(t11).toMatchObject({ review: "pass", answer: "mergeable", stage: "L2", redGreen: "red→green", files: 2, status: "completed" });
    expect(t11.strength).toEqual({ required: "S2", achieved: "S2" });
    expect(t12).toMatchObject({ review: "fix", answer: "fix-then-merge", failures: 2, status: "in_progress" });
    expect(t12.findings.map((f) => [f.sev, f.status, f.file, f.line])).toEqual([["P1", "open", "mods/b.js", 7]]);
    expect(m.verdict.label).toBe("BLOCKED");
    expect(m.stats.open).toEqual({ P0: 0, P1: 1, P2: 0 });
    expect(m.stats.escalations).toBe(2);
    expect(m.files).toEqual(["mods/a.js", "mods/b.js", "tests/a.test.mjs"]);
  });

  it("합성 증거 없는 task도 목록에 나오고 review는 none이다", async () => {
    const { ctx } = makeCtx(synthMap());
    const m = await localEvidence.load(ctx);
    const t = m.tasks.find((x) => x.id === "1.3");
    expect(t).toBeDefined();
    expect(t).toMatchObject({ review: "none", stage: null, answer: null, status: "pending", title: "합성 증거 없는 task" });
    expect(m.notes.some((n) => n.startsWith("1.3:"))).toBe(false);
  });

  it("합성 03-tasks.md에 없는 증거 파일과 fast·gate·budget 파일은 읽지 않고 무시한다", async () => {
    const { ctx, reads } = makeCtx(synthMap());
    const m = await localEvidence.load(ctx);
    expect(reads).not.toContain(evPath("9.9"));
    expect(reads.some((p) => /fast\.json|gate\.json|_budget\.json/.test(p))).toBe(false);
    expect(m.tasks.some((t) => t.id === "9.9")).toBe(false);
    expect(m.stats.open.P0).toBe(0);
    expect(reads).toEqual([TASKS_PATH, ...["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"].map(evPath), RUNS_PATH]);
  });

  it("합성 파일별 오류(너무 큼·JSON 깨짐·읽기 실패)는 그 task만 영향을 준다", async () => {
    const { ctx } = makeCtx(synthMap());
    const m = await localEvidence.load(ctx);
    expect(m.notes).toContain("1.4: 너무 큼");
    expect(m.notes).toContain("1.5: 읽지 못함");
    expect(m.notes).toContain("1.6: 읽지 못함");
    for (const id of ["1.4", "1.5", "1.6"]) expect(m.tasks.find((t) => t.id === id)).toMatchObject({ review: "none", stage: null });
    expect(m.tasks.find((t) => t.id === "1.4")?.status).toBe("completed");
    expect(m.tasks.find((t) => t.id === "1.1")?.review).toBe("pass");
    expect(m.tasks.find((t) => t.id === "1.2")?.review).toBe("fix");
  });

  it("합성 같은 batch 안에서 reject가 나도 다른 task 결과는 남는다", async () => {
    const map = synthMap();
    map.set(evPath("1.1"), new Error("boom"));
    const m = await localEvidence.load(makeCtx(map).ctx);
    expect(m.notes).toContain("1.1: 읽지 못함");
    expect(m.tasks.find((t) => t.id === "1.2")?.review).toBe("fix");
  });

  it("합성 무시한 지적 문구는 buildModel이 한 번만 쓴다(중복 없음)", async () => {
    const m = await localEvidence.load(makeCtx(synthMap()).ctx);
    expect(m.notes.filter((n) => n.includes("무시한 지적"))).toEqual(["무시한 지적 1건"]);
  });

  it("합성 03-tasks.md가 없으면 EMPTY와 안내만 돌려준다", async () => {
    const map = synthMap();
    map.set(TASKS_PATH, null);
    const { ctx, reads } = makeCtx(map);
    const m = await localEvidence.load(ctx);
    expect(m.verdict.label).toBe("EMPTY");
    expect(m.tasks).toEqual([]);
    expect(m.notes).toEqual(["03-tasks.md 없음"]);
    expect(reads).toEqual([TASKS_PATH]);
  });

  it("합성 03-tasks.md 읽기가 reject돼도 예외 없이 EMPTY", async () => {
    const map = synthMap();
    map.set(TASKS_PATH, new Error("EACCES"));
    const m = await localEvidence.load(makeCtx(map).ctx);
    expect(m.verdict.label).toBe("EMPTY");
    expect(m.notes).toEqual(["03-tasks.md 읽지 못함"]);
  });

  it("합성 안전하지 않은 slug는 아무것도 읽지 않고 안내 모델을 돌려준다", async () => {
    for (const slug of ["../밖", "a/b", "a\\b", "", "공 백", "a:b"]) {
      const { ctx, reads } = makeCtx(synthMap(), { slug });
      const m = await localEvidence.load(ctx);
      expect(reads).toEqual([]);
      expect(m.verdict.label).toBe("EMPTY");
      expect(m.notes).toEqual(["안전하지 않은 slug"]);
    }
  });

  it("합성 증거는 최대 4개씩 묶음으로 순차 읽고 결과는 task 순서를 지킨다", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `1.${i + 1}`);
    const md = ids.map((id) => `### Task ${id}: 합성 ${id}\n**Status:** ✅ completed\n`).join("\n");
    /** @type {string[]} */
    const events = [];
    let inFlight = 0;
    let maxInFlight = 0;
    /** @type {ProviderContext} */
    const ctx = {
      factory: `${ROOT}\\`,
      slug: SLUG,
      read: async (path) => {
        if (path === TASKS_PATH) return md;
        const id = /([^/]+)\.json$/.exec(path)?.[1] ?? "?";
        events.push(`start ${id}`);
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        // 뒤쪽 id일수록 먼저 끝나게 해 결과 순서가 읽기 완료 순서가 아님을 확인한다.
        await new Promise((r) => setTimeout(r, 20 - Number(id.split(".")[1])));
        inFlight--;
        events.push(`end ${id}`);
        return JSON.stringify({ judgments: [{ level: "L2", answer: id === "1.7" ? "rework" : "mergeable" }] });
      },
    };
    const m = await localEvidence.load(ctx);
    expect(m.tasks.map((t) => t.id)).toEqual(ids);
    expect(maxInFlight).toBe(4);
    expect(m.tasks.map((t) => t.review)).toEqual(ids.map((id) => (id === "1.7" ? "fix" : "pass")));
    // 다음 묶음의 첫 읽기는 앞 묶음이 모두 끝난 뒤에 시작한다.
    for (const [first, prevLast] of [["1.5", ["1.1", "1.2", "1.3", "1.4"]], ["1.9", ["1.5", "1.6", "1.7", "1.8"]]]) {
      const startIdx = events.indexOf(`start ${first}`);
      for (const p of prevLast) expect(events.indexOf(`end ${p}`)).toBeLessThan(startIdx);
    }
  });

  it("합성 런 로그 읽기 실패는 escalation만 0으로 두고 task는 그대로다", async () => {
    const map = synthMap();
    map.set(RUNS_PATH, new Error("File exceeds 1 MiB limit"));
    const m = await localEvidence.load(makeCtx(map).ctx);
    expect(m.stats.escalations).toBe(0);
    expect(m.notes).toContain("escalation 읽지 못함");
    expect(m.tasks.find((t) => t.id === "1.2")?.review).toBe("fix");
    expect(m.verdict.label).toBe("BLOCKED");
  });

  it("합성 런 로그가 없거나 today가 없으면 escalation 0이고 안내도 없다", async () => {
    const map = synthMap();
    map.set(RUNS_PATH, null);
    const m1 = await localEvidence.load(makeCtx(map).ctx);
    expect(m1.stats.escalations).toBe(0);
    expect(m1.notes.some((n) => n.includes("escalation"))).toBe(false);
    const { ctx, reads } = makeCtx(synthMap(), { today: undefined });
    const m2 = await localEvidence.load(ctx);
    expect(m2.stats.escalations).toBe(0);
    expect(reads.some((p) => p.includes("/logs/runs/"))).toBe(false);
  });

  it("합성 factory 끝의 구분자는 정규화해 경로를 잇는다", async () => {
    for (const factory of [`${ROOT}/`, `${ROOT}\\`, `${ROOT}//`]) {
      const { ctx, reads } = makeCtx(synthMap(), { factory });
      await localEvidence.load(ctx);
      expect(reads[0]).toBe(TASKS_PATH);
    }
  });
});

describe("localEvidence (실제사본: 이 저장소 증거를 정리한 사본)", () => {
  it("실제사본 증거 필드 구성(judgments·attempts·strength)을 통과한다", async () => {
    const slug = "20261202-사본-slug";
    const md = "### Task 2.4: factory-files mod skeleton\n**Status:** ✅ completed\n\n### Task 4.1: model.js 단계 A\n**Status:** ✅ completed\n";
    const map = new Map([
      [`${ROOT}/doc/specs/${slug}/03-tasks.md`, md],
      [`${ROOT}/logs/evidence/${slug}/2.4.json`, real("2.4.json")],
      [`${ROOT}/logs/evidence/${slug}/4.1.json`, real("4.1.json")],
    ]);
    const m = await localEvidence.load(makeCtx(map, { slug, today: undefined }).ctx);
    expect(m.notes).toEqual([]);
    const [a, b] = m.tasks;
    expect(a).toMatchObject({ id: "2.4", stage: "human", answer: "approve", review: "pass", redGreen: "n/a", files: 7, rounds: 3 });
    expect(a.strength).toEqual({ required: "S2", achieved: null });
    expect(a.findings).toHaveLength(4);
    expect(b).toMatchObject({ id: "4.1", stage: "L3", answer: "mergeable", review: "pass", redGreen: "red→green", files: 3, rounds: 3 });
    expect(b.strength).toEqual({ required: "S2", achieved: "S2" });
    expect(b.findings).toHaveLength(3);
    expect(m.verdict.label).toBe("READY");
  });

  it("실제사본에는 excerpt와 절대 경로가 없다", () => {
    for (const name of ["2.4.json", "4.1.json"]) {
      const text = real(name);
      expect(text).not.toContain('"excerpt"');
      expect(text).not.toMatch(/[A-Za-z]:[\\/]|\/c\/|\/Users\/|\\\\/);
    }
  });
});

describe("github provider", () => {
  it("합성 github load는 예외 없이 미설정 안내 EMPTY를 돌려준다", async () => {
    const m = await github.load(makeCtx(new Map()).ctx);
    expect(github.id).toBe("github");
    expect(m.source).toBe("github");
    expect(m.verdict.label).toBe("EMPTY");
    expect(m.notes).toEqual(["github provider 미설정"]);
  });

  it("합성(gh 실제 형식 미확인) fromGithubPr: reviewDecision을 판정 라벨로 옮긴다", () => {
    /** @param {unknown} reviewDecision */
    const pr = (reviewDecision) => ({
      number: 12,
      title: "합성 PR",
      reviewDecision,
      files: [{ path: "b.js" }, { path: "a.js" }, { path: "a.js" }],
      reviews: [{ state: "APPROVED", body: "합성" }],
    });
    expect(fromGithubPr(pr("APPROVED")).verdict.label).toBe("READY");
    expect(fromGithubPr(pr("CHANGES_REQUESTED")).verdict.label).toBe("BLOCKED");
    expect(fromGithubPr(pr("REVIEW_REQUIRED")).verdict.label).toBe("IN_PROGRESS");
    expect(fromGithubPr(pr(null)).verdict.label).toBe("IN_PROGRESS");
    const m = fromGithubPr(pr("APPROVED"));
    expect(m).toMatchObject({ source: "github", slug: "12", title: "합성 PR", files: ["a.js", "b.js"], tasks: [] });
    expect(m.stats.total).toBe(0);
  });

  it("합성(gh 실제 형식 미확인) fromGithubPr: 이상한 입력도 예외 없이 안내 모델", () => {
    for (const bad of [null, undefined, 3, "x", [], { files: "no", reviewDecision: 5 }]) {
      const m = fromGithubPr(bad);
      expect(m.source).toBe("github");
      expect(m.tasks).toEqual([]);
      expect(m.files).toEqual([]);
    }
    expect(fromGithubPr({ reviewDecision: "constructor" }).verdict.label).toBe("IN_PROGRESS");
  });
});

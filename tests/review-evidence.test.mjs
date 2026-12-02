// factory-review의 순수 로직(증거 JSON → TaskReview, 지적 추출, 전체 판정)을 앱 없이 검증한다.
// fixture는 모두 합성이며 실제 증거 스키마를 본뜬 최소 객체다(개인 경로 없음).
import { describe, expect, it } from "vitest";
import { buildModel, extractFindings, projectEvidence } from "../mods/factory-review/evidence.js";

/** @typedef {import("../mods/factory-review/evidence.js").TaskReview} TaskReview */
/** @typedef {import("../mods/factory-review/evidence.js").Finding} Finding */
/** @typedef {TaskReview["status"]} TaskStatus */

/** @type {{ id: string, title: string, status: TaskStatus, failures: number }} */
const META = { id: "1.1", title: "합성 task", status: "completed", failures: 0 };
/** @type {TaskStatus[]} */
const TASK_STATUS_LIST = ["pending", "in_progress", "completed", "blocked"];
/** @type {("P0"|"P1"|"P2")[]} */
const SEV_LIST = ["P0", "P1", "P2"];
/** @type {("open"|"fixed"|"deferred")[]} */
const STATUS_LIST = ["open", "fixed", "deferred"];

/** 판정 한 건 @param {string} level @param {string} answer @param {string=} at @param {Record<string, unknown>=} extra */
const j = (level, answer, at, extra = {}) => ({ level, answer, ...(at === undefined ? {} : { at }), ...extra });
/** attempt 한 건: statuses는 commands[].status 목록 @param {string} expectKind @param {unknown[]=} changed @param {string[]=} statuses */
const att = (expectKind, changed = [], statuses = ["pass"]) => ({
  tier: "fast",
  expect: expectKind,
  changed_files: changed,
  commands: statuses.map((status, i) => ({ name: `c${i}`, status })),
});
const ev = (extra = {}) => ({ task: "1.1", check: { kind: "unit" }, judgments: [], attempts: [], ...extra });
/** @param {Record<string, unknown>=} extra @param {typeof META=} meta */
const proj = (extra = {}, meta = META) => projectEvidence(ev(extra), meta);
/** 구조화 지적 원본(잘못된 값도 넣을 수 있게 느슨한 타입) @param {unknown} sev @param {unknown} text @param {unknown=} status @param {Record<string, unknown>=} extra */
const finding = (sev, text, status = "open", extra = {}) => ({ sev, text, status, ...extra });

describe("projectEvidence · 메타", () => {
  it("합성: meta의 id·title·status·failures를 그대로 싣는다", () => {
    const t = projectEvidence(ev(), { id: "2.4", title: "제목", status: "blocked", failures: 3 });
    expect([t.id, t.title, t.status, t.failures]).toEqual(["2.4", "제목", "blocked", 3]);
  });

  it("합성: 잘못된 meta는 안전한 기본값", () => {
    // @ts-expect-error 일부러 잘못된 타입
    const t = projectEvidence(ev(), { id: 5, title: null, status: "weird", failures: -2 });
    expect([t.id, t.title, t.status, t.failures]).toEqual(["", "", "pending", 0]);
  });
});

describe("projectEvidence · stage", () => {
  it("합성: 판정이 없으면 null", () => {
    expect(proj().stage).toBeNull();
  });

  it("합성: 도달한 최고 레벨 — 더 낮은 레벨이 나중에 와도 내려가지 않는다", () => {
    const t = proj({ judgments: [j("L0'", "pass", "01"), j("L3", "mergeable", "02"), j("L1", "no", "03")] });
    expect(t.stage).toBe("L3");
  });

  it("합성: 레벨 5종 각각이 순서대로 올라간다", () => {
    for (const level of ["L0'", "L1", "L2", "L3", "human"]) {
      expect(proj({ judgments: [j(level, "x", "01")] }).stage).toBe(level);
    }
    expect(proj({ judgments: [j("human", "approve", "01"), j("L3", "mergeable", "02")] }).stage).toBe("human");
  });

  it("합성: 알 수 없는 level은 무시하고 상속 속성 이름도 무시한다", () => {
    const t = proj({ judgments: [j("L1", "no", "01"), j("L9", "x", "02"), j("constructor", "x", "03"), j("__proto__", "x", "04")] });
    expect(t.stage).toBe("L1");
    expect(proj({ judgments: [j("L9", "x", "01")] }).stage).toBeNull();
  });
});

describe("projectEvidence · 리뷰 판정(answer·review·rounds)", () => {
  it("합성: L2 mergeable 뒤에 L1·L0'가 더 늦게 와도 리뷰 판정을 덮지 않는다", () => {
    const t = proj({ judgments: [j("L2", "mergeable", "01"), j("L1", "no", "02"), j("L0'", "escalate", "03")] });
    expect(t.review).toBe("pass");
    expect(t.answer).toBe("mergeable");
  });

  it("합성: 반대로 L2 fix-then-merge 뒤에 L1이 와도 fix가 유지된다", () => {
    const t = proj({ judgments: [j("L2", "fix-then-merge", "01"), j("L1", "mergeable", "02")] });
    expect(t.review).toBe("fix");
    expect(t.answer).toBe("fix-then-merge");
  });

  it("합성: L1·L0'의 답은 mergeable이어도 리뷰 판정이 아니다", () => {
    const t = proj({ judgments: [j("L1", "mergeable", "01"), j("L0'", "approve", "02")] });
    expect(t.review).toBe("none");
    expect(t.answer).toBeNull();
  });

  it("합성: fix-then-merge 뒤 재리뷰 mergeable → pass, mergeable 뒤 fix-then-merge → fix (처음이 아닌 마지막)", () => {
    expect(proj({ judgments: [j("L2", "fix-then-merge", "01"), j("L2", "mergeable", "02")] }).review).toBe("pass");
    expect(proj({ judgments: [j("L2", "mergeable", "01"), j("L2", "fix-then-merge", "02")] }).review).toBe("fix");
  });

  it("합성: 답 매핑 — approve·mergeable→pass, rework·fix-then-merge→fix, 그 밖→none", () => {
    /** @param {string} level @param {string} answer */
    const review = (level, answer) => proj({ judgments: [j(level, answer, "01")] }).review;
    expect(review("L3", "approve")).toBe("pass");
    expect(review("human", "approve")).toBe("pass");
    expect(review("human", "mergeable")).toBe("pass");
    expect(review("L3", "rework")).toBe("fix");
    expect(review("L2", "fix-then-merge")).toBe("fix");
    expect(review("L2", "escalate")).toBe("none");
    expect(review("L2", "")).toBe("none");
    expect(review("L2", "MERGEABLE")).toBe("none");
  });

  it("합성: 마지막 리뷰 판정의 답이 알 수 없는 값이면 none — 앞선 mergeable로 되돌아가지 않는다", () => {
    const t = proj({ judgments: [j("L2", "mergeable", "01"), j("L3", "unclear", "02")] });
    expect(t.review).toBe("none");
    expect(t.answer).toBe("unclear");
  });

  it("합성: 판정을 at 문자열 오름차순으로 읽는다(배열 순서가 뒤섞여도)", () => {
    const t = proj({ judgments: [j("L2", "mergeable", "2026-12-02T05:00"), j("L2", "fix-then-merge", "2026-12-02T04:00")] });
    expect(t.review).toBe("pass");
  });

  it("합성: at이 없으면 배열 순서", () => {
    const t = proj({ judgments: [j("L2", "fix-then-merge"), j("L2", "mergeable")] });
    expect(t.review).toBe("pass");
    expect(proj({ judgments: [j("L2", "mergeable"), j("L2", "fix-then-merge")] }).review).toBe("fix");
  });

  it("합성: rounds는 L2·L3 판정 수(L0'·L1·human 제외)", () => {
    const t = proj({ judgments: [j("L0'", "pass", "01"), j("L1", "no", "02"), j("L2", "x", "03"), j("L2", "x", "04"), j("L3", "x", "05"), j("human", "approve", "06")] });
    expect(t.rounds).toBe(3);
    expect(proj().rounds).toBe(0);
  });
});

describe("projectEvidence · strength·redGreen·files", () => {
  it("합성: strength가 없으면 둘 다 null", () => {
    expect(proj().strength).toEqual({ required: null, achieved: null });
  });

  it("합성: required_strength와 strength.achieved를 각각 읽는다", () => {
    const t = proj({ required_strength: "S3", strength: { required: "S2", achieved: "S1" } });
    expect(t.strength).toEqual({ required: "S3", achieved: "S1" });
    expect(proj({ strength: { achieved: "S2" } }).strength).toEqual({ required: null, achieved: "S2" });
  });

  it("합성: check.kind가 n/a면 attempts와 무관하게 n/a", () => {
    expect(proj({ check: { kind: "n/a" }, attempts: [att("red"), att("green")] }).redGreen).toBe("n/a");
  });

  it("합성: red 뒤 green 전부 pass → red→green", () => {
    expect(proj({ attempts: [att("red", [], ["fail"]), att("green", [], ["pass", "pass"])] }).redGreen).toBe("red→green");
  });

  it("합성: red, 실패한 green, 통과한 green → red→green", () => {
    expect(proj({ attempts: [att("red"), att("green", [], ["pass", "fail"]), att("green", [], ["pass"])] }).redGreen).toBe("red→green");
  });

  it("합성: red 뒤 green이 있어도 command 하나라도 실패면 red→green이 아니다", () => {
    expect(proj({ attempts: [att("red"), att("green", [], ["pass", "fail"])] }).redGreen).toBe("none");
  });

  it("합성: red 없이 green만 → green", () => {
    expect(proj({ attempts: [att("green")] }).redGreen).toBe("green");
  });

  it("합성: green이 red보다 앞서고 그 뒤 green이 없으면 red→green이 아니다", () => {
    expect(proj({ attempts: [att("green"), att("red")] }).redGreen).toBe("none");
  });

  it("합성: green 뒤 red 뒤 통과한 green → red→green", () => {
    expect(proj({ attempts: [att("green"), att("red"), att("green")] }).redGreen).toBe("red→green");
  });

  it("합성: red만 있거나 attempts가 비면 none", () => {
    expect(proj({ attempts: [att("red")] }).redGreen).toBe("none");
    expect(proj({ attempts: [] }).redGreen).toBe("none");
    expect(proj({ attempts: "x" }).redGreen).toBe("none");
  });

  it("합성: files는 마지막 green 시도의 changed_files 개수 — 마지막 시도·첫 green이 아니다", () => {
    const t = proj({ attempts: [att("green", ["a"]), att("green", ["a", "b", "c"]), att("red", ["z", "y", "x", "w"])] });
    expect(t.files).toBe(3);
    expect(t.changedFiles).toEqual(["a", "b", "c"]);
  });

  it("합성: green 시도가 없거나 changed_files가 없으면 files 0", () => {
    expect(proj({ attempts: [att("red", ["a"])] }).files).toBe(0);
    expect(proj({ attempts: [{ expect: "green" }] }).files).toBe(0);
    expect(proj({ attempts: [{ expect: "green", changed_files: "a" }] }).files).toBe(0);
    expect(proj().changedFiles).toEqual([]);
  });

  it("합성: changedFiles는 문자열만 남기고 files와 같은 개수", () => {
    const t = proj({ attempts: [att("green", ["a", 5, null, "b"])] });
    expect(t.changedFiles).toEqual(["a", "b"]);
    expect(t.files).toBe(2);
  });
});

describe("projectEvidence · 잘못된 입력", () => {
  it("합성: 어떤 값이 와도 예외 없이 기본 TaskReview", () => {
    for (const bad of [null, undefined, 42, "x", [], true, { judgments: "x", attempts: 3, check: 5, strength: [] }, { judgments: [null, 1, "x", []], attempts: [null, 2] }]) {
      const t = projectEvidence(bad, META);
      expect(t.id).toBe("1.1");
      expect(["pass", "fix", "none"]).toContain(t.review);
      expect(t.findings).toEqual([]);
    }
    expect(projectEvidence(null, META)).toMatchObject({ stage: null, answer: null, review: "none", rounds: 0, files: 0, redGreen: "none" });
  });
});

describe("projectEvidence · findings", () => {
  it("합성: 판정 순서대로 지적을 모으고 task·level을 채운다", () => {
    const t = proj({
      judgments: [
        j("L2", "fix-then-merge", "01", { findings: [finding("P1", "먼저", "open", { file: "a.js", line: 3 })] }),
        j("L3", "mergeable", "02", { findings: [finding("P1", "먼저", "fixed"), finding("P2", "나중", "open", { file: "b.js", line: 4 })] }),
      ],
    });
    // 같은 text는 마지막 판정의 상태 한 건으로 합쳐지고, 처음 위치를 유지한다(규칙 변경: 이전에는 두 건)
    expect(t.findings.map((f) => [f.text, f.status, f.level, f.task, f.origin])).toEqual([
      ["먼저", "fixed", "L3", "1.1", "structured"],
      ["나중", "open", "L3", "1.1", "structured"],
    ]);
    expect(t.findings[1]).toMatchObject({ file: "b.js", line: 4, at: "02" });
  });

  it("합성: 같은 text는 마지막 판정의 상태 한 건으로 합친다(처음 위치 유지)", () => {
    const t = proj({
      judgments: [
        j("L2", "fix-then-merge", "01", { findings: [finding("P0", "A", "open"), finding("P1", "B", "open")] }),
        j("L3", "mergeable", "02", { findings: [finding("P0", "A", "fixed"), finding("P1", "C", "deferred")] }),
      ],
    });
    expect(t.findings.map((f) => [f.text, f.status, f.level])).toEqual([
      ["A", "fixed", "L3"],
      ["B", "open", "L2"],
      ["C", "deferred", "L3"],
    ]);
  });

  it("합성: open → fixed → 다시 open이면 open, open → deferred면 deferred, 다른 task는 독립", () => {
    const t = proj({
      judgments: [
        j("L2", "x", "01", { findings: [finding("P0", "R"), finding("P1", "D")] }),
        j("L2", "x", "02", { findings: [finding("P0", "R", "fixed"), finding("P1", "D", "deferred")] }),
        j("L2", "x", "03", { findings: [finding("P0", "R", "open")] }),
      ],
    });
    expect(t.findings.map((f) => [f.text, f.status])).toEqual([["R", "open"], ["D", "deferred"]]);
    const other = projectEvidence(ev({ judgments: [j("L2", "x", "01", { findings: [finding("P0", "R")] })] }), { ...META, id: "1.2" });
    expect(other.findings.map((f) => f.status)).toEqual(["open"]);
  });

  it("합성: 해소·보류가 반영된 task의 open 건수가 buildModel에서 줄어든다", () => {
    const t = proj({
      judgments: [
        j("L2", "x", "01", { findings: [finding("P0", "A"), finding("P1", "B"), finding("P1", "D")] }),
        j("L2", "x", "02", { findings: [finding("P0", "A", "fixed"), finding("P1", "D", "deferred")] }),
      ],
    });
    const m = buildModel({ source: "local-evidence", slug: "s", title: "t", tasks: [t], escalations: 0, notes: [] });
    expect(m.stats.open).toEqual({ P0: 0, P1: 1, P2: 0 });
  });

  it("합성: 무시한 지적 수를 dropped로 돌려준다", () => {
    const t = proj({ judgments: [j("L2", "x", "01", { findings: [finding("P9", "x"), finding("P1", "ok"), 7] })] });
    expect(t.findings).toHaveLength(1);
    expect(t.dropped).toBe(2);
  });

  it("합성: at 순서로 읽으므로 뒤섞인 배열에서도 지적이 시간순", () => {
    const t = proj({ judgments: [j("L3", "x", "02", { findings: [finding("P2", "나중")] }), j("L2", "x", "01", { findings: [finding("P2", "먼저")] })] });
    expect(t.findings.map((f) => f.text)).toEqual(["먼저", "나중"]);
  });
});

describe("extractFindings", () => {
  it("합성: 구조화 정상 — origin structured, file·line 선택", () => {
    const r = extractFindings({ level: "L2", at: "t1", findings: [finding("P0", "막힘", "open", { file: "a.js", line: 7 }), finding("P2", "사소", "deferred")] }, "3.2");
    expect(r.dropped).toBe(0);
    expect(r.findings).toEqual([
      { sev: "P0", text: "막힘", file: "a.js", line: 7, status: "open", task: "3.2", level: "L2", origin: "structured", at: "t1" },
      { sev: "P2", text: "사소", status: "deferred", task: "3.2", level: "L2", origin: "structured", at: "t1" },
    ]);
  });

  it("합성: 잘못된 항목은 항목마다 버리고 dropped로 센다", () => {
    const bad = [
      finding("P3", "sev 오류"),
      finding("p0", "sev 소문자"),
      finding("P1", ""),
      finding("P1", "   "),
      finding("P1", "status 오류", "wip"),
      { sev: "P1", text: "status 없음" },
      finding("P1", "line 0", "open", { line: 0 }),
      finding("P1", "line 음수", "open", { line: -1 }),
      finding("P1", "line 소수", "open", { line: 1.5 }),
      finding("P1", "line 문자열", "open", { line: "3" }),
      finding("P1", "file 숫자", "open", { file: 5 }),
      { sev: "P1", text: 5, status: "open" },
      null,
      "문자열",
      [],
    ];
    const r = extractFindings({ level: "L2", findings: [...bad, finding("P1", "정상")] }, "1.1");
    expect(r.findings.map((f) => f.text)).toEqual(["정상"]);
    expect(r.dropped).toBe(bad.length);
  });

  it("합성: 구조화와 note가 함께 있으면 구조화만 쓰고 note는 지적으로 만들지 않는다", () => {
    const r = extractFindings({ level: "L2", note: "P0 이건 note", findings: [finding("P2", "구조화")] }, "1.1");
    expect(r.findings.map((f) => [f.text, f.origin])).toEqual([["구조화", "structured"]]);
  });

  it("합성: findings가 빈 배열이면 note가 있어도 지적 없음(구조화가 우선)", () => {
    expect(extractFindings({ level: "L2", note: "P0 문제", findings: [] }, "1.1").findings).toEqual([]);
  });

  it("합성: note 폴백 — 원문 한 건, 심각도는 처음 나온 단어", () => {
    const note = "P1 두 건과 P0 한 건, 총 P2 포함";
    const r = extractFindings({ level: "L3", at: "t", note }, "2.4");
    expect(r.findings).toEqual([{ sev: "P1", text: note, status: "open", task: "2.4", level: "L3", origin: "note", at: "t" }]);
    expect(r.dropped).toBe(0);
  });

  it("합성: 심각도가 P0·P1·P2 각각 단어로 인식되고 P3·소문자·붙은 글자는 아니다", () => {
    /** @param {string} note */
    const sev = (note) => extractFindings({ level: "L2", note }, "1.1").findings.map((f) => f.sev);
    expect(sev("P0 있음")).toEqual(["P0"]);
    expect(sev("문제(P2)")).toEqual(["P2"]);
    expect(sev("P0은 없음")).toEqual(["P0"]);
    expect(sev("P3만 있음")).toEqual([]);
    expect(sev("p1 소문자")).toEqual([]);
    expect(sev("XP1 붙음 P10")).toEqual([]);
  });

  it("합성: note 폴백 — 부정·해소·보류 표현이 바로 뒤따르는 심각도 단어는 건너뛴다", () => {
    /** @param {string} note */
    const one = (note) => extractFindings({ level: "L2", note }, "1.1").findings.map((f) => [f.sev, f.text]);
    expect(one("P0 없음. P1: 구분자")).toEqual([["P1", "P0 없음. P1: 구분자"]]);
    expect(one("P0 없음")).toEqual([]);
    expect(one("P0 해소")).toEqual([]);
    expect(one("P0 0건")).toEqual([]);
    expect(one("P1 보류")).toEqual([]);
    expect(one("P0 해소, P1 보류, P2 사소")).toEqual([["P2", "P0 해소, P1 보류, P2 사소"]]);
    expect(one("P0: 구분자 미거부")).toEqual([["P0", "P0: 구분자 미거부"]]);
  });

  it("합성: note 폴백 — 정상 P0/P1/P2와 여러 번 나올 때 첫 유효 단어", () => {
    /** @param {string} note */
    const sev = (note) => extractFindings({ level: "L2", note }, "1.1").findings.map((f) => f.sev);
    expect(sev("P0 문제")).toEqual(["P0"]);
    expect(sev("P1 문제")).toEqual(["P1"]);
    expect(sev("P2 문제")).toEqual(["P2"]);
    expect(sev("P0 없음, P2 있음, P1 있음")).toEqual(["P2"]);
    expect(sev("P1 있음, P0 없음")).toEqual(["P1"]);
  });

  it("합성: 심각도 단어가 없으면 지적 없음", () => {
    expect(extractFindings({ level: "L2", note: "문제 없음, 통과" }, "1.1")).toEqual({ findings: [], dropped: 0 });
  });

  it("합성: note가 문자열이 아니거나 판정이 객체가 아니면 지적 없음·예외 없음", () => {
    for (const bad of [{ note: 5 }, { note: null }, { note: ["P0"] }, null, undefined, 3, "P0", []]) {
      expect(extractFindings(bad, "1.1")).toEqual({ findings: [], dropped: 0 });
    }
  });

  it("합성: findings가 배열이 아니면 구조화로 보지 않는다(note 폴백)", () => {
    const r = extractFindings({ level: "L2", findings: "P0", note: "P2 낡은 기록" }, "1.1");
    expect(r.findings.map((f) => f.origin)).toEqual(["note"]);
  });
});

/** buildModel에 넣을 task. 기본 completed·review none @param {string} id @param {Partial<TaskReview>=} over @returns {TaskReview} */
const task = (id, over = {}) => ({
  id,
  title: `합성 ${id}`,
  status: "completed",
  failures: 0,
  stage: null,
  answer: null,
  review: "none",
  strength: { required: null, achieved: null },
  redGreen: "none",
  files: 0,
  changedFiles: [],
  findings: [],
  rounds: 0,
  ...over,
});
/** @param {Finding["sev"]} sev @param {string} text @param {Finding["status"]=} status @param {string=} taskId @param {Partial<Finding>=} extra @returns {Finding} */
const sf = (sev, text, status = "open", taskId = "1.1", extra = {}) => ({ sev, text, status, task: taskId, level: "L2", origin: "structured", ...extra });
/** @param {Finding["sev"]} sev @param {string} text @param {string=} taskId @returns {Finding} */
const nf = (sev, text, taskId = "1.1") => ({ sev, text, status: "open", task: taskId, level: "L2", origin: "note" });
/** @param {TaskReview[]} tasks @param {{ escalations?: number, notes?: string[] }=} extra */
const build = (tasks, extra = {}) => buildModel({ source: "local-evidence", slug: "합성-slug", title: "합성 제목", tasks, escalations: 0, notes: [], ...extra });

describe("buildModel · 건수", () => {
  it("합성: 열린 건수는 구조화 open만 심각도별로 센다", () => {
    const m = build([task("1.1", { findings: [sf("P0", "a"), sf("P0", "b"), sf("P1", "c"), sf("P2", "d")] }), task("1.2", { findings: [sf("P1", "e", "open", "1.2")] })]);
    expect(m.stats.open).toEqual({ P0: 2, P1: 2, P2: 1 });
  });

  it("합성: note 지적은 건수에 넣지 않는다(구조화와 함께 있어도)", () => {
    const m = build([task("1.1", { findings: [nf("P0", "P0 낡은 기록"), nf("P1", "P1 낡은 기록"), sf("P2", "구조화")] })]);
    expect(m.stats.open).toEqual({ P0: 0, P1: 0, P2: 1 });
  });

  it("합성: deferred·fixed는 건수에서 제외", () => {
    const m = build([task("1.1", { findings: [sf("P1", "a", "deferred"), sf("P1", "b", "fixed"), sf("P1", "c", "open")] })]);
    expect(m.stats.open.P1).toBe(1);
  });

  it("합성: 이후 판정의 같은 text fixed가 이전 open을 해소한다", () => {
    const m = build([task("1.1", { findings: [sf("P0", "막힘 문장"), sf("P1", "다른 문장"), sf("P0", "막힘 문장", "fixed")] })]);
    expect(m.stats.open).toEqual({ P0: 0, P1: 1, P2: 0 });
  });

  it("합성: text가 완전히 같지 않으면 해소가 아니다", () => {
    const m = build([task("1.1", { findings: [sf("P0", "막힘 문장"), sf("P0", "막힘 문장 ", "fixed"), sf("P0", "막힘  문장", "fixed")] })]);
    expect(m.stats.open.P0).toBe(1);
  });

  it("합성: fixed가 먼저이고 open이 나중이면 해소가 아니다(이후만 해소)", () => {
    const m = build([task("1.1", { findings: [sf("P0", "되살아남", "fixed"), sf("P0", "되살아남")] })]);
    expect(m.stats.open.P0).toBe(1);
  });

  it("합성: 다른 task의 같은 text fixed는 해소하지 않는다", () => {
    const m = build([task("1.1", { findings: [sf("P0", "같은 문장")] }), task("1.2", { findings: [sf("P0", "같은 문장", "fixed", "1.2")] })]);
    expect(m.stats.open.P0).toBe(1);
  });

  it("합성: 같은 text가 두 번 open이고 fixed 한 번이면 이전 둘 다 해소된다", () => {
    const m = build([task("1.1", { findings: [sf("P1", "중복"), sf("P1", "중복"), sf("P1", "중복", "fixed")] })]);
    expect(m.stats.open.P1).toBe(0);
  });

  it("합성: done/total·failures 합·escalations·passthrough", () => {
    const m = build([task("1.1", { failures: 2 }), task("1.2", { status: "in_progress", failures: 1 }), task("1.3", { status: "blocked" }), task("1.4", { status: "pending", failures: 4 })], { escalations: 5, notes: ["메모"] });
    expect(m.stats).toMatchObject({ done: 1, total: 4, failures: 7, escalations: 5 });
    expect([m.source, m.slug, m.title, m.notes]).toEqual(["local-evidence", "합성-slug", "합성 제목", ["메모"]]);
  });

  it("합성: files는 task들의 changedFiles 합집합(중복 제거·정렬)", () => {
    const m = build([task("1.1", { changedFiles: ["b.js", "a.js"] }), task("1.2", { changedFiles: ["a.js", "c.js"] })]);
    expect(m.files).toEqual(["a.js", "b.js", "c.js"]);
    expect(build([]).files).toEqual([]);
  });

  it("합성: 지적을 무시한 task가 있으면 notes에 건수를 남긴다", () => {
    const m = build([task("1.1", { dropped: 2 }), task("1.2", { dropped: 1 })], { notes: ["앞"] });
    expect(m.notes).toEqual(["앞", "무시한 지적 3건"]);
    expect(build([task("1.1")]).notes).toEqual([]);
  });
});

describe("buildModel · 전체 판정", () => {
  it("합성: task가 없으면 EMPTY", () => {
    expect(build([]).verdict.label).toBe("EMPTY");
    expect(build([]).stats).toMatchObject({ done: 0, total: 0 });
  });

  it("합성: 전부 완료이고 열린 P0가 없으면 READY(사람 검토 대기)", () => {
    const m = build([task("1.1", { review: "pass" }), task("1.2")]);
    expect(m.verdict).toEqual({ label: "READY", reason: "모두 완료 — 사람 검토 대기" });
  });

  it("합성: 완료가 아닌 task가 있으면 IN_PROGRESS", () => {
    const m = build([task("1.1"), task("1.2", { status: "in_progress" }), task("1.3", { status: "pending" })]);
    expect(m.verdict).toEqual({ label: "IN_PROGRESS", reason: "진행 중 1/3" });
  });

  it("합성: blocked 상태 task만으로는 BLOCKED가 아니다(판정은 리뷰·P0 기준)", () => {
    expect(build([task("1.1", { status: "blocked" })]).verdict.label).toBe("IN_PROGRESS");
  });

  it("합성: 열린 구조화 P0가 있으면 BLOCKED — 모두 완료여도", () => {
    const m = build([task("1.1", { findings: [sf("P0", "a"), sf("P0", "b")] }), task("1.2")]);
    expect(m.verdict.label).toBe("BLOCKED");
    expect(m.verdict.reason).toContain("열린 P0 2건");
  });

  it("합성: 진행 중이어도 열린 P0가 있으면 BLOCKED가 우선", () => {
    const m = build([task("1.1", { status: "in_progress", findings: [sf("P0", "a")] })]);
    expect(m.verdict.label).toBe("BLOCKED");
  });

  it("합성: 최신 리뷰 판정이 fix인 task가 있으면 BLOCKED, 사유에 task 번호와 답", () => {
    const m = build([task("2.3"), task("2.4", { review: "fix", answer: "fix-then-merge" })]);
    expect(m.verdict.label).toBe("BLOCKED");
    expect(m.verdict.reason).toContain("2.4 최신 판정 fix-then-merge");
  });

  it("합성: 최신 리뷰가 pass이면(앞에서 fix였더라도) 막지 않는다", () => {
    const t = projectEvidence(ev({ judgments: [j("L2", "fix-then-merge", "01"), j("L2", "mergeable", "02")] }), META);
    expect(build([t]).verdict.label).toBe("READY");
  });

  it("합성: deferred P0는 막지 않는다 — 건수도 0", () => {
    const m = build([task("1.1", { findings: [sf("P0", "미룬 문제", "deferred")] })]);
    expect(m.verdict.label).toBe("READY");
    expect(m.stats.open.P0).toBe(0);
  });

  it("합성: fixed P0·이후 해소된 P0는 막지 않는다", () => {
    expect(build([task("1.1", { findings: [sf("P0", "고침", "fixed")] })]).verdict.label).toBe("READY");
    expect(build([task("1.1", { findings: [sf("P0", "해소"), sf("P0", "해소", "fixed")] })]).verdict.label).toBe("READY");
  });

  it("합성: deferred P1·열린 P1·P2는 막지 않는다", () => {
    const m = build([task("1.1", { findings: [sf("P1", "a"), sf("P2", "b"), sf("P1", "c", "deferred")] })]);
    expect(m.verdict.label).toBe("READY");
  });

  it("합성: note의 P0는 판정에 쓰지 않는다", () => {
    const m = build([task("1.1", { findings: [nf("P0", "P0 낡은 기록")] })]);
    expect(m.verdict.label).toBe("READY");
  });

  it("합성: 같은 입력을 task 순서만 바꿔도 label·reason·stats가 같다", () => {
    const tasks = [task("1.1"), task("1.2", { review: "fix", answer: "rework" }), task("1.10", { review: "fix", answer: "fix-then-merge" }), task("1.3", { status: "pending" })];
    const a = build(tasks);
    const b = build([...tasks].reverse());
    expect(b.verdict).toEqual(a.verdict);
    expect(b.stats).toEqual(a.stats);
  });
});

describe("buildModel · 잘못된 입력", () => {
  it("합성: 깨진 task·필드에도 예외 없이 모델을 만든다", () => {
    // @ts-expect-error 일부러 잘못된 입력
    const m = buildModel({ tasks: [null, 3, { id: 1, findings: "x", status: "zzz", failures: "n" }, task("1.1", { findings: [null, 4, { sev: "P0" }] })], escalations: -1, notes: [1, "ok"] });
    expect(["BLOCKED", "IN_PROGRESS", "READY", "EMPTY"]).toContain(m.verdict.label);
    expect(m.stats.escalations).toBe(0);
    expect(m.notes).toEqual(["ok"]);
    // @ts-expect-error 일부러 잘못된 입력
    expect(buildModel(null).verdict.label).toBe("EMPTY");
  });
});

// ---- property: 시드 고정 의사 난수 ----
/** @param {number} seed @returns {() => number} */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const KEYS = ["judgments", "attempts", "findings", "note", "level", "answer", "at", "changed_files", "commands", "status", "expect", "check", "kind", "strength", "required_strength", "achieved", "sev", "text", "line", "file", "__proto__", "constructor"];
const STRS = ["L0'", "L1", "L2", "L3", "human", "mergeable", "fix-then-merge", "approve", "rework", "P0", "P1", "P2", "open", "fixed", "deferred", "red", "green", "pass", "fail", "n/a", "", "P0 note", "x"];

/** 임의 JSON 값(깨진 구조 포함) @param {() => number} r @param {number=} depth @returns {unknown} */
function randomValue(r, depth = 0) {
  const k = Math.floor(r() * (depth > 3 ? 5 : 8));
  switch (k) {
    case 0: return null;
    case 1: return Math.floor(r() * 7) - 2;
    case 2: return r() < 0.5;
    case 3: case 4: return STRS[Math.floor(r() * STRS.length)];
    case 5: case 6: {
      /** @type {Record<string, unknown>} */
      const o = {};
      for (let i = Math.floor(r() * 5); i > 0; i--) o[KEYS[Math.floor(r() * KEYS.length)]] = randomValue(r, depth + 1);
      return o;
    }
    default: return Array.from({ length: Math.floor(r() * 4) }, () => randomValue(r, depth + 1));
  }
}

describe("property (seed 고정)", () => {
  it("합성: 임의 JSON에 세 함수가 예외 없이 반환한다", () => {
    const r = rng(20261202);
    for (let i = 0; i < 400; i++) {
      const v = randomValue(r);
      const t = projectEvidence(v, { id: "1.1", title: "t", status: "completed", failures: 0 });
      expect(["pass", "fix", "none"]).toContain(t.review);
      const f = extractFindings(v, "1.1");
      expect(Array.isArray(f.findings)).toBe(true);
      expect(Number.isInteger(f.dropped)).toBe(true);
      const m = build([t, projectEvidence(randomValue(r), { id: "1.2", title: "u", status: "pending", failures: 1 })]);
      expect(["BLOCKED", "IN_PROGRESS", "READY", "EMPTY"]).toContain(m.verdict.label);
    }
  });

  it("합성: 열린 지적 수 = 입력의 구조화 open 항목 수 (text가 모두 달라 해소 없음)", () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      let n = 0;
      const expectOpen = { P0: 0, P1: 0, P2: 0 };
      const tasks = [];
      for (let ti = 0; ti < 1 + Math.floor(r() * 4); ti++) {
        const judgments = [];
        for (let ji = 0; ji < Math.floor(r() * 4); ji++) {
          const findings = [];
          for (let fi = 0; fi < Math.floor(r() * 4); fi++) {
            const sev = SEV_LIST[Math.floor(r() * 3)];
            const status = STATUS_LIST[Math.floor(r() * 3)];
            if (status === "open") expectOpen[sev]++;
            findings.push({ sev, text: `문장-${n++}`, status });
          }
          judgments.push({ level: ["L1", "L2", "L3"][Math.floor(r() * 3)], answer: "x", at: String(ji).padStart(3, "0"), note: "P0 note", findings });
        }
        tasks.push(projectEvidence({ judgments }, { id: `${ti}.1`, title: "t", status: "completed", failures: 0 }));
      }
      const m = build(tasks);
      expect(m.stats.open).toEqual(expectOpen);
      expect(m.verdict.label === "BLOCKED").toBe(expectOpen.P0 > 0);
    }
  });

  it("합성: 판정은 task 입력 순서를 바꿔도 같다", () => {
    const r = rng(99);
    for (let i = 0; i < 200; i++) {
      const tasks = Array.from({ length: 1 + Math.floor(r() * 5) }, (_, ti) =>
        projectEvidence(randomValue(r), { id: `${ti + 1}.${1 + Math.floor(r() * 12)}`, title: "t", status: TASK_STATUS_LIST[Math.floor(r() * 4)], failures: Math.floor(r() * 3) }),
      );
      const shuffled = [...tasks].sort(() => r() - 0.5);
      const a = build(tasks);
      const b = build(shuffled);
      expect(b.verdict).toEqual(a.verdict);
      expect(b.stats).toEqual(a.stats);
      expect(b.files).toEqual(a.files);
    }
  });
});

// property가 찾은 최소 실패 사례를 두는 자리(현재 없음). 발견되면 여기에 예시 기반으로 추가한다.

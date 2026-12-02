// factory-review의 표시 값 계산(view.js)을 앱 없이 검증한다. fixture는 모두 합성이다.
import { describe, expect, it } from "vitest";
import { titleLetters as filesTitleLetters } from "../mods/factory-files/browse.js";
import { buildModel, projectEvidence } from "../mods/factory-review/evidence.js";
import {
  REVIEW_ACCENT,
  REVIEW_INK,
  cardLines,
  hexColor,
  isCalm,
  pulseFor,
  reviewStamp,
  stageChips,
  stampFor,
  strengthLabel,
  summaryChips,
  titleLetters,
} from "../mods/factory-review/view.js";

/** @typedef {import("../mods/factory-review/evidence.js").TaskReview} TaskReview */
/** @typedef {import("../mods/factory-review/evidence.js").Finding} Finding */

/**
 * 합성 지적 한 건
 * @param {Finding["sev"]} sev
 * @param {Finding["status"]} status
 * @param {string} text
 * @param {Partial<Finding>=} extra
 * @returns {Finding}
 */
const fd = (sev, status, text, extra = {}) => ({ sev, status, text, task: "1.1", level: "L2", origin: "structured", ...extra });

/**
 * 합성 task
 * @param {Finding[]} findings
 * @param {Partial<TaskReview>=} extra
 * @returns {TaskReview}
 */
const task = (findings, extra = {}) => ({
  id: "3.4",
  title: "합성 제목",
  status: "in_progress",
  failures: 0,
  stage: null,
  answer: null,
  review: "none",
  strength: { required: "S2", achieved: "S2" },
  redGreen: "none",
  files: 0,
  findings,
  rounds: 0,
  ...extra,
});

describe("stampFor · 전체 판정 도장", () => {
  it.each([
    ["BLOCKED", "BLOCKED", "blocked"],
    ["IN_PROGRESS", "IN PROGRESS", "progress"],
    ["READY", "READY", "ready"],
    ["EMPTY", "EMPTY", "empty"],
  ])("%s → %s/%s", (given, label, tone) => {
    expect(stampFor(given)).toEqual({ label, tone });
  });

  it.each(["", "blocked", "DONE", null, undefined, 3])("알 수 없는 값 %s는 UNKNOWN", (given) => {
    expect(stampFor(/** @type {string} */ (given))).toEqual({ label: "UNKNOWN", tone: "empty" });
  });
});

describe("reviewStamp · 최신 판정 도장", () => {
  it.each([
    ["pass", "PASS", "pass"],
    ["fix", "FIX", "fix"],
    ["none", "NONE", "none"],
  ])("%s → %s", (review, label, tone) => {
    expect(reviewStamp(/** @type {TaskReview["review"]} */ (review))).toEqual({ label, tone });
  });

  it("알 수 없는 값은 UNKNOWN", () => {
    expect(reviewStamp(/** @type {TaskReview["review"]} */ ("pass2"))).toEqual({ label: "UNKNOWN", tone: "none" });
  });
});

describe("stageChips · 단계 칩", () => {
  const LABELS = ["L0'", "L1", "L2", "L3", "사람"];
  /** @param {ReturnType<typeof stageChips>} chips */
  const tones = (chips) => chips.map((c) => c.tone);

  it("항상 5칸이고 라벨이 목업과 같다", () => {
    expect(stageChips("L1").map((c) => c.label)).toEqual(LABELS);
    expect(stageChips(null).map((c) => c.label)).toEqual(LABELS);
  });

  it("null이면 모두 empty이고 last도 없다", () => {
    expect(tones(stageChips(null))).toEqual(["empty", "empty", "empty", "empty", "empty"]);
    expect(stageChips(null).some((c) => c.last)).toBe(false);
  });

  it.each([
    ["L0'", ["filled", "empty", "empty", "empty", "empty"], 0],
    ["L1", ["filled", "filled", "empty", "empty", "empty"], 1],
    ["L2", ["filled", "filled", "filled", "empty", "empty"], 2],
    ["L3", ["filled", "filled", "filled", "filled", "empty"], 3],
    ["human", ["filled", "filled", "filled", "filled", "filled"], 4],
  ])("%s까지 채운다", (stage, expected, lastIndex) => {
    const chips = stageChips(/** @type {TaskReview["stage"]} */ (stage));
    expect(tones(chips)).toEqual(expected);
    expect(chips.map((c) => c.last)).toEqual(chips.map((_, i) => i === lastIndex));
  });

  it("알 수 없는 단계는 모두 empty", () => {
    expect(tones(stageChips(/** @type {TaskReview["stage"]} */ ("L9")))).toEqual(["empty", "empty", "empty", "empty", "empty"]);
  });
});

describe("summaryChips · 요약 칩", () => {
  const base = { done: 3, total: 5, open: { P0: 1, P1: 2, P2: 0 }, failures: 2, escalations: 4 };

  it("문구가 목업과 같다", () => {
    expect(summaryChips(base).map((c) => c.label)).toEqual(["완료 3/5", "P0 1 · P1 2 · P2 0", "실패 2", "escalation 4"]);
  });

  it("P0가 있으면 p0 톤, 실패가 있으면 warn 톤 — 없으면 normal", () => {
    expect(summaryChips(base).map((c) => c.tone)).toEqual(["normal", "p0", "warn", "normal"]);
    const calm = summaryChips({ ...base, open: { P0: 0, P1: 2, P2: 1 }, failures: 0 });
    expect(calm.map((c) => c.tone)).toEqual(["normal", "normal", "normal", "normal"]);
    expect(calm[1].label).toBe("P0 0 · P1 2 · P2 1");
  });
});

describe("strengthLabel · 강도", () => {
  it("같으면 short가 아니다", () => {
    expect(strengthLabel("S2", "S2")).toEqual({ text: "S2/S2", short: false });
  });

  it("달성이 요구보다 낮으면 short — 높으면 아니다", () => {
    expect(strengthLabel("S3", "S2")).toEqual({ text: "S3/S2 미달", short: true });
    expect(strengthLabel("S2", "S3")).toEqual({ text: "S2/S3", short: false });
  });

  it("null은 -이고 short가 아니다", () => {
    expect(strengthLabel(null, null)).toEqual({ text: "-/-", short: false });
    expect(strengthLabel("S2", null)).toEqual({ text: "S2/-", short: false });
    expect(strengthLabel(null, "S1")).toEqual({ text: "-/S1", short: false });
  });

  it("해석할 수 없는 값은 short가 아니다", () => {
    expect(strengthLabel("S2", "high").short).toBe(false);
  });
});

describe("해소 반영 — 요약 칩과 카드가 모순되지 않는다", () => {
  const judgments = [
    { level: "L2", answer: "fix-then-merge", at: "01", findings: [{ sev: "P0", text: "A", status: "open" }, { sev: "P2", text: "Z", status: "open" }] },
    { level: "L3", answer: "mergeable", at: "02", findings: [{ sev: "P0", text: "A", status: "fixed" }, { sev: "P1", text: "B", status: "deferred" }] },
  ];
  const t = { ...projectEvidence({ task: "3.4", check: { kind: "unit" }, judgments, attempts: [] }, { id: "3.4", title: "t", status: "completed", failures: 0 }) };

  it("buildModel의 open P0는 0이고 칩도 P0 0", () => {
    const m = buildModel({ source: "local-evidence", slug: "s", title: "t", tasks: [t], escalations: 0, notes: [] });
    expect(m.stats.open).toEqual({ P0: 0, P1: 0, P2: 1 });
    expect(summaryChips(m.stats)[1]).toEqual({ label: "P0 0 · P1 0 · P2 1", tone: "normal" });
  });

  it("접힌 카드의 첫 줄은 해소된 P0가 아니라 열린 지적, 해소 줄은 취소선", () => {
    const c = cardLines(t, false);
    expect(c.lines.map((l) => [l.text, l.status])).toEqual([["Z", "open"]]);
    expect(c.more).toBe(2);
    const all = cardLines(t, true).lines;
    expect(all.map((l) => [l.text, l.status, l.strike, l.badge])).toEqual([
      ["Z", "open", false, null],
      ["A", "fixed", true, "해소"],
      ["B", "deferred", false, "보류"],
    ]);
  });

  it("정규화 전의 원본 findings(open → 같은 text fixed)를 받아도 카드가 같은 규칙을 쓴다", () => {
    const raw = task([fd("P0", "open", "A"), fd("P1", "open", "Y"), fd("P0", "fixed", "A")]);
    expect(cardLines(raw, true).lines.map((l) => [l.text, l.status])).toEqual([["Y", "open"], ["A", "fixed"]]);
    expect(cardLines(raw, false).lines.map((l) => l.text)).toEqual(["Y"]);
  });

  it("open → fixed → 다시 open은 open이고, 다른 task의 같은 text는 영향이 없다", () => {
    expect(cardLines(task([fd("P0", "open", "A"), fd("P0", "fixed", "A"), fd("P0", "open", "A")]), true).lines.map((l) => l.status)).toEqual(["open"]);
    expect(cardLines(task([fd("P0", "open", "A", { task: "9.9" })]), true).lines.map((l) => l.status)).toEqual(["open"]);
  });
});

describe("cardLines · 지적 줄", () => {
  it("상단 줄: 번호·제목·상태 표지", () => {
    const head = cardLines(task([], { id: "4.1", title: "제목", status: "completed" })).head;
    expect(head).toEqual({ id: "4.1", title: "제목", status: { label: "완료", tone: "done" } });
    expect(cardLines(task([], { status: "in_progress" })).head.status).toEqual({ label: "진행 중", tone: "run" });
    expect(cardLines(task([], { status: "pending" })).head.status).toEqual({ label: "대기", tone: "wait" });
    expect(cardLines(task([], { status: "blocked" })).head.status).toEqual({ label: "막힘", tone: "blk" });
  });

  it("지적이 없으면 줄도 더 보기도 없다", () => {
    expect(cardLines(task([]))).toMatchObject({ lines: [], more: 0, moreLabel: "" });
  });

  it("펼치면 open이 먼저, 같은 상태에서는 P0→P1→P2 순서(입력 순서와 다르게)", () => {
    const t = task([
      fd("P0", "fixed", "해소된 P0"),
      fd("P2", "open", "열린 P2"),
      fd("P1", "deferred", "보류 P1"),
      fd("P0", "open", "열린 P0"),
      fd("P1", "open", "열린 P1"),
    ]);
    expect(cardLines(t, true).lines.map((l) => l.text)).toEqual(["열린 P0", "열린 P1", "열린 P2", "해소된 P0", "보류 P1"]);
  });

  it("같은 심각도·상태는 입력 순서를 지킨다", () => {
    const t = task([fd("P1", "open", "가"), fd("P1", "open", "나"), fd("P1", "open", "다")]);
    expect(cardLines(t, true).lines.map((l) => l.text)).toEqual(["가", "나", "다"]);
  });

  it("접힌 카드는 열린 지적 중 가장 높은 심각도 한 줄 + 나머지 건수", () => {
    const t = task([fd("P2", "open", "낮음"), fd("P0", "fixed", "해소 P0"), fd("P1", "open", "높음")]);
    const c = cardLines(t);
    expect(c.lines.map((l) => l.text)).toEqual(["높음"]);
    expect(c.more).toBe(2);
    expect(c.moreLabel).toBe("+2건 더 보기");
  });

  it("접힌 카드가 한 줄뿐이면 더 보기가 없고, 펼치면 더 보기가 없다", () => {
    expect(cardLines(task([fd("P1", "open", "하나")]))).toMatchObject({ more: 0, moreLabel: "" });
    const t = task([fd("P1", "open", "하나"), fd("P2", "open", "둘")]);
    expect(cardLines(t, true)).toMatchObject({ more: 0, moreLabel: "" });
    expect(cardLines(t, true).lines).toHaveLength(2);
  });

  it("해소(fixed)는 취소선·흐린 색·'해소' 라벨, open은 아무 표시가 없다", () => {
    const [open, fixed] = cardLines(task([fd("P1", "open", "열림"), fd("P1", "fixed", "해소됨")]), true).lines;
    expect(open).toMatchObject({ status: "open", strike: false, dim: false, badge: null });
    expect(fixed).toMatchObject({ status: "fixed", strike: true, dim: true, badge: "해소" });
  });

  it("보류(deferred)는 '보류' 라벨이지만 취소선·흐린 색은 아니다", () => {
    const [deferred] = cardLines(task([fd("P2", "deferred", "미룸")]), true).lines;
    expect(deferred).toMatchObject({ status: "deferred", strike: false, dim: false, badge: "보류" });
  });

  it("origin이 note면 legacy이고 '구조화되지 않은 기록' 라벨, 구조화는 legacy가 아니다", () => {
    const [legacy, structured] = cardLines(
      task([fd("P1", "open", "과거 기록 P1", { origin: "note" }), fd("P1", "open", "구조화")]),
      true,
    ).lines;
    expect(legacy).toMatchObject({ legacy: true, legacyLabel: "구조화되지 않은 기록" });
    expect(structured).toMatchObject({ legacy: false, legacyLabel: null });
  });

  it("위치: file:line, file만, 없음(키 자체가 없다)", () => {
    const lines = cardLines(
      task([
        fd("P0", "open", "a", { file: "mods/x.js", line: 12 }),
        fd("P0", "open", "b", { file: "mods/y.js" }),
        fd("P0", "open", "c"),
      ]),
      true,
    ).lines;
    expect(lines[0].location).toBe("mods/x.js:12");
    expect(lines[1].location).toBe("mods/y.js");
    expect("location" in lines[2]).toBe(false);
  });

  it("sev는 그대로 싣고 문장은 해석하지 않는다", () => {
    const [line] = cardLines(task([fd("P2", "open", "<b>**굵게** [링크](http://x)</b>")]), true).lines;
    expect(line.sev).toBe("P2");
    expect(line.text).toBe("<b>**굵게** [링크](http://x)</b>");
  });

  it("원본 findings 배열을 바꾸지 않는다", () => {
    const list = [fd("P2", "open", "a"), fd("P0", "open", "b")];
    cardLines(task(list), true);
    expect(list.map((f) => f.text)).toEqual(["a", "b"]);
  });
});

describe("titleLetters · 탐색기와 동일", () => {
  it.each(["REVIEW", "FILES", "R", "", "ABCDEFGHIJKL"])("탐색기 titleLetters와 같은 결과: %s", (title) => {
    expect(titleLetters(title)).toEqual(filesTitleLetters(title));
  });

  it("REVIEW는 6글자, floor(6/2)=3번째 글자(I) 한 글자만 반전 — 탐색기 규칙", () => {
    const letters = titleLetters("REVIEW");
    expect(letters.map((l) => l.char).join("")).toBe("REVIEW");
    expect(letters.filter((l) => l.inverted).map((l) => l.char)).toEqual(["I"]);
  });
});

describe("하이라이트 색 상수", () => {
  it("REVIEW는 라벤더 면에 먹색 글자", () => {
    expect(REVIEW_ACCENT).toBe("#9d8ed6");
    expect(REVIEW_INK).toBe("#15171b");
  });
});

describe("isCalm · hexColor", () => {
  it("calm === true 일 때만 true", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [{ calm: "true" }, { calm: 1 }, { calm: false }, {}, null, undefined]) expect(isCalm(given)).toBe(false);
  });

  it("#로 시작하는 문자열만 통과, 아니면 fallback", () => {
    expect(hexColor("#9d8ed6", "#000000")).toBe("#9d8ed6");
    expect(hexColor("red", "#000000")).toBe("#000000");
    expect(hexColor(undefined, "#111111")).toBe("#111111");
    expect(hexColor("", "#222222")).toBe("#222222");
  });
});

describe("pulseFor", () => {
  it("blocked 도장만 점멸한다", () => {
    expect(pulseFor(stampFor("BLOCKED"), false)).toEqual({ from: 0.55, to: 1, period: 2800 });
    for (const label of ["IN_PROGRESS", "READY", "EMPTY"]) expect(pulseFor(stampFor(label), false)).toBeNull();
    expect(pulseFor(reviewStamp("fix"), false)).toBeNull();
  });

  it("calm이면 blocked도 점멸하지 않는다", () => {
    expect(pulseFor(stampFor("BLOCKED"), true)).toBeNull();
  });

  it("호출할 때마다 새 객체를 준다", () => {
    const a = pulseFor(stampFor("BLOCKED"), false);
    const b = pulseFor(stampFor("BLOCKED"), false);
    expect(a).not.toBe(b);
  });
});

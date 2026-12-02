// factory-review 화면이 그릴 표시 값을 계산한다(순수). herdr·gpui-kit·gpui-base를 import하지 않고 예외를 던지지 않는다.
// 문구·구성은 확정 목업(06-mockup-review-v1.html)을 따른다. 타입은 evidence.js가 소유한다.
import { normalizeFindings } from "./evidence.js";

/** @typedef {import("./evidence.js").TaskReview} TaskReview */
/** @typedef {import("./evidence.js").Finding} Finding */
/** @typedef {import("./evidence.js").ReviewModel} ReviewModel */
/** @typedef {{ label: string, tone: string }} Stamp */

/** REVIEW 영역 강조색(라벤더)과 그 위에 올리는 글자색(먹색). 영역마다 다르다. */
export const REVIEW_ACCENT = "#9d8ed6";
export const REVIEW_INK = "#15171b";

/** @type {Record<string, Stamp>} */
const VERDICT_STAMPS = {
  BLOCKED: { label: "BLOCKED", tone: "blocked" },
  IN_PROGRESS: { label: "IN PROGRESS", tone: "progress" },
  READY: { label: "READY", tone: "ready" },
  EMPTY: { label: "EMPTY", tone: "empty" },
};
/** @type {Record<string, Stamp>} */
const REVIEW_STAMPS = {
  pass: { label: "PASS", tone: "pass" },
  fix: { label: "FIX", tone: "fix" },
  none: { label: "NONE", tone: "none" },
};
/** @type {Record<string, Stamp>} */
const STATUS_LABELS = {
  completed: { label: "완료", tone: "done" },
  in_progress: { label: "진행 중", tone: "run" },
  pending: { label: "대기", tone: "wait" },
  blocked: { label: "막힘", tone: "blk" },
};

/** own 속성만 읽는다(`constructor` 같은 상속 키 방지) @param {Record<string, Stamp>} table @param {unknown} key @returns {Stamp|undefined} */
const lookup = (table, key) => (typeof key === "string" && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined);

/** 전체 판정 도장 @param {string} label */
export function stampFor(label) {
  const s = lookup(VERDICT_STAMPS, label);
  return s ? { ...s } : { label: "UNKNOWN", tone: "empty" };
}

/** task 최신 판정 도장 @param {TaskReview["review"]} review */
export function reviewStamp(review) {
  const s = lookup(REVIEW_STAMPS, review);
  return s ? { ...s } : { label: "UNKNOWN", tone: "none" };
}

const STAGES = [
  ["L0'", "L0'"],
  ["L1", "L1"],
  ["L2", "L2"],
  ["L3", "L3"],
  ["human", "사람"],
];

/**
 * 단계 칩 5개. 도달한 단계까지 filled, `last`는 도달한 마지막 칸(목업의 윤곽선).
 * @param {TaskReview["stage"]} stage
 * @returns {{ label: string, tone: "filled"|"empty", last: boolean }[]}
 */
export function stageChips(stage) {
  const reached = STAGES.findIndex(([key]) => key === stage);
  return STAGES.map(([, label], i) => ({ label, tone: i <= reached ? "filled" : "empty", last: i === reached }));
}

/**
 * 요약 칩. 건수는 model이 센 값(구조화된 열린 지적만)을 그대로 쓴다.
 * @param {ReviewModel["stats"]} stats
 * @returns {{ label: string, tone: "normal"|"p0"|"warn" }[]}
 */
export function summaryChips(stats) {
  return [
    { label: `완료 ${stats.done}/${stats.total}`, tone: "normal" },
    { label: `P0 ${stats.open.P0} · P1 ${stats.open.P1} · P2 ${stats.open.P2}`, tone: stats.open.P0 > 0 ? "p0" : "normal" },
    { label: `실패 ${stats.failures}`, tone: stats.failures > 0 ? "warn" : "normal" },
    { label: `escalation ${stats.escalations}`, tone: "normal" },
  ];
}

/** @param {string|null} s */
const strengthRank = (s) => {
  const m = typeof s === "string" ? /^S(\d)$/.exec(s) : null;
  return m ? Number(m[1]) : null;
};

/**
 * 강도 표기 `S2/S2`. 달성이 요구보다 낮으면 short(목업은 " 미달"을 덧붙인다).
 * @param {string|null} required
 * @param {string|null} achieved
 * @returns {{ text: string, short: boolean }}
 */
export function strengthLabel(required, achieved) {
  const r = strengthRank(required);
  const a = strengthRank(achieved);
  const short = r !== null && a !== null && a < r;
  return { text: `${required ?? "-"}/${achieved ?? "-"}${short ? " 미달" : ""}`, short };
}

const SEV_RANK = { P0: 0, P1: 1, P2: 2 };

/**
 * 카드의 지적 줄. open이 먼저, 같으면 P0→P1→P2, 같으면 입력 순서.
 * @param {Finding[]} findings
 */
function sortedFindings(findings) {
  return findings
    .map((f, i) => ({ f, i }))
    .sort((x, y) => {
      const open = (x.f.status === "open" ? 0 : 1) - (y.f.status === "open" ? 0 : 1);
      if (open !== 0) return open;
      const sev = (SEV_RANK[x.f.sev] ?? 3) - (SEV_RANK[y.f.sev] ?? 3);
      return sev !== 0 ? sev : x.i - y.i;
    })
    .map((x) => x.f);
}

/**
 * @typedef {{ sev: Finding["sev"], text: string, status: Finding["status"], location?: string,
 *             legacy: boolean, legacyLabel: string|null, strike: boolean, dim: boolean,
 *             badge: "해소"|"보류"|null }} FindingLine
 */

/** @param {Finding} f @returns {FindingLine} */
function lineOf(f) {
  /** @type {FindingLine} */
  const line = {
    sev: f.sev,
    text: f.text,
    status: f.status,
    legacy: f.origin === "note",
    legacyLabel: f.origin === "note" ? "구조화되지 않은 기록" : null,
    strike: f.status === "fixed",
    dim: f.status === "fixed",
    badge: f.status === "fixed" ? "해소" : f.status === "deferred" ? "보류" : null,
  };
  if (typeof f.file === "string") line.location = typeof f.line === "number" ? `${f.file}:${f.line}` : f.file;
  return line;
}

/**
 * task 카드의 상단 줄과 지적 줄. 접힌 카드(expanded=false)는 정렬 뒤 첫 줄(열린 지적이 있으면 그중 가장 높은 심각도)
 * 한 줄과 나머지 건수만, 펼친 카드는 전부 보여 준다.
 * @param {TaskReview} task
 * @param {boolean} [expanded]
 * @returns {{ head: { id: string, title: string, status: Stamp }, lines: FindingLine[], more: number, moreLabel: string }}
 */
export function cardLines(task, expanded = false) {
  const all = sortedFindings(normalizeFindings(task.findings)).map(lineOf);
  const lines = expanded ? all : all.slice(0, 1);
  const more = expanded ? 0 : Math.max(0, all.length - 1);
  return {
    head: { id: task.id, title: task.title, status: { ...(lookup(STATUS_LABELS, task.status) ?? { label: "대기", tone: "wait" }) } },
    lines,
    more,
    moreLabel: more > 0 ? `+${more}건 더 보기` : "",
  };
}

// 제목 글자 크기. mods/factory-files/browse.js의 TITLE_SIZES와 같은 값(복제 — 동일성은 tests/review-view.test.mjs가 단언).
const TITLE_SIZES = [13, 16, 12, 15, 13, 15, 12, 14];

/**
 * 제목 장식: 글자마다 크기가 다르고 가운데 한 글자를 반전한다.
 * @param {string} title
 * @returns {{ char: string, size: number, inverted: boolean }[]}
 */
export function titleLetters(title) {
  const middle = Math.floor(title.length / 2);
  return [...title].map((char, i) => ({ char, size: TITLE_SIZES[i % TITLE_SIZES.length], inverted: i === middle }));
}

/**
 * layout props의 calm. true일 때만 장식·모션을 끈다.
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

/**
 * gpui의 색 타입(`#…`)으로 좁힌다.
 * @param {string | undefined} value
 * @param {`#${string}`} fallback
 * @returns {`#${string}`}
 */
export function hexColor(value, fallback) {
  return typeof value === "string" && isHex(value) ? value : fallback;
}

/** @param {string} value @returns {value is `#${string}`} */
function isHex(value) {
  return value.startsWith("#");
}

// 점멸: 글자가 읽히도록 하한을 높게, 주기는 느리게(눈 피로 방지).
const PULSE = { from: 0.55, to: 1, period: 2800 };
/**
 * blocked 도장만 점멸한다. calm이면 null(모션 없음).
 * @param {{ tone: string }} item
 * @param {boolean} calm
 */
export function pulseFor(item, calm) {
  return !calm && item.tone === "blocked" ? { ...PULSE } : null;
}

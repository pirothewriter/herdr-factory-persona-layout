// factory-status의 순수 로직. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.

/** @typedef {{ ts: string, event: string, [k: string]: unknown }} Event */
/** @typedef {{ loop: string, slug: string, since: string, lastTs: string }} ActiveLoop */
/** @typedef {{ pending: number, inProgress: number, completed: number, blocked: number, total: number }} TaskCounts */

/** @param {unknown} v @returns {v is Event} */
const isEvent = (v) =>
  typeof v === "object" && v !== null && "ts" in v && typeof v.ts === "string" && "event" in v && typeof v.event === "string";

/**
 * 런 로그(JSONL)를 파싱한다. 빈 줄, 깨진 줄, 문자열 ts·event가 없는 줄은 건너뛴다(예외 없음).
 * @param {string} text
 * @returns {Event[]}
 */
export function parseRunLog(text) {
  /** @type {Event[]} */
  const events = [];
  for (const line of text.split("\n")) {
    try {
      const value = /** @type {unknown} */ (JSON.parse(line.trim()));
      if (isEvent(value)) events.push(value);
    } catch {
      // 쓰는 중이거나 손상된 줄 하나가 나머지를 막지 않게 한다.
    }
  }
  return events;
}

/**
 * (loop, slug)마다 loop_start로 연 뒤 끝나지 않았으면 활성으로 본다(최선 노력).
 * loop_end는 `step` 필드가 없거나, 비활성에서 활성으로 연 loop_start의 `step`과 같을 때만 loop를 끝낸다.
 * 그 밖의 loop_end는 단계 종료일 뿐이다. 순서는 로그의 줄 순서를 따르며,
 * 결과는 (loop, slug)가 처음 시작된 순서다.
 * @param {Event[]} events
 * @returns {ActiveLoop[]}
 */
export function activeLoops(events) {
  /** @type {Map<string, ActiveLoop & { active: boolean, openStep: unknown }>} */
  const seen = new Map();
  for (const e of events) {
    const { loop, slug, ts } = e;
    if (typeof loop !== "string" || typeof slug !== "string") continue;
    const key = JSON.stringify([loop, slug]);
    let at = seen.get(key);
    if (e.event === "loop_start") {
      if (!at) seen.set(key, (at = { loop, slug, since: ts, lastTs: ts, active: false, openStep: undefined }));
      if (!at.active) at.openStep = e.step; // 활성 중의 추가 start는 연 step을 바꾸지 않는다.
      at.since = ts;
      at.active = true;
    }
    if (!at) continue;
    at.lastTs = ts;
    if (e.event === "loop_end" && (!("step" in e) || e.step === at.openStep)) at.active = false;
  }
  return [...seen.values()].filter((l) => l.active).map(({ loop, slug, since, lastTs }) => ({ loop, slug, since, lastTs }));
}

/**
 * 03-tasks.md의 줄 첫머리 `**Status:**` 바로 뒤 표식을 센다. 표식 뒤 설명은 보지 않는다.
 * @param {string} md
 * @returns {TaskCounts}
 */
export function taskCounts(md) {
  const counts = { pending: 0, inProgress: 0, completed: 0, blocked: 0, total: 0 };
  const keys = /** @type {const} */ ({ "⏳": "pending", "🔄": "inProgress", "✅": "completed", "⛔": "blocked" });
  for (const [, mark] of md.matchAll(/^\*\*Status:\*\*[ \t]*(⏳|🔄|✅|⛔)/gmu)) {
    counts[keys[/** @type {keyof typeof keys} */ (mark)]]++;
    counts.total++;
  }
  return counts;
}

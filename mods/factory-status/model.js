// factory-status의 순수 로직. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.

/** @typedef {{ ts: string, event: string, [k: string]: unknown }} Event */
/** @typedef {{ loop: string, slug: string, since: string, lastTs: string }} ActiveLoop */
/** @typedef {{ pending: number, inProgress: number, completed: number, blocked: number, total: number }} TaskCounts */
/** @typedef {{ state: "waiting" | "none" | "unknown", loop?: string, slug?: string, since?: string }} Waiting */
/** @typedef {{ task: string, result: string }} Verify `task`는 `slug:task` 그룹 키(task가 없으면 `slug:(gate)`) */
/** @typedef {{ path: string, branch: string | null }} Worktree `branch`는 `refs/heads/…` 전체 ref, detached·bare는 null */
/**
 * @typedef {{
 *   loops: ActiveLoop[],
 *   tasks: TaskCounts,
 *   gate: { count: number, last: { gate: string | null, reason: string | null, ts: string } | null },
 *   escalation: { count: number, last: { reason: string | null, ts: string } | null },
 *   waiting: Waiting,
 *   agents: { total: number, working: number, blocked: number },
 *   worktrees: number,
 *   evidence: { pass: number, fail: number, other: number },
 * }} Summary
 */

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

/**
 * 명시 이벤트 `human_wait`/`human_resume`로 사람 대기를 판단한다. 두 이벤트가 하나도 없으면 "unknown"이다.
 * 해소는 같은 (loop, slug)에만 적용되고, 여러 대기 중이면 로그의 줄 순서상 가장 최근 것을 돌려준다.
 * @param {Event[]} events
 * @returns {Waiting}
 */
export function waitingFrom(events) {
  /** @type {Map<string, Waiting>} 넣은 순서가 곧 대기를 시작한 순서다. */
  const open = new Map();
  let seen = false;
  for (const { event, loop, slug, ts } of events) {
    if (event !== "human_wait" && event !== "human_resume") continue;
    if (typeof loop !== "string" || typeof slug !== "string") continue;
    seen = true;
    const key = JSON.stringify([loop, slug]);
    open.delete(key);
    if (event === "human_wait") open.set(key, { state: "waiting", loop, slug, since: ts });
  }
  return [...open.values()].at(-1) ?? { state: seen ? "none" : "unknown" };
}

/**
 * `expect`가 green인 `verify`만 (slug, task)마다 마지막 줄의 결과를 남긴다. 처음 나온 순서로 반환한다.
 * @param {Event[]} events
 * @returns {Verify[]}
 */
export function filterVerify(events) {
  /** @type {Map<string, string>} */
  const last = new Map();
  for (const e of events) {
    if (e.event !== "verify" || e.expect !== "green") continue;
    const { slug, task, result } = e;
    if (typeof slug !== "string" || typeof result !== "string") continue;
    last.set(`${slug}:${task ?? "(gate)"}`, result);
  }
  return [...last].map(([task, result]) => ({ task, result }));
}

/**
 * `git worktree list --porcelain` 출력을 파싱한다.
 * @param {string} porcelain
 * @returns {Worktree[]}
 */
export function parseWorktrees(porcelain) {
  /** @type {Worktree[]} */
  const list = [];
  for (const block of porcelain.replaceAll("\r\n", "\n").split("\n\n")) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path) list.push({ path, branch: /^branch (.+)$/m.exec(block)?.[1] ?? null });
  }
  return list;
}

/**
 * 브랜치가 `factory/`인 worktree 수. 정리하지 않은 것도 센다.
 * @param {Worktree[]} list
 * @returns {number}
 */
export function countFactoryWorktrees(list) {
  return list.filter((w) => w.branch?.startsWith("refs/heads/factory/")).length;
}

/** @param {unknown} v @returns {string | null} */
const text = (v) => (typeof v === "string" ? v : null);

/**
 * 상태바에 필요한 값을 한 객체로 묶는다. `today`는 기기 현지 날짜(`YYYY-MM-DD`)이고,
 * gate·escalation은 `ts`의 날짜가 이와 같은 것만 센다.
 * @param {{ events: Event[], tasksMd: string, agents: { status: string }[], worktrees: Worktree[], today: string }} input
 * @returns {Summary}
 */
export function summarize({ events, tasksMd, agents, worktrees, today }) {
  const todays = events.filter((e) => e.ts.startsWith(today));
  const gates = todays.filter((e) => e.event === "gate_block");
  const escalations = todays.filter((e) => e.event === "escalation" && e.to === "human");
  const gate = gates.at(-1);
  const escalation = escalations.at(-1);
  const results = filterVerify(events);
  const pass = results.filter((r) => r.result === "pass").length;
  const fail = results.filter((r) => r.result === "fail").length;
  return {
    loops: activeLoops(events),
    tasks: taskCounts(tasksMd),
    gate: {
      count: gates.length,
      last: gate ? { gate: text(gate.gate), reason: text(gate.reason), ts: gate.ts } : null,
    },
    escalation: {
      count: escalations.length,
      last: escalation ? { reason: text(escalation.reason), ts: escalation.ts } : null,
    },
    waiting: waitingFrom(events),
    agents: {
      total: agents.length,
      working: agents.filter((a) => a.status === "working").length,
      blocked: agents.filter((a) => a.status === "blocked").length,
    },
    worktrees: countFactoryWorktrees(worktrees),
    evidence: { pass, fail, other: results.length - pass - fail },
  };
}

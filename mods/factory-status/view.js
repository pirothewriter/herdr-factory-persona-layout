// factory-status의 읽기 순서와 표시 문구. 파일 읽기는 주입받아 vitest에서 바로 검사한다.
import { activeLoops, countFactoryWorktrees, parseRunLog, parseWorktrees, summarize, taskCounts } from "./model.js";

/** @typedef {import("./model.js").ActiveLoop} ActiveLoop */
/** @typedef {import("./model.js").TaskCounts} TaskCounts */
/** @typedef {import("./model.js").Worktree} Worktree */
/** @typedef {Pick<import("./model.js").Summary, "gate" | "escalation" | "waiting" | "evidence">} LogFacts */
/**
 * @typedef {object} StatusResult
 * @property {{ loop: ActiveLoop | null, tasks: TaskCounts | null }} summary
 * @property {{ log: "missing" | "tooBig" | "error" | null, tasks: "missing" | "tooBig" | "error" | "badSlug" | null }} sourceErrors
 * @property {LogFacts | null} facts 로그를 읽지 못하면 null(0건과 구별)
 */
/**
 * @typedef {object} Live 로그와 따로 갱신되는 값
 * @property {{ status: string }[]} agents
 * @property {Worktree[] | "error" | null} worktrees null은 target이 없거나 아직 읽기 전
 * @property {boolean} showBlocked
 * @property {boolean} watchFailed
 */
/**
 * @typedef {object} BarItem
 * @property {string} text
 * @property {boolean} alert
 * @property {"hot" | "ok"} [pill] 상태 알약. hot은 사람이 볼 것(대기·1건 이상), ok는 0건
 * @property {"working" | "blocked" | "clear"} [mark] agents 요약 마름모. blocked가 working보다 우선
 * @property {boolean} [wait] 사람을 기다리는 항목. 점멸 대상은 이것뿐이다
 */

/**
 * bin/run-log가 파일 이름을 정하는 방식과 같게 로컬 날짜를 쓴다.
 * @param {Date} now
 */
export function logFileName(now) {
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}.jsonl`;
}

/**
 * summarize의 today. 로그 ts와 비교하므로 로컬 날짜 `YYYY-MM-DD`다.
 * @param {Date} now
 */
export function localDate(now) {
  return logFileName(now).replace(/^(\d{4})(\d{2})(\d{2})\.jsonl$/, "$1-$2-$3");
}

/**
 * 마지막 이벤트가 가장 최근인 활성 loop. 시각이 같으면 뒤의 항목.
 * @param {ActiveLoop[]} loops
 * @returns {ActiveLoop | null}
 */
export function latestActive(loops) {
  /** @type {ActiveLoop | null} */
  let latest = null;
  for (const l of loops) if (!latest || Date.parse(l.lastTs) >= Date.parse(latest.lastTs)) latest = l;
  return latest;
}

/**
 * 로그에서 온 slug를 경로 한 칸으로만 쓸 수 있는지 본다.
 * @param {string} slug
 */
export function isSafeSlug(slug) {
  return slug !== "" && slug !== "." && slug !== ".." && !/[/\\:\x00-\x1f]/.test(slug);
}

/** @param {unknown} error */
const failure = (error) => (String(error).includes("exceeds 1 MiB") ? "tooBig" : "error");

/**
 * 오늘 로그를 읽고, 거기서 정해진 slug의 03-tasks.md를 이어서 읽는다. reject하지 않는다.
 * @param {(path: string) => Promise<string | null>} read
 * @param {string} factory 팩토리 폴더 절대 경로
 * @param {Date} now
 * @returns {Promise<StatusResult>}
 */
export async function loadStatus(read, factory, now) {
  const root = factory.replaceAll("\\", "/").replace(/\/+$/, "");
  /** @type {StatusResult} */
  const result = { summary: { loop: null, tasks: null }, sourceErrors: { log: null, tasks: null }, facts: null };
  const { summary, sourceErrors } = result;

  try {
    const log = await read(`${root}/logs/runs/${logFileName(now)}`);
    if (log === null) sourceErrors.log = "missing";
    else {
      const events = parseRunLog(log);
      summary.loop = latestActive(activeLoops(events));
      const { gate, escalation, waiting, evidence } = summarize({
        events, tasksMd: "", agents: [], worktrees: [], today: localDate(now),
      });
      result.facts = { gate, escalation, waiting, evidence };
    }
  } catch (e) {
    sourceErrors.log = failure(e);
  }
  if (!summary.loop) return result;

  if (!isSafeSlug(summary.loop.slug)) {
    sourceErrors.tasks = "badSlug";
    return result;
  }
  try {
    const md = await read(`${root}/doc/specs/${summary.loop.slug}/03-tasks.md`);
    if (md === null) sourceErrors.tasks = "missing";
    else summary.tasks = taskCounts(md);
  } catch (e) {
    sourceErrors.tasks = failure(e);
  }
  return result;
}

/**
 * ts는 run-log가 로컬 시간으로 쓰므로 문자열의 시:분을 그대로 보인다.
 * @param {string | undefined} ts
 */
const clock = (ts) => /T(\d{2}:\d{2})/.exec(ts ?? "")?.[1] ?? "--:--";

const REASON_MAX = 24;
/**
 * 로그의 자유 문장을 한 줄 REASON_MAX자로 줄인다.
 * @param {string | null} value
 */
const clip = (value) => {
  const chars = [...(value ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > REASON_MAX ? `${chars.slice(0, REASON_MAX).join("")}…` : chars.join("");
};

/**
 * @param {string} label
 * @param {number} count
 * @param {(string | null)[]} detail
 * @param {string | undefined} ts
 */
const counted = (label, count, detail, ts) => {
  const head = `${label} 오늘 ${count}건`;
  if (ts === undefined) return head;
  return [head, "· 마지막", detail.map(clip).filter(Boolean).join("/"), clock(ts)].filter(Boolean).join(" ");
};

const LOG_TEXT = { missing: "오늘 로그 없음", tooBig: "로그를 읽지 못함(크기)", error: "로그를 읽지 못함" };
const TASKS_TEXT = {
  missing: "task 없음",
  tooBig: "task를 읽지 못함(크기)",
  error: "task를 읽지 못함",
  badSlug: "task를 읽지 않음(slug 형식)",
};

/**
 * loop·task 문구.
 * @param {Pick<StatusResult, "summary" | "sourceErrors">} result
 * @returns {string[]}
 */
export function statusParts({ summary: { loop, tasks }, sourceErrors }) {
  if (sourceErrors.log) return [LOG_TEXT[sourceErrors.log]];
  if (!loop) return ["활성 loop 없음"];
  const time = clock(loop.lastTs);
  const task = sourceErrors.tasks
    ? TASKS_TEXT[sourceErrors.tasks]
    : tasks && tasks.total > 0 ? `task ${tasks.completed}/${tasks.total}` : TASKS_TEXT.missing;
  return [`loop ${loop.loop} (마지막 이벤트 ${time})`, task];
}

/**
 * 상태바에 왼쪽부터 놓을 항목. 좁으면 오른쪽부터 잘리므로 순서가 곧 우선순위다.
 * @param {StatusResult} result
 * @param {Live} live
 * @returns {BarItem[]}
 */
export function barItems(result, { agents, worktrees, showBlocked, watchFailed }) {
  /** @type {BarItem[]} */
  const items = [];
  const add = (/** @type {string} */ text, alert = false, /** @type {Pick<BarItem, "pill" | "mark" | "wait">} */ look = {}) =>
    items.push({ text, alert, ...look });
  const pill = (/** @type {number} */ count) => ({ pill: /** @type {"hot" | "ok"} */ (count > 0 ? "hot" : "ok") });
  const { facts } = result;

  if (watchFailed) add("자동 갱신 중단");
  for (const part of statusParts(result)) add(part);
  if (facts) {
    const { waiting, gate, escalation, evidence } = facts;
    if (waiting.state === "waiting") add(`대기 중: ${waiting.loop} ${clock(waiting.since)}`, true, { pill: "hot", wait: true });
    add(counted("gate", gate.count, [gate.last?.gate ?? null, gate.last?.reason ?? null], gate.last?.ts), false, pill(gate.count));
    add(counted("escalation", escalation.count, [escalation.last?.reason ?? null], escalation.last?.ts), false, pill(escalation.count));
    const other = evidence.other > 0 ? ` · 기타 ${evidence.other}` : "";
    add(`증거 pass ${evidence.pass} · fail ${evidence.fail}${other}`);
  }
  const herdr = summarize({ events: [], tasksMd: "", agents, worktrees: [], today: "" }).agents;
  const blocked = showBlocked ? ` · ${herdr.blocked} blocked` : "";
  const mark = herdr.blocked > 0 ? "blocked" : herdr.working > 0 ? "working" : "clear";
  add(`herdr agents ${herdr.working} working / ${herdr.total}${blocked}`, false, { mark });
  if (worktrees === "error") add("factory worktree 읽지 못함");
  else if (worktrees) add(`factory worktree ${countFactoryWorktrees(worktrees)}`);
  // 알림이 아닌 빈 정보라 가장 먼저 잘리게 맨 끝에 둔다.
  if (facts?.waiting.state === "unknown") add("대기 정보 없음");
  return items;
}

/**
 * layout props의 calm. true일 때만 장식·모션을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

// 점멸: 글자가 읽히도록 하한을 높게, 주기는 느리게(눈 피로 방지).
const PULSE = { from: 0.55, to: 1, period: 2800 };
/**
 * 대기 중 알약의 점멸 정책. calm이거나 대기 항목이 아니면 null(모션 없음).
 *
 * @param {BarItem} item
 * @param {boolean} calm
 */
export function pulseFor(item, calm) {
  return !calm && item.wait === true ? { ...PULSE } : null;
}

const WORKTREE_INTERVAL_MS = 30_000;

/**
 * 로그가 바뀔 때마다 git을 띄우지 않게 간격을 둔다.
 * @param {number | null} lastAt 마지막으로 실행한 시각(ms)
 * @param {number} now
 */
export function shouldRefreshWorktrees(lastAt, now) {
  return lastAt === null || now - lastAt >= WORKTREE_INTERVAL_MS;
}

/**
 * target의 worktree 목록. reject하지 않고 실패는 "error"다.
 * @param {(command: string, args: string[], options: { cwd: string, timeout: number }) => Promise<{ code: number, stdout: string }>} run
 * @param {string} target
 * @returns {Promise<Worktree[] | "error">}
 */
export async function loadWorktrees(run, target) {
  try {
    const { code, stdout } = await run("git", ["worktree", "list", "--porcelain"], { cwd: target, timeout: 10000 });
    return code === 0 ? parseWorktrees(stdout) : "error";
  } catch {
    return "error";
  }
}

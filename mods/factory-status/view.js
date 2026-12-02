// factory-status의 읽기 순서와 표시 문구. 파일 읽기는 주입받아 vitest에서 바로 검사한다.
import { activeLoops, parseRunLog, taskCounts } from "./model.js";

/** @typedef {import("./model.js").ActiveLoop} ActiveLoop */
/** @typedef {import("./model.js").TaskCounts} TaskCounts */
/**
 * @typedef {object} StatusResult
 * @property {{ loop: ActiveLoop | null, tasks: TaskCounts | null }} summary
 * @property {{ log: "missing" | "tooBig" | "error" | null, tasks: "missing" | "tooBig" | "error" | "badSlug" | null }} sourceErrors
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
  const result = { summary: { loop: null, tasks: null }, sourceErrors: { log: null, tasks: null } };
  const { summary, sourceErrors } = result;

  try {
    const log = await read(`${root}/logs/runs/${logFileName(now)}`);
    if (log === null) sourceErrors.log = "missing";
    else summary.loop = latestActive(activeLoops(parseRunLog(log)));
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

const LOG_TEXT = { missing: "오늘 로그 없음", tooBig: "로그를 읽지 못함(크기)", error: "로그를 읽지 못함" };
const TASKS_TEXT = {
  missing: "task 없음",
  tooBig: "task를 읽지 못함(크기)",
  error: "task를 읽지 못함",
  badSlug: "task를 읽지 않음(slug 형식)",
};

/**
 * 상태바에 왼쪽부터 놓을 문구들.
 * @param {StatusResult} result
 * @returns {string[]}
 */
export function statusParts({ summary: { loop, tasks }, sourceErrors }) {
  if (sourceErrors.log) return [LOG_TEXT[sourceErrors.log]];
  if (!loop) return ["활성 loop 없음"];
  // ts는 run-log가 로컬 시간으로 쓰므로 문자열의 시:분을 그대로 보인다.
  const time = /T(\d{2}:\d{2})/.exec(loop.lastTs)?.[1] ?? "--:--";
  const task = sourceErrors.tasks
    ? TASKS_TEXT[sourceErrors.tasks]
    : tasks && tasks.total > 0 ? `task ${tasks.completed}/${tasks.total}` : TASKS_TEXT.missing;
  return [`loop ${loop.loop} (마지막 이벤트 ${time})`, task];
}

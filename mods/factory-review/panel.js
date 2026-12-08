// factory-review 패널 상태(shared)와 "작업" 절의 순수 로직. 어떤 입력에도 예외를 던지지 않는다.
import { isSafeSlug } from "./tasks.js";

/** review에서 직접 고른 slug를 저장하는 shared 키. 값: { slug: string } */
export const REVIEW_KEY = "factory-review.selected";

/**
 * shared에 저장된 값에서 복원할 slug. record이고 slug가 isSafeSlug를 통과할 때만.
 * @param {unknown} value
 * @returns {string | null}
 */
export function restoreSlug(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  /** @type {unknown} */
  let slug;
  try {
    slug = /** @type {Record<string, unknown>} */ (value).slug;
  } catch {
    return null;
  }
  return isSafeSlug(slug) ? slug : null;
}

/** @type {Record<"pending"|"in_progress"|"completed"|"blocked", string>} */
const LABELS = { pending: "대기", in_progress: "진행", completed: "완료", blocked: "막힘" };

/**
 * parseTasksMd 결과를 표시 행으로. 순서·failures 보존, 상태마다 label.
 * @param {{ id: string, title: string, status: "pending"|"in_progress"|"completed"|"blocked", failures: number }[]} tasks
 * @returns {{ id: string, title: string, status: string, label: string, failures: number }[]}
 */
export function taskRows(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    label: LABELS[t.status] ?? t.status,
    failures: t.failures,
  }));
}

/**
 * "작업" 절 헤더 요약. 빈 배열은 "task 없음", 아니면 "완료 n/m", 막힘이 있으면 " · 막힘 k"를 붙인다.
 * @param {{ status: string }[]} tasks
 * @returns {string}
 */
export function taskSummary(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return "task 없음";
  const done = tasks.filter((t) => t.status === "completed").length;
  const blocked = tasks.filter((t) => t.status === "blocked").length;
  const base = `완료 ${done}/${tasks.length}`;
  return blocked > 0 ? `${base} · 막힘 ${blocked}` : base;
}

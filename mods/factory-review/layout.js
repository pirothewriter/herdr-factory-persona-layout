// factory-review 화면 보조 순수 로직: 파일별 안내를 task 카드용으로, 과거 기록 수. 예외를 던지지 않는다.
import { normalizeFindings } from "./evidence.js";

/** @typedef {import("./evidence.js").TaskReview} TaskReview */

const DETAILS = /** @type {const} */ ({
  "너무 큼": "이 task 증거는 1 MiB를 넘어 읽지 않았습니다 (다른 task는 그대로)",
  "읽지 못함": "이 task 증거를 읽지 못했습니다 (다른 task는 그대로)",
});

/**
 * providers.js가 남긴 `"<id>: 너무 큼"`·`"<id>: 읽지 못함"` 안내를 task id별로 모은다.
 * @param {unknown} notes `ReviewModel.notes`
 * @returns {Map<string, { label: string, detail: string }>}
 */
export function taskErrors(notes) {
  /** @type {Map<string, { label: string, detail: string }>} */
  const errors = new Map();
  if (!Array.isArray(notes)) return errors;
  for (const note of notes) {
    const m = typeof note === "string" ? /^(\d+\.\d+): (너무 큼|읽지 못함)$/.exec(note) : null;
    if (m) errors.set(m[1], { label: m[2], detail: DETAILS[/** @type {"너무 큼"|"읽지 못함"} */ (m[2])] });
  }
  return errors;
}

/**
 * 건수·판정에 들어가지 않는 "구조화되지 않은 기록"(열린 note 지적) 수.
 * @param {TaskReview[]} tasks
 * @returns {number}
 */
export function legacyCount(tasks) {
  if (!Array.isArray(tasks)) return 0;
  let n = 0;
  for (const t of tasks) {
    for (const f of normalizeFindings(t?.findings)) if (f.origin === "note" && f.status === "open") n++;
  }
  return n;
}

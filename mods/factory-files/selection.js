// 탐색기에서 고른 문서를 뷰어에 넘기는 shared 값의 순수 로직

/** factory-viewer/doc.js의 상수와 같아야 한다(mod끼리는 import할 수 없다). */
export const SELECTED_KEY = "factory-files.selected";

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * space의 선택을 교체한 새 값을 만든다. 살아 있지 않은 space와 path가 없는 항목은 버린다.
 *
 * @param {unknown} current shared에서 읽은 값
 * @param {string} space
 * @param {string} path
 * @param {number} at 선택 시각(ms)
 * @param {string[]} liveSpaceIds
 * @returns {Record<string, {path: string, at: number}>}
 */
export function mergeSelected(current, space, path, at, liveSpaceIds) {
  /** @type {[string, {path: string, at: number}][]} */
  const entries = [];
  for (const [id, entry] of Object.entries(isRecord(current) ? current : {})) {
    if (id === space || !liveSpaceIds.includes(id)) continue;
    if (!isRecord(entry) || typeof entry.path !== "string") continue;
    entries.push([id, { path: entry.path, at: typeof entry.at === "number" ? entry.at : 0 }]);
  }
  entries.push([space, { path, at }]);
  return Object.fromEntries(entries);
}

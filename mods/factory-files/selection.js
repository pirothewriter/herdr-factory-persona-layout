// 탐색기에서 고른 문서를 뷰어에 넘기는 shared 값의 순수 로직
import { absolutePath } from "./browse.js";
import { normalizePath } from "./tree.js";

/** factory-viewer/doc.js의 상수와 같아야 한다(mod끼리는 import할 수 없다). */
export const SELECTED_KEY = "factory-files.selected";

/** 오른쪽 패널의 활성 탭을 기록하는 shared 키. factory-panel-tabs/tabs.js·factory-viewer/doc.js와 같아야 한다. */
export const PANEL_KEY = "factory-panel.active";

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 경로 비교용 값. Windows 경로라 대소문자를 무시한다.
 *
 * @param {string} path
 */
const compareKey = (path) => normalizePath(path).toLowerCase();

/**
 * 현재 space에서 고른 파일의 비교용 값. 선택이 없거나 모양이 맞지 않으면 null.
 *
 * @param {unknown} value shared에서 읽은 값
 * @param {string | null | undefined} space
 * @returns {string | null}
 */
export function selectedKey(value, space) {
  if (!space || !isRecord(value)) return null;
  const entry = value[space];
  return isRecord(entry) && typeof entry.path === "string" ? compareKey(entry.path) : null;
}

/**
 * 트리의 행이 지금 연 파일인지.
 *
 * @param {string | null} selected selectedKey의 결과
 * @param {string} root 트리의 저장소
 * @param {{ type: "dir" | "file" | "more", path: string }} node
 * @returns {boolean}
 */
export function isSelectedRow(selected, root, node) {
  return selected !== null && node.type === "file" && compareKey(absolutePath(root, node.path)) === selected;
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

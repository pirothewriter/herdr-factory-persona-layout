// 뷰어의 문서 표시 보조 순수 로직

/** factory-files/selection.js의 상수와 같아야 한다(mod끼리는 import할 수 없다). */
export const SELECTED_KEY = "factory-files.selected";

// http(s) + (userinfo@) + 비어 있지 않은 host + (:port)
const OPENABLE_LINK = /^https?:\/\/(?:[^\s/?#\\]*@)?(?:\[[0-9a-f:.]+\]|[^\s/?#\\@:[\]]+)(?::\d*)?(?:[/?#]|$)/i;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * limit(UTF-16 길이)을 넘으면 자른다. 서로게이트 쌍 중간에서는 한 글자 덜 자른다.
 *
 * @param {string} text
 * @param {number} limit 0 이상의 정수
 * @returns {{text: string, truncated: boolean}}
 */
export function truncate(text, limit) {
  if (text.length <= limit) return { text, truncated: false };
  const last = text.charCodeAt(limit - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit;
  return { text: text.slice(0, end), truncated: true };
}

/**
 * 브라우저로 열어도 되는 링크인지: http(s)이고 host가 있어야 한다.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isOpenableLink(url) {
  return OPENABLE_LINK.test(url);
}

/**
 * shared 값에서 현재 space의 선택을 꺼낸다. 모양이 맞지 않으면 null.
 *
 * @param {unknown} value
 * @param {string | null | undefined} space
 * @returns {{path: string, at: number} | null}
 */
export function pickSelected(value, space) {
  if (!space || !isRecord(value)) return null;
  const entry = value[space];
  if (!isRecord(entry) || typeof entry.path !== "string") return null;
  return { path: entry.path, at: typeof entry.at === "number" ? entry.at : 0 };
}

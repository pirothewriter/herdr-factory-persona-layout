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

/**
 * shared 값에서 모든 space 중 가장 최근(at 최대)에 고른 문서를 꺼낸다. space와 무관하게 마지막 문서 하나.
 * at이 숫자가 아니면 0으로 본다. 동률이면 Object.keys 순서상 먼저인 항목. path가 문자열이 아닌 항목은 건너뛴다.
 * 모양이 맞지 않거나 유효 항목이 없으면 null. 예외를 던지지 않는다.
 *
 * @param {unknown} value
 * @returns {{path: string, at: number} | null}
 */
export function pickLatest(value) {
  if (!isRecord(value)) return null;
  /** @type {{path: string, at: number} | null} */
  let latest = null;
  for (const key of Object.keys(value)) {
    const entry = value[key];
    if (!isRecord(entry) || typeof entry.path !== "string") continue;
    const at = typeof entry.at === "number" ? entry.at : 0;
    if (latest === null || at > latest.at) latest = { path: entry.path, at };
  }
  return latest;
}

/**
 * factory-files/tree.js의 normalizePath와 같은 규칙이어야 한다(mod끼리는 import할 수 없다).
 * `/` 구분자, 소문자 드라이브 문자, `\\?\` 접두와 끝 `/` 제거(루트는 유지).
 *
 * @param {string} p
 * @returns {string}
 */
export function normalizePath(p) {
  let s = p.replaceAll("\\", "/");
  if (s.startsWith("//?/")) {
    if (!/^[A-Za-z]:/.test(s.slice(4))) return s;
    s = s.slice(4);
  }
  s = s.replace(/^[A-Za-z]:/, (drive) => drive.toLowerCase());
  const trimmed = s.replace(/\/+$/, "");
  if (trimmed === s) return s;
  // 슬래시를 모두 떼면 루트가 사라지는 경우(`/`, `c:/`)는 하나를 남긴다.
  return trimmed === "" || /^[a-z]:$/.test(trimmed) ? `${trimmed}/` : trimmed;
}

/**
 * 파일이 들어 있는 폴더(정규화된 표기). watch 대상이다.
 *
 * @param {string} file 절대 경로
 * @returns {string}
 */
export function parentDir(file) {
  const path = normalizePath(file);
  return normalizePath(path.slice(0, path.lastIndexOf("/") + 1));
}

/**
 * 파일이 있는 폴더를 watch한 배치를 보고 다시 읽을지 정한다.
 * 그 파일이 있거나, 감시 폴더 자체가 있으면(전체를 다시 읽으라는 뜻) true.
 * Windows 경로는 대소문자만 다를 수 있어 비교할 때만 소문자로 바꾼다(browse.js의 relativePath와 같음).
 *
 * @param {string[]} paths watchFolder가 돌려준 경로
 * @param {string} file 보고 있는 파일의 절대 경로
 * @returns {boolean}
 */
export function needsReload(paths, file) {
  const target = normalizePath(file).toLowerCase();
  const dir = parentDir(file).toLowerCase();
  return paths.some((p) => {
    const changed = normalizePath(p).toLowerCase();
    return changed === target || changed === dir;
  });
}

/**
 * layout props의 calm. true일 때만 장식·모션을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

/**
 * 헤더 버튼: 레이블, 요소 id, `layout.select` 인자. child는 layouts/factory.json의 child id와 같아야 한다.
 *
 * @returns {{label: string, id: string, args: {stack: string, child: string}}[]}
 */
export function headerButtons() {
  return ["changes", "review"].map((child) => ({
    label: child,
    id: `factory-viewer-${child}`,
    args: { stack: "panel-body", child },
  }));
}

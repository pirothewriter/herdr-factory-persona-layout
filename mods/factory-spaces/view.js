// factory-spaces 화면의 순수 로직. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.
// mod끼리는 import할 수 없어 mods/factory-files/browse.js의 같은 코드를 복제했다(tests/spaces-view.test.mjs가 동일성을 확인).

// 제목 글자 크기. 목업 v4의 불규칙한 비율을 13px 기준으로 옮긴 값.
const TITLE_SIZES = [13, 16, 12, 15, 13, 15, 12, 14];

/**
 * 제목 장식: 글자마다 크기가 다르고 가운데 한 글자를 반전한다.
 *
 * @param {string} title
 * @returns {{ char: string, size: number, inverted: boolean }[]}
 */
export function titleLetters(title) {
  const middle = Math.floor(title.length / 2);
  return [...title].map((char, i) => ({ char, size: TITLE_SIZES[i % TITLE_SIZES.length], inverted: i === middle }));
}

/**
 * gpui의 색 타입(`#…`)으로 좁힌다.
 *
 * @param {string | undefined} value
 * @param {`#${string}`} fallback
 * @returns {`#${string}`}
 */
export function hexColor(value, fallback) {
  return value !== undefined && isHex(value) ? value : fallback;
}

/**
 * @param {string} value
 * @returns {value is `#${string}`}
 */
function isHex(value) {
  return value.startsWith("#");
}

/**
 * layout props의 calm. true일 때만 장식을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

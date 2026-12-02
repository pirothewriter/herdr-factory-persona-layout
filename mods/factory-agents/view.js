// factory-agents 행의 순수 판정. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.

/**
 * @typedef {"working" | "alert" | "quiet" | "done" | "unknown"} Tone
 * alert만 산호 면+점멸, unknown은 점선이다.
 */

/** @type {Record<string, { label: string, tone: Tone }>} */
const STAMPS = {
  working: { label: "WORKING", tone: "working" },
  blocked: { label: "NEEDS YOU", tone: "alert" },
  idle: { label: "IDLE", tone: "quiet" },
  done: { label: "DONE", tone: "done" },
};

/**
 * 상태 → 도장 문구·톤. 알 수 없는 값은 UNKNOWN.
 *
 * @param {string | null | undefined} status
 * @returns {{ label: string, tone: Tone }}
 */
export function stampFor(status) {
  const known = typeof status === "string" && Object.hasOwn(STAMPS, status) ? STAMPS[status] : null;
  return known ? { ...known } : { label: "UNKNOWN", tone: "unknown" };
}

/**
 * 카드 윗줄의 앱 이름. null이거나 비면 줄 자체를 생략한다.
 *
 * @param {string | null | undefined} app
 * @returns {string | null}
 */
export function appLabel(app) {
  const name = (app ?? "").trim();
  return name ? name.toUpperCase() : null;
}

// 탐색기(mods/factory-files/browse.js)의 TITLE_SIZES와 같은 값. mod 간 import가 안 되어 복제하고 tests/agents-view.test.mjs가 동일성을 지킨다.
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
 * layout props의 calm. true일 때만 장식·모션을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

// 점멸: 글자가 읽히도록 하한을 높게, 주기는 느리게(눈 피로 방지). factory-status의 pulseFor와 같은 값.
const PULSE = { from: 0.55, to: 1, period: 2800 };

/**
 * 도장 점멸 정책. alert(blocked)이고 calm이 아닐 때만, 아니면 null(모션 없음).
 *
 * @param {Tone} tone
 * @param {boolean} calm
 */
export function pulseFor(tone, calm) {
  return !calm && tone === "alert" ? { ...PULSE } : null;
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

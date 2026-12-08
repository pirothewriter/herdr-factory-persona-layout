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

/** 초상 캐릭터 id. 폴더 mods/factory-agents/portraits/<id>/ 와 1:1. */
export const PORTRAIT_IDS = /** @type {const} */ (["m01", "m02", "m03", "m04", "m05", "f01", "f02", "f03", "f04", "f05"]);

/** @type {readonly string[]} */
const FACES = ["working", "blocked", "idle", "done"];

/**
 * 상태 → 표정 파일 이름. 네 상태는 그대로, 그 밖(null·undefined·알 수 없는 문자열·대소문자 다른 값)은 "working".
 *
 * @param {string | null | undefined} status
 * @returns {"working" | "blocked" | "idle" | "done"}
 */
export function portraitState(status) {
  return typeof status === "string" && FACES.includes(status) ? /** @type {"working" | "blocked" | "idle" | "done"} */ (status) : "working";
}

/** 표정 → 이모지 모드의 얼굴. */
const FACE_EMOJI = { working: "🤔", blocked: "😱", idle: "😴", done: "😊" };

/**
 * 상태 → 이모지 얼굴. portraitState와 같은 규칙이라 알 수 없는 값은 working 얼굴.
 *
 * @param {string | null | undefined} status
 * @returns {string}
 */
export function faceEmoji(status) {
  return FACE_EMOJI[portraitState(status)];
}

/**
 * 32비트 FNV-1a. 같은 입력 → 같은 값, 결과는 0 ≤ n < 2^32 정수(부호 없음). 문자는 UTF-16 code unit 단위.
 *
 * @param {string} address
 * @returns {number}
 */
export function hashAddress(address) {
  let hash = 2166136261;
  for (let i = 0; i < address.length; i++) {
    hash ^= address.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * 주소 → 캐릭터 id. 지금 보이는 카드끼리 겹치지 않게 고른다(저장 없음).
 * 중복 제거·사전순 정렬 뒤 hashAddress % ids.length 칸에서 시작해 이미 쓴 id면 다음 칸으로 넘어간다.
 * 모든 id가 한 번씩 쓰인 뒤에는 중복을 허용하고 해시 시작 칸을 그대로 쓴다. ids가 비면 빈 객체.
 * 결과는 프로토타입 없는 객체라 "__proto__"·"constructor" 주소도 자기 속성으로 들어간다.
 *
 * @param {readonly string[]} addresses
 * @param {readonly string[]} [ids]  기본 PORTRAIT_IDS
 * @returns {Record<string, string>}
 */
export function assignPortraits(addresses, ids = PORTRAIT_IDS) {
  /** @type {Record<string, string>} */
  const out = Object.create(null);
  if (ids.length === 0) return out;
  const used = new Set();
  for (const address of [...new Set(addresses)].sort()) {
    const start = hashAddress(address) % ids.length;
    let slot = start;
    if (used.size < ids.length) {
      while (used.has(slot)) slot = (slot + 1) % ids.length;
      used.add(slot);
    }
    out[address] = ids[slot];
  }
  return out;
}

/**
 * 이전 배정을 유지하면서 새 주소에만 무작위 캐릭터를 준다. 지금 열린 에이전트끼리 겹치지 않게
 * (아직 쓰이지 않은 id 중에서) 고르고, 모든 id가 쓰였으면 전체에서 고른다. 사라진 주소의 배정은 버린다.
 * prev에 있어도 그 값이 ids에 없으면 새 주소처럼 다시 고른다. ids가 비면 빈 객체.
 * 결과는 프로토타입 없는 객체. 입력(prev)은 바꾸지 않는다. 새 주소는 중복 제거 후 입력 순서대로 처리한다.
 *
 * @param {Readonly<Record<string, string>> | null | undefined} prev
 * @param {readonly string[]} addresses 지금 살아 있는 카드 에이전트 주소(접힌 그룹 포함)
 * @param {readonly string[]} [ids]  기본 PORTRAIT_IDS
 * @param {() => number} [rand]  0 이상 1 미만, 기본 Math.random
 * @returns {Record<string, string>}
 */
export function keepOrPickPortraits(prev, addresses, ids = PORTRAIT_IDS, rand = Math.random) {
  /** @type {Record<string, string>} */
  const out = Object.create(null);
  if (ids.length === 0) return out;
  const unique = [...new Set(addresses)];
  /** @type {Set<string>} */
  const used = new Set();
  /** @type {string[]} */
  const fresh = [];
  for (const address of unique) {
    const kept = prev && Object.hasOwn(prev, address) ? prev[address] : undefined;
    if (kept !== undefined && ids.includes(kept)) {
      out[address] = kept;
      used.add(kept);
    } else {
      fresh.push(address);
    }
  }
  for (const address of fresh) {
    const unused = ids.filter((id) => !used.has(id));
    const pool = unused.length > 0 ? unused : ids;
    const picked = Math.floor(rand() * pool.length);
    const index = Number.isNaN(picked) ? 0 : Math.min(pool.length - 1, Math.max(0, picked));
    out[address] = pool[index];
    used.add(pool[index]);
  }
  return out;
}

/**
 * 하위 에이전트 상태 목록 → "SUB <working 수>/<전체 수>", 빈 목록이면 null. "working" 과 정확히 같은 값만 센다.
 *
 * @param {readonly (string | null | undefined)[]} statuses
 * @returns {string | null}
 */
export function subSummary(statuses) {
  if (statuses.length === 0) return null;
  const working = statuses.filter((s) => s === "working").length;
  return `SUB ${working}/${statuses.length}`;
}

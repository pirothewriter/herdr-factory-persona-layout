// factory-agents 행의 순수 판정(도장 문구·톤, 앱 이름, 제목 글자, calm, 점멸)을 검사합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없고, 여기서는 그 렌더가 따르는 규칙만 고정합니다.
import { describe, expect, it } from "vitest";
import { titleLetters as filesTitleLetters } from "../mods/factory-files/browse.js";
import {
  PORTRAIT_IDS,
  appLabel,
  assignPortraits,
  faceEmoji,
  hashAddress,
  hexColor,
  isCalm,
  portraitState,
  pulseFor,
  stampFor,
  subSummary,
  titleLetters,
} from "../mods/factory-agents/view.js";

describe("stampFor", () => {
  // 상태마다 도장 문구와 톤이 정해져 있어야 카드만 보고 상태를 읽습니다. 하나라도 빠지면 UNKNOWN으로 새어 나갑니다.
  it.each([
    ["working", "WORKING", "working"],
    ["blocked", "NEEDS YOU", "alert"],
    ["idle", "IDLE", "quiet"],
    ["done", "DONE", "done"],
  ])("%s는 %s 도장", (status, label, tone) => {
    expect(stampFor(status)).toEqual({ label, tone });
  });

  // 앱이 새 상태를 추가해도 카드가 깨지지 않고 점선 UNKNOWN으로 보여야 합니다.
  it.each(["error", "", undefined, null, "constructor", "toString"])("알 수 없는 값 %s는 UNKNOWN", (status) => {
    expect(stampFor(/** @type {string} */ (status))).toEqual({ label: "UNKNOWN", tone: "unknown" });
  });

  // 산호 면+점멸은 사람을 기다리는 blocked만의 신호입니다.
  it("alert 톤은 blocked뿐", () => {
    const tones = ["working", "blocked", "idle", "done", "x"].map((s) => stampFor(s).tone);
    expect(tones.filter((t) => t === "alert")).toHaveLength(1);
  });
});

describe("appLabel", () => {
  // app이 null이면 윗줄을 아예 그리지 않아야 해서 null로 돌려줍니다.
  it.each([null, undefined, "", "   "])("%s는 생략(null)", (app) => {
    expect(appLabel(app)).toBeNull();
  });

  it("대문자로 표기한다", () => {
    expect(appLabel("claude-code")).toBe("CLAUDE-CODE");
    expect(appLabel(" codex ")).toBe("CODEX");
  });
});

describe("titleLetters", () => {
  // 탐색기(FILES)·뷰어와 같은 제목 장식이 되려면 규칙이 같아야 합니다. mod 간 import가 안 되어 복제했으므로 동일성으로 지킵니다.
  it.each(["AGENTS", "FILES", "A", "", "ABCDEFGHIJKL"])("탐색기 titleLetters와 같은 결과: %s", (title) => {
    expect(titleLetters(title)).toEqual(filesTitleLetters(title));
  });

  it("AGENTS는 가운데 한 글자만 반전", () => {
    const letters = titleLetters("AGENTS");
    expect(letters.map((l) => l.char).join("")).toBe("AGENTS");
    expect(letters.filter((l) => l.inverted).map((l) => l.char)).toEqual(["N"]);
  });
});

describe("isCalm", () => {
  // true만 calm입니다. 오타·문자열이 장식을 꺼 버리면 기본 화면이 달라집니다.
  it("calm === true만 true", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [{ calm: "true" }, { calm: 1 }, { calm: false }, {}, null, undefined]) {
      expect(isCalm(given)).toBe(false);
    }
  });
});

describe("pulseFor", () => {
  // 점멸은 눈 피로를 줄이려고 하한 0.55·주기 2.8초로 고정하고, blocked(alert)에만 겁니다.
  it("alert이고 calm이 아닐 때만 점멸", () => {
    expect(pulseFor("alert", false)).toEqual({ from: 0.55, to: 1, period: 2800 });
    expect(pulseFor("alert", true)).toBeNull();
    for (const tone of /** @type {const} */ (["working", "quiet", "done", "unknown"])) expect(pulseFor(tone, false)).toBeNull();
  });
});

describe("hexColor", () => {
  // gpui 색 메서드에는 #으로 시작하는 문자열만 넘깁니다.
  it("#색만 통과시키고 나머지는 대체색", () => {
    expect(hexColor("#abcdef", "#000000")).toBe("#abcdef");
    expect(hexColor("red", "#000000")).toBe("#000000");
    expect(hexColor(undefined, "#111111")).toBe("#111111");
  });
});

// 파티 카드(초상·표정·SUB)의 순수 판정입니다. 테스트 안의 id 목록은 리터럴로 두어 PORTRAIT_IDS가 바뀌면 함께 드러나게 합니다.
const IDS = ["m01", "m02", "m03", "m04", "m05", "f01", "f02", "f03", "f04", "f05"];

describe("PORTRAIT_IDS", () => {
  // 초상 폴더 portraits/<id>/ 와 1:1이어야 이미지가 빠지지 않습니다.
  it("남녀 각 다섯 명의 id", () => {
    expect([...PORTRAIT_IDS]).toEqual(IDS);
  });
});

describe("portraitState", () => {
  // 네 상태는 같은 이름의 표정 파일(working.png 등)로 이어져야 합니다.
  it.each(["working", "blocked", "idle", "done"])("네 상태는 그대로: %s", (status) => {
    expect(portraitState(status)).toBe(status);
  });

  // 앱이 새 상태를 보내거나 값이 비어도 초상이 사라지지 않게 기본 표정(working)을 써야 합니다.
  it.each(["error", "", null, undefined, "WORKING", "BLOCKED", "Idle", "DONE", "constructor", "toString", "__proto__"])("알 수 없는 값은 working: %s", (status) => {
    expect(portraitState(status)).toBe("working");
  });
});

describe("faceEmoji", () => {
  // 이모지 모드에서는 초상 대신 상태별 얼굴을 그립니다. 상태마다 다른 얼굴이어야 카드만 보고 상태를 읽습니다.
  it.each([
    ["working", "😤"],
    ["blocked", "😱"],
    ["idle", "😴"],
    ["done", "😊"],
  ])("%s는 %s", (status, emoji) => {
    expect(faceEmoji(status)).toBe(emoji);
  });

  // 초상과 같은 규칙(portraitState): 알 수 없는 값·대소문자 다른 값은 working 얼굴입니다.
  it.each(["error", "", null, undefined, "WORKING", "BLOCKED", "Idle", "DONE", "constructor", "toString", "__proto__"])("알 수 없는 값은 working 얼굴: %s", (status) => {
    expect(faceEmoji(status)).toBe("😤");
  });

  it("네 얼굴은 모두 다르다", () => {
    expect(new Set(["working", "blocked", "idle", "done"].map(faceEmoji)).size).toBe(4);
  });
});

describe("hashAddress", () => {
  // 배정이 재시작마다 같으려면 해시가 결정적이어야 하고, 32비트 FNV-1a 표준값과 같아야 합니다.
  it("같은 입력 같은 값 · FNV-1a 표준값", () => {
    expect(hashAddress("")).toBe(2166136261);
    expect(hashAddress("a")).toBe(0xe40c292c);
    expect(hashAddress("foobar")).toBe(0xbf9cf968);
    expect(hashAddress("t1")).toBe(hashAddress("t1"));
  });

  // 문자는 UTF-16 code unit 단위입니다. 이모지(서로게이트 쌍 D83D DE00)는 두 번 섞여야 하고, 코드 포인트(0x1F600) 한 번이나
  // UTF-8 바이트(F0 9F 98 80)로 섞으면 값이 달라집니다. 기대값은 구현과 별개로 손 계산(Python)한 값입니다.
  it("이모지는 UTF-16 code unit 두 개로 섞는다", () => {
    expect(hashAddress("\u{1F600}")).toBe(0xcb31c4b8);
    expect(hashAddress("\u{1F600}")).not.toBe(0x0650a71f);
    expect(hashAddress("\u{1F600}")).not.toBe(0x33a29608);
  });

  // 결과는 부호 없는 32비트 정수여야 % 연산으로 칸을 고를 때 음수가 나오지 않습니다.
  it("범위: 0 ≤ n < 2^32 정수", () => {
    for (const addr of ["", "a", "t1", "w6", "한글주소", "x".repeat(500), "\u{1F600}"]) {
      const n = hashAddress(addr);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(2 ** 32);
    }
  });

  // 비슷한 주소가 같은 값으로 뭉치면 초상이 몰립니다.
  it("t1과 t2가 다름 · 빈 문자열도 숫자", () => {
    expect(hashAddress("t1")).not.toBe(hashAddress("t2"));
    expect(typeof hashAddress("")).toBe("number");
  });
});

/**
 * 결정적 의사난수(mulberry32). 시드가 같으면 같은 입력을 만들어 property 실패를 재현합니다.
 *
 * @param {number} seed
 * @returns {() => number}
 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {() => number} next
 * @param {number} n
 * @returns {string[]}
 */
function randomAddresses(next, n) {
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < n; i++) {
    const len = Math.floor(next() * 6);
    let s = "";
    for (let j = 0; j < len; j++) s += "abt0123:/-"[Math.floor(next() * 10)];
    out.push(s);
  }
  return out;
}

/**
 * @template T
 * @param {() => number} next
 * @param {readonly T[]} list
 * @returns {T[]}
 */
function shuffled(next, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe("assignPortraits", () => {
  // w6·w13·w20·w31은 모두 hashAddress % 10 = 0 으로 충돌합니다. 사전순으로 0번 칸부터 다음 칸으로 밀려야 합니다.
  it("10개 이하면 중복 없음: 해시 충돌은 다음 칸으로", () => {
    for (const a of ["w6", "w13", "w20", "w31"]) expect(hashAddress(a) % 10).toBe(0);
    const got = assignPortraits(["w6", "w13", "w20", "w31"], IDS);
    expect(got).toEqual({ w13: "m01", w20: "m02", w31: "m03", w6: "m04" });
  });

  // 끝 칸(9)에서 충돌하면 0번 칸으로 돌아가야 합니다.
  it("끝 칸 충돌은 0번 칸으로 돈다", () => {
    const ids = ["a", "b", "c"];
    /** @type {string[]} */
    const atLast = [];
    for (let i = 0; atLast.length < 2; i++) if (hashAddress(`z${i}`) % 3 === 2) atLast.push(`z${i}`);
    const sorted = [...atLast].sort();
    const got = assignPortraits(atLast, ids);
    expect(got[sorted[0]]).toBe("c");
    expect(got[sorted[1]]).toBe("a");
  });

  // 정렬은 기본 문자열 비교(UTF-16 code unit)입니다. "C"(0x43) < "a"(0x61) 이지만 localeCompare는 "a"를 앞에 둡니다.
  // 둘 다 hashAddress % 2 = 0(0xc60bf9f2, 0xe40c292c)이라 먼저 오는 쪽이 0번 칸을 차지합니다.
  it("정렬은 localeCompare가 아닌 기본 비교: 대문자가 소문자보다 먼저", () => {
    expect(hashAddress("C")).toBe(0xc60bf9f2);
    expect(hashAddress("a")).toBe(0xe40c292c);
    expect(assignPortraits(["a", "C"], ["p", "q"])).toEqual({ C: "p", a: "q" });
  });

  // 카드 목록의 정렬이 바뀌어도 같은 사람이 같은 얼굴이어야 합니다.
  it("순서를 바꿔도 같음 · 중복 주소는 키 하나", () => {
    const base = assignPortraits(["t1", "t2", "t3", "w6", "w13"]);
    expect(assignPortraits(["w13", "t3", "w6", "t2", "t1"])).toEqual(base);
    const dup = assignPortraits(["t1", "t1", "t2", "t3", "t2", "w6", "w13", "w13"]);
    expect(dup).toEqual(base);
    expect(Object.keys(dup)).toHaveLength(5);
  });

  // 카드가 열 장을 넘으면 얼굴이 겹칠 수밖에 없지만, 모두 한 번 이상 쓰이고 오류가 나지 않아야 합니다. 넘친 주소는 해시 시작 칸을 씁니다.
  it("11개 이상: 모든 id가 쓰이고 넘친 주소는 해시 시작 칸", () => {
    const addrs = Array.from({ length: 15 }, (_, i) => `agent-${i}`);
    const got = assignPortraits(addrs, IDS);
    expect(Object.keys(got)).toHaveLength(15);
    expect(new Set(Object.values(got))).toEqual(new Set(IDS));
    const sorted = [...addrs].sort();
    for (const a of sorted.slice(10)) expect(got[a]).toBe(IDS[hashAddress(a) % IDS.length]);
    expect(new Set(sorted.slice(0, 10).map((a) => got[a])).size).toBe(10);
  });

  // 카드가 없거나 초상 목록이 비면 배정할 것이 없습니다.
  it("빈 입력", () => {
    expect(Object.keys(assignPortraits([]))).toEqual([]);
    expect(Object.keys(assignPortraits(["t1", "t2"], []))).toEqual([]);
  });

  // 주소가 객체 내장 이름과 같아도 결과 객체가 깨지지 않아야 합니다.
  it("특수 키 주소", () => {
    const addrs = ["constructor", "__proto__", "toString", "hasOwnProperty"];
    const got = assignPortraits(addrs, IDS);
    for (const a of addrs) {
      expect(Object.hasOwn(got, a)).toBe(true);
      expect(IDS).toContain(got[a]);
    }
    expect(new Set(addrs.map((a) => got[a])).size).toBe(4);
  });

  // property: 결정적으로 만든 입력 수백 개에서 불변식이 지켜져야 합니다.
  it("property: 겹치지 않음 · 순서·중복 무관 · 결과는 ids 안", () => {
    const next = rng(20261208);
    for (let round = 0; round < 400; round++) {
      const idCount = 1 + Math.floor(next() * 10);
      const ids = IDS.slice(0, idCount);
      const addrs = randomAddresses(next, Math.floor(next() * 14));
      const unique = new Set(addrs);
      const got = assignPortraits(addrs, ids);
      expect(Object.keys(got).sort()).toEqual([...unique].sort());
      for (const a of unique) expect(ids).toContain(got[a]);
      const distinct = new Set(Object.values(got)).size;
      if (unique.size <= idCount) expect(distinct).toBe(unique.size);
      else expect(distinct).toBe(idCount);
      const noisy = shuffled(next, [...addrs, ...addrs.filter(() => next() < 0.3)]);
      expect(assignPortraits(noisy, ids)).toEqual(got);
    }
  });
});

describe("subSummary", () => {
  // 하위 에이전트가 없으면 SUB 줄을 아예 그리지 않습니다.
  it("빈 목록은 null", () => {
    expect(subSummary([])).toBeNull();
  });

  // working만 일하는 중으로 셉니다. 대소문자가 다르거나 알 수 없는 값은 세지 않아야 합니다.
  it.each([
    [["working", "blocked", "working"], "SUB 2/3"],
    [["idle"], "SUB 0/1"],
    [["WORKING", "error", null, undefined, ""], "SUB 0/5"],
    [["working"], "SUB 1/1"],
  ])("%j → %s", (statuses, text) => {
    expect(subSummary(statuses)).toBe(text);
  });
});

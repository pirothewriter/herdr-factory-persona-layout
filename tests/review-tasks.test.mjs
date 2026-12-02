// factory-review mod의 tasks.js(03-tasks.md·런 로그 파싱, slug 검사)를 앱 없이 검증한다. 입력은 모두 합성 fixture다.
import { describe, expect, it } from "vitest";
import { isSafeSlug, parseRuns, parseTasksMd, pickSlug } from "../mods/factory-review/tasks.js";

/** 시드 고정 의사 난수(mulberry32). 새 의존성 없이 property를 재현 가능하게 만든다. */
/** @param {number} seed */
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ALPHABET = ["#", " ", "\n", "\r\n", "\\", "/", ".", "..", ":", "*", "\0", "\x1f", "Task", "### Task 1.1: x", "**Status:** ✅", "**Verify Failures:** 3", "{", "}", '"', "ts", "event", "slug", "escalation", "한", "a", "9", "⛔", "🔄"];
/** @param {() => number} r @param {number} len */
const randomString = (r, len) => {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(r() * ALPHABET.length)];
  return s;
};

describe("parseTasksMd 합성", () => {
  const md = [
    "# 제목",
    "### Task 1.1: 첫째 task ⏳ NEW",
    "**Status:** ⏳ pending",
    "",
    "### Task 1.2: 둘째 [사람]",
    "**Status:** 🔄 in_progress",
    "**Started:** 2026-12-02",
    "**Verify Failures:** 2",
    "",
    "### Task 2.1: 셋째 [🚧]",
    "**Status:** ✅ completed (설명 무시)",
    "**Verify Failures:** abc",
    "",
    "### Task 2.2: 넷째",
    "**Status:** ⛔ blocked (flaky)",
    "",
  ].join("\n");

  it("표식 4종을 상태로 매핑하고 제목의 표식은 유지한다", () => {
    expect(parseTasksMd(md)).toEqual([
      { id: "1.1", title: "첫째 task ⏳ NEW", status: "pending", failures: 0 },
      { id: "1.2", title: "둘째 [사람]", status: "in_progress", failures: 2 },
      { id: "2.1", title: "셋째 [🚧]", status: "completed", failures: 0 },
      { id: "2.2", title: "넷째", status: "blocked", failures: 0 },
    ]);
  });

  it("각 표식이 서로 다른 상태로 매핑된다", () => {
    /** @param {string} mark */
    const one = (mark) => parseTasksMd(`### Task 1.1: t\n**Status:** ${mark}\n`)[0].status;
    expect(one("⏳")).toBe("pending");
    expect(one("🔄")).toBe("in_progress");
    expect(one("✅")).toBe("completed");
    expect(one("⛔")).toBe("blocked");
  });

  it("Verify Failures가 없으면 0, 숫자가 아니면 0", () => {
    const r = parseTasksMd("### Task 1.1: a\n**Status:** ✅\n### Task 1.2: b\n**Status:** ✅\n**Verify Failures:** x\n### Task 1.3: c\n**Status:** ✅\n**Verify Failures:** 4\n");
    expect(r.map((t) => t.failures)).toEqual([0, 0, 4]);
  });

  it("본문 속 Status 언급은 무시하고 줄 첫머리 첫 Status만 인정한다", () => {
    const text = ["### Task 1.1: a", "설명에서 `**Status:** ✅` 를 언급한다. 여기 **Status:** ⛔ 도 언급.", "- **Status:** ⛔ 들여쓴 목록", "**Status:** 🔄 진짜", "**Status:** ✅ 두 번째는 무시", ""].join("\n");
    expect(parseTasksMd(text)).toEqual([{ id: "1.1", title: "a", status: "in_progress", failures: 0 }]);
  });

  it("Status 줄이 없으면 알 수 없는 표식은 pending으로 둔다", () => {
    expect(parseTasksMd("### Task 1.1: a\n")[0].status).toBe("pending");
    expect(parseTasksMd("### Task 1.1: a\n**Status:** ?? 몰라\n")[0].status).toBe("pending");
  });

  it("task id가 N.M 형식이 아니면 건너뛴다", () => {
    const r = parseTasksMd("### Task A.1: x\n**Status:** ✅\n### Task 1: y\n### Task 1.2.3: z\n### Task 3.4: ok\n**Status:** ✅\n");
    expect(r.map((t) => t.id)).toEqual(["3.4"]);
  });

  it("task 블록을 넘어 다음 task의 Status를 가져오지 않는다", () => {
    const r = parseTasksMd("### Task 1.1: a\n### Task 1.2: b\n**Status:** ✅\n**Verify Failures:** 5\n");
    expect(r).toEqual([
      { id: "1.1", title: "a", status: "pending", failures: 0 },
      { id: "1.2", title: "b", status: "completed", failures: 5 },
    ]);
  });

  it("같은 task id가 두 번 나오면 첫 번째만(순서 유지), 두 번째 블록의 Status는 읽지 않는다", () => {
    const r = parseTasksMd("### Task 1.1: 첫\n**Status:** ✅\n### Task 1.2: b\n**Status:** 🔄\n### Task 1.1: 둘째\n**Status:** ⛔\n**Verify Failures:** 9\n### Task 1.3: c\n");
    expect(r).toEqual([
      { id: "1.1", title: "첫", status: "completed", failures: 0 },
      { id: "1.2", title: "b", status: "in_progress", failures: 0 },
      { id: "1.3", title: "c", status: "pending", failures: 0 },
    ]);
  });

  it("CRLF 줄바꿈을 처리하고 빈 입력·잘못된 타입은 빈 배열", () => {
    expect(parseTasksMd("### Task 1.1: a\r\n**Status:** ✅ completed\r\n")).toEqual([{ id: "1.1", title: "a", status: "completed", failures: 0 }]);
    expect(parseTasksMd("")).toEqual([]);
    for (const bad of [null, undefined, 1, {}, []]) expect(parseTasksMd(/** @type {any} */ (bad))).toEqual([]);
  });
});

describe("parseRuns 합성", () => {
  /** @param {unknown} o */
  const line = (o) => JSON.stringify(o);
  const text = [
    line({ ts: "2026-12-02T10:00:00+09:00", event: "loop_start", slug: "a" }),
    "{깨진 줄",
    line({ ts: "2026-12-02T11:00:00+09:00", event: "dispatch", slug: "b" }),
    line({ ts: "2026-12-02T12:00:00+09:00", event: "judge" }),
    line({ ts: "2026-12-02T09:00:00+09:00", event: "escalation", slug: "a", to: "L3" }),
    line({ event: "x", slug: "z" }),
    line({ ts: 5, event: "x", slug: "z" }),
    line({ ts: "2026-12-02T13:00:00+09:00", event: 7, slug: "z" }),
    line({ ts: "2026-12-02T10:30:00+09:00", event: "escalation", slug: "a", to: "human" }),
    line({ ts: "2026-12-02T10:40:00+09:00", event: "escalation", slug: "b", to: "lead" }),
    line({ ts: "2026-12-02T10:45:00+09:00", event: "escalation", to: "L3" }),
    "null",
    "[]",
    "",
  ].join("\n");

  it("slug별 줄 순서상 마지막 이벤트 시각을 최신순으로 낸다", () => {
    const { slugs } = parseRuns(text);
    // a의 마지막 줄은 10:30(앞선 09:00 줄이 더 이르지만 줄 순서 기준), b는 10:40
    expect(slugs).toEqual([
      { slug: "b", lastTs: "2026-12-02T10:40:00+09:00" },
      { slug: "a", lastTs: "2026-12-02T10:30:00+09:00" },
    ]);
  });

  it("줄 순서 기준 마지막이 시각상 최대가 아니어도 마지막 줄을 쓴다", () => {
    const t = [line({ ts: "2026-12-02T12:00:00+09:00", event: "e", slug: "a" }), line({ ts: "2026-12-02T08:00:00+09:00", event: "e", slug: "a" })].join("\n");
    expect(parseRuns(t).slugs).toEqual([{ slug: "a", lastTs: "2026-12-02T08:00:00+09:00" }]);
  });

  it("escalation은 to와 무관하게 slug별로 센다(slug 없는 이벤트 제외)", () => {
    expect(parseRuns(text).escalations).toEqual({ a: 2, b: 1 });
  });

  it("빈 입력·잘못된 타입은 빈 결과", () => {
    expect(parseRuns("")).toEqual({ slugs: [], escalations: {} });
    expect(parseRuns(/** @type {any} */ (null))).toEqual({ slugs: [], escalations: {} });
  });

  it("escalations에 __proto__ 같은 slug가 있어도 안전하다", () => {
    const t = line({ ts: "t", event: "escalation", slug: "__proto__" });
    const r = parseRuns(t);
    expect(r.escalations.__proto__).toBe(1);
    expect(Object.getPrototypeOf(r.escalations)).toBe(Object.prototype);
  });
});

describe("isSafeSlug 합성", () => {
  it("정상 한글 slug를 허용한다", () => {
    expect(isSafeSlug("20261202-PR-리뷰-시각화-mod")).toBe(true);
    expect(isSafeSlug("a.b")).toBe(true);
    expect(isSafeSlug("a".repeat(120))).toBe(true);
  });

  it("경로 구분자·..·공백·제어 문자·예약 문자를 거부한다", () => {
    for (const bad of ["a/b", "a\\b", "..", "a..b", "../x", "x/..", ".", "a b", " ", "a\tb", "a\nb", "a\0b", "a\x1fb", "a:b", "a*b", "a?b", 'a"b', "a<b", "a>b", "a|b", "a\x7fb"]) {
      expect(isSafeSlug(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("Windows 예약 이름은 대소문자·확장자와 무관하게 거부하고, 비슷한 이름은 허용한다", () => {
    for (const bad of ["CON", "con", "Prn", "AUX", "nul", "COM1", "com9", "LPT1", "lpt9", "con.txt", "NUL.tar.gz", "Com3.x"]) {
      expect(isSafeSlug(bad), bad).toBe(false);
    }
    for (const ok of ["CONSOLE", "com0", "COM10", "LPT0", "xcon", "con-1", "a.con"]) expect(isSafeSlug(ok), ok).toBe(true);
  });

  it("끝이 .인 이름과 짝 없는 서로게이트를 거부한다", () => {
    for (const bad of ["abc.", "a.b.", "a\ud800b", "\udc00", "ab\ud83d"]) expect(isSafeSlug(bad), JSON.stringify(bad)).toBe(false);
    expect(isSafeSlug("a😀b")).toBe(true);
  });

  it("빈 문자열·너무 긴 값·문자열이 아닌 값을 거부한다", () => {
    expect(isSafeSlug("")).toBe(false);
    expect(isSafeSlug("a".repeat(121))).toBe(false);
    for (const bad of [null, undefined, 1, {}, [], true]) expect(isSafeSlug(bad)).toBe(false);
  });
});

describe("pickSlug 합성", () => {
  const slugs = [
    { slug: "new", lastTs: "2" },
    { slug: "old", lastTs: "1" },
  ];
  it("props.slug가 안전하면 그것을 쓴다", () => {
    expect(pickSlug(slugs, { slug: "fixed" })).toBe("fixed");
  });
  it("props.slug가 안전하지 않거나 없으면 최신 slug", () => {
    expect(pickSlug(slugs, { slug: "../x" })).toBe("new");
    expect(pickSlug(slugs, { slug: 3 })).toBe("new");
    expect(pickSlug(slugs, {})).toBe("new");
    expect(pickSlug(slugs, undefined)).toBe("new");
  });
  it("후보가 없으면 null", () => {
    expect(pickSlug([], {})).toBeNull();
    expect(pickSlug(/** @type {any} */ (null), null)).toBeNull();
  });
});

describe("property 합성(시드 고정)", () => {
  it("임의 문자열에 parseTasksMd·parseRuns가 예외 없이 반환한다", () => {
    const r = rng(20261202);
    for (let i = 0; i < 500; i++) {
      const s = randomString(r, Math.floor(r() * 40));
      expect(Array.isArray(parseTasksMd(s))).toBe(true);
      const runs = parseRuns(s);
      expect(Array.isArray(runs.slugs)).toBe(true);
    }
  });

  it("isSafeSlug가 true인 값은 /, \\, ..을 포함하지 않는다", () => {
    const r = rng(7);
    let accepted = 0;
    for (let i = 0; i < 2000; i++) {
      const s = randomString(r, 1 + Math.floor(r() * 4));
      if (isSafeSlug(s)) {
        accepted++;
        expect(s.includes("/") || s.includes("\\") || s.includes("..")).toBe(false);
      }
    }
    expect(accepted).toBeGreaterThan(0);
  });

  // 최소 실패 사례를 예시로 고정한다: '..'이 다른 글자 사이에 끼어도 거부.
  it("회귀 예시: '.'만 이어진 값은 거부, 단일 '.'이 낀 값은 허용", () => {
    expect(isSafeSlug("...")).toBe(false);
    expect(isSafeSlug("a.b.c")).toBe(true);
  });
});

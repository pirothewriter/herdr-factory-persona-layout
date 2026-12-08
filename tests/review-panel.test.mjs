// factory-review mod의 panel.js(shared slug 복원, "작업" 절 행·요약)를 앱 없이 검증한다. 입력은 모두 합성 값이다.
import { describe, expect, it } from "vitest";
import { REVIEW_KEY, restoreSlug, taskRows, taskSummary } from "../mods/factory-review/panel.js";

/** 타입이 틀린 입력을 일부러 넣기 위한 캐스트(런타임 방어 검사용) */
/** @param {unknown} v */
const asRows = (v) => /** @type {Parameters<typeof taskRows>[0]} */ (v);
/** @param {unknown} v */
const asSummary = (v) => /** @type {Parameters<typeof taskSummary>[0]} */ (v);

describe("REVIEW_KEY", () => {
  it("shared 키 이름이 고정돼 있다", () => {
    expect(REVIEW_KEY).toBe("factory-review.selected");
  });
});

describe("restoreSlug", () => {
  it("안전한 slug가 든 record면 그 slug를 돌려준다", () => {
    expect(restoreSlug({ slug: "20261208-정상-slug" })).toBe("20261208-정상-slug");
    expect(restoreSlug({ slug: "a", extra: 1 })).toBe("a");
  });

  it("경로 문자·상위 경로·공백·빈 문자열 slug는 null", () => {
    for (const slug of ["a/b", "../x", "a b", "", "a\\b", "..", ".", "CON", "x."]) {
      expect(restoreSlug({ slug })).toBeNull();
    }
  });

  it("record가 아니거나 slug가 문자열이 아니면 null이고 예외가 없다", () => {
    for (const v of [{ slug: 3 }, { slug: null }, {}, null, undefined, "slug", 7, true, [], ["a"], () => "a"]) {
      expect(() => restoreSlug(v)).not.toThrow();
      expect(restoreSlug(v)).toBeNull();
    }
  });

  it("getter가 던지는 객체에도 예외 없이 null", () => {
    const v = Object.defineProperty({}, "slug", {
      get() {
        throw new Error("boom");
      },
    });
    expect(() => restoreSlug(v)).not.toThrow();
    expect(restoreSlug(v)).toBeNull();
  });
});

describe("taskRows", () => {
  it("상태마다 label을 붙이고 순서·id·title·failures를 보존한다", () => {
    /** @type {{ id: string, title: string, status: "pending"|"in_progress"|"completed"|"blocked", failures: number }[]} */
    const tasks = [
      { id: "2.1", title: "둘", status: "blocked", failures: 3 },
      { id: "1.1", title: "하나", status: "pending", failures: 0 },
      { id: "1.2", title: "셋", status: "in_progress", failures: 1 },
      { id: "1.3", title: "넷", status: "completed", failures: 0 },
    ];
    expect(taskRows(tasks)).toEqual([
      { id: "2.1", title: "둘", status: "blocked", label: "막힘", failures: 3 },
      { id: "1.1", title: "하나", status: "pending", label: "대기", failures: 0 },
      { id: "1.2", title: "셋", status: "in_progress", label: "진행", failures: 1 },
      { id: "1.3", title: "넷", status: "completed", label: "완료", failures: 0 },
    ]);
  });

  it("빈 배열은 빈 배열, 입력을 바꾸지 않는다", () => {
    expect(taskRows([])).toEqual([]);
    const tasks = [{ id: "1.1", title: "t", status: /** @type {const} */ ("pending"), failures: 0 }];
    const copy = JSON.parse(JSON.stringify(tasks));
    taskRows(tasks);
    expect(tasks).toEqual(copy);
  });

  it("배열이 아닌 입력에도 예외 없이 빈 배열", () => {
    for (const v of [null, undefined, "x", 3, {}]) {
      expect(() => taskRows(asRows(v))).not.toThrow();
      expect(taskRows(asRows(v))).toEqual([]);
    }
  });
});

describe("taskSummary", () => {
  /** @param {string[]} statuses */
  const of = (statuses) => statuses.map((status) => ({ status }));

  it("빈 배열은 task 없음", () => {
    expect(taskSummary([])).toBe("task 없음");
  });

  it("막힘이 0이면 완료 n/m만", () => {
    expect(taskSummary(of(["completed", "completed", "pending", "in_progress", "pending"]))).toBe("완료 2/5");
    expect(taskSummary(of(["completed", "completed", "completed"]))).toBe("완료 3/3");
    expect(taskSummary(of(["pending"]))).toBe("완료 0/1");
  });

  it("막힘이 있으면 · 막힘 k를 덧붙인다", () => {
    expect(taskSummary(of(["completed", "completed", "blocked", "pending", "in_progress"]))).toBe("완료 2/5 · 막힘 1");
    expect(taskSummary(of(["blocked", "blocked"]))).toBe("완료 0/2 · 막힘 2");
  });

  it("배열이 아닌 입력에도 예외 없이 task 없음", () => {
    for (const v of [null, undefined, "x", 3, {}]) {
      expect(() => taskSummary(asSummary(v))).not.toThrow();
      expect(taskSummary(asSummary(v))).toBe("task 없음");
    }
  });
});

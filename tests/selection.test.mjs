// 탐색기→뷰어 선택 전달(shared 값 병합)의 순수 로직 검사
import { describe, expect, it } from "vitest";
import { SELECTED_KEY, mergeSelected } from "../mods/factory-files/selection.js";
import { SELECTED_KEY as VIEWER_SELECTED_KEY, pickSelected } from "../mods/factory-viewer/doc.js";

const SEED = Number(process.env.FACTORY_SEED ?? 20261202);

/** @param {number} seed */
function rng(seed) {
  let a = seed >>> 0;
  /** @param {number} n 0 이상 n 미만의 정수 */
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/** @template T @param {T} value @returns {T} */
function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// 두 mod는 서로 import할 수 없어 키를 따로 선언한다. 어긋나면 뷰어가 선택을 영영 못 받는다.
describe("공유 키 상수 일치", () => {
  it("두 mod 모두 factory-files.selected", () => {
    expect(SELECTED_KEY).toBe("factory-files.selected");
    expect(VIEWER_SELECTED_KEY).toBe(SELECTED_KEY);
  });
});

describe("mergeSelected", () => {
  // setShared는 값 전체를 바꾸므로 다른 space의 선택이 사라지면 안 된다.
  it("보존: 살아 있는 다른 space의 항목은 그대로", () => {
    const current = { a: { path: "c:/a.md", at: 1 }, b: { path: "c:/b.md", at: 2 } };
    expect(mergeSelected(current, "c", "c:/c.md", 3, ["a", "b", "c"])).toEqual({
      a: { path: "c:/a.md", at: 1 },
      b: { path: "c:/b.md", at: 2 },
      c: { path: "c:/c.md", at: 3 },
    });
  });

  // 같은 space에서 다시 고르면 이전 선택은 남지 않는다.
  it("교체: 같은 space는 새 경로와 시각으로", () => {
    const current = { a: { path: "c:/old.md", at: 1 } };
    expect(mergeSelected(current, "a", "c:/new.md", 9, ["a"])).toEqual({ a: { path: "c:/new.md", at: 9 } });
  });

  // shared는 영속값이라 닫힌 space의 항목을 버리지 않으면 계속 쌓인다.
  it("정리: 살아 있지 않은 space id의 항목 제거", () => {
    const current = { dead: { path: "c:/d.md", at: 1 }, a: { path: "c:/a.md", at: 2 } };
    const result = mergeSelected(current, "b", "c:/b.md", 3, ["a", "b"]);
    expect(Object.keys(result).sort()).toEqual(["a", "b"]);
  });

  // 목록이 비어 있어도 지금 고른 space의 선택은 기록해야 한다(키 ⊂ live ∪ {space}).
  it("정리: live 목록에 없어도 현재 space는 기록", () => {
    const current = { dead: { path: "c:/d.md", at: 1 } };
    expect(mergeSelected(current, "a", "c:/a.md", 2, [])).toEqual({ a: { path: "c:/a.md", at: 2 } });
  });

  // shared()가 돌려준 값을 직접 고치면 앱이 변경을 놓치거나 예외가 난다.
  it("불변: 입력 객체를 변경하지 않고 새 객체를 반환", () => {
    const current = { dead: { path: "c:/d.md", at: 1 }, a: { path: "c:/a.md", at: 2 } };
    const snapshot = structuredClone(current);
    const result = mergeSelected(current, "a", "c:/new.md", 3, ["a"]);
    expect(current).toEqual(snapshot);
    expect(result).not.toBe(current);
    const frozen = deepFreeze(structuredClone(snapshot));
    expect(mergeSelected(frozen, "a", "c:/new.md", 3, ["a"])).toEqual({ a: { path: "c:/new.md", at: 3 } });
  });

  // 첫 선택이나 손상된 영속값에서도 예외 없이 시작해야 한다.
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["배열", [{ path: "c:/x.md", at: 1 }]],
    ["문자열", "abc"],
    ["숫자", 7],
    ["불리언", true],
  ])("객체가 아닌 current(%s)는 빈 객체로 취급", (_name, current) => {
    expect(mergeSelected(current, "a", "c:/a.md", 1, ["0", "a"])).toEqual({ a: { path: "c:/a.md", at: 1 } });
  });

  // 형식이 깨진 항목을 옮겨 담으면 반환 타입(path 문자열)이 거짓이 된다.
  it("path가 문자열이 아닌 다른 space 항목은 버림", () => {
    const current = { a: null, b: "x", c: { path: 1, at: 1 }, d: { path: "c:/d.md", at: 4 } };
    expect(mergeSelected(current, "e", "c:/e.md", 5, ["a", "b", "c", "d", "e"])).toEqual({
      d: { path: "c:/d.md", at: 4 },
      e: { path: "c:/e.md", at: 5 },
    });
  });

  // 영속값의 at이 깨져 있어도 선택은 살리되 반환 타입(number)을 지켜야 한다.
  it("다른 space 항목의 at이 숫자가 아니면 0으로 정규화", () => {
    const current = { c: { path: "c:/c.md" }, d: { path: "c:/d.md", at: "5" } };
    expect(mergeSelected(current, "e", "c:/e.md", 7, ["c", "d", "e"])).toEqual({
      c: { path: "c:/c.md", at: 0 },
      d: { path: "c:/d.md", at: 0 },
      e: { path: "c:/e.md", at: 7 },
    });
  });

  // 쓰는 쪽(탐색기)의 결과를 읽는 쪽(뷰어)이 그대로 꺼낼 수 있어야 한다.
  it("pickSelected로 왕복", () => {
    const value = mergeSelected(undefined, "a", "c:/한글 문서.md", 12, ["a"]);
    expect(pickSelected(value, "a")).toEqual({ path: "c:/한글 문서.md", at: 12 });
  });

  // 임의의 current·live 조합에서도 불변·정리·보존·멱등이 유지되는지 확인한다.
  it(`property: 불변, 키 범위, 보존, 멱등 (seed ${SEED})`, () => {
    const next = rng(SEED);
    const ids = ["a", "b", "c", "d", "e"];
    for (let i = 0; i < 500; i++) {
      /** @type {Record<string, {path: string, at: number}>} */
      const current = {};
      for (const id of ids) if (next(2)) current[id] = { path: `c:/${id}${next(100)}.md`, at: next(1000) };
      const live = ids.filter(() => next(2));
      const space = ids[next(ids.length)];
      const path = `c:/p${next(100)}.md`;
      const at = next(1000);
      const snapshot = structuredClone(current);

      const result = mergeSelected(deepFreeze(current), space, path, at, live);

      expect(current).toEqual(snapshot);
      const expectedKeys = new Set([...Object.keys(snapshot).filter((id) => live.includes(id)), space]);
      expect(Object.keys(result).sort()).toEqual([...expectedKeys].sort());
      expect(result[space]).toEqual({ path, at });
      for (const id of expectedKeys) if (id !== space) expect(result[id]).toEqual(snapshot[id]);
      expect(mergeSelected(result, space, path, at, live)).toEqual(result);
    }
  });
});

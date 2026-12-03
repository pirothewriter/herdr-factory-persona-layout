// factory-review mod의 changes-view.js(패널 표시 값)를 앱 없이 검증한다. 입력은 모두 합성 모델이다.
import { describe, expect, it } from "vitest";
import * as view from "../mods/factory-review/changes-view.js";
import { errorsNote, flowSteps, headline, readingRows, statusLine } from "../mods/factory-review/changes-view.js";

/** @typedef {import("../mods/factory-review/changes.js").ChangeModel} ChangeModel */

/** 합성 파일 한 건. @param {string} path @param {"A"|"M"|"D"|"R"} status @param {number} add @param {number} del @param {string} [kind] @param {boolean} [binary] */
const file = (path, status, add, del, kind = "feature", binary = false) => ({ path, status, add, del, kind, ...(binary ? { binary } : {}) });

/** 그룹과 모델을 한 번에 만든다. @param {{ id: string, label: string, files: ReturnType<typeof file>[] }[]} specs @param {Partial<ChangeModel>} [extra] @returns {ChangeModel} */
const model = (specs, extra = {}) => {
  const files = specs.flatMap((s) => s.files);
  return /** @type {ChangeModel} */ ({
    base: "main", head: "x", summary: "요약 문장",
    totals: { files: files.length, add: 0, del: 0, featureDirs: 0, modified: 0, tests: 0 },
    files,
    groups: specs.map((s) => ({
      id: s.id, label: s.label, files: s.files.map((x) => x.path),
      add: s.files.reduce((a, x) => a + x.add, 0), del: s.files.reduce((a, x) => a + x.del, 0),
    })),
    modules: { nodes: [], edges: [], externals: [] },
    reading: [], flow: null, states: null, unverified: [], errors: [],
    ...extra,
  });
};

describe("headline·내보내기", () => {
  // 존재 이유: 탭 없는 한 화면으로 바뀌어 TABS·changeRows 는 더 이상 내보내지 않는다.
  it("TABS·changeRows 는 없다", () => {
    expect("TABS" in view).toBe(false);
    expect("changeRows" in view).toBe(false);
  });
  // 존재 이유: headline이 summary를 그대로 쓰는지.
  it("summary 그대로", () => {
    expect(headline(model([]))).toBe("요약 문장");
  });
});

describe("flowSteps", () => {
  const EMPTY = "작성되지 않았습니다. PR을 만들 때 작성자가 04-flow.json에 남깁니다.";
  // 존재 이유: null과 빈 배열 모두 같은 안내.
  it("null·빈 배열은 안내", () => {
    expect(flowSteps(model([], { flow: null }))).toEqual({ empty: EMPTY });
    expect(flowSteps(model([], { flow: [] }))).toEqual({ empty: EMPTY });
  });
  // 존재 이유: 번호는 1부터, files는 " · "로 이음(없으면 빈 문자열), loop 보존.
  it("번호·files·loop", () => {
    const r = flowSteps(model([], { flow: [{ text: "읽는다", files: ["a.js", "b.js"] }, { text: "반복", loop: true }, { text: "끝", files: ["c.js"], loop: false }] }));
    expect(r).toEqual([
      { n: 1, text: "읽는다", files: "a.js · b.js", loop: false, loopNote: "", next: true, loopEnd: false },
      { n: 2, text: "반복", files: "", loop: true, loopNote: "자동 반복", next: true, loopEnd: true },
      { n: 3, text: "끝", files: "c.js", loop: false, loopNote: "", next: false, loopEnd: false },
    ]);
  });
  // 존재 이유: loopEnd 는 loop 구간의 마지막 loop 단계만 true(전부 true·첫 loop 변형 구별).
  it("loopEnd 판정", () => {
    /** @param {{ loop?: boolean }[]} f */
    const ends = (f) => {
      const r = flowSteps(model([], { flow: f.map((x, i) => ({ text: `s${i}`, ...x })) }));
      if (!Array.isArray(r)) throw new Error("배열이어야 함");
      return r.map((x) => x.loopEnd);
    };
    expect(ends([{}, { loop: true }, { loop: true }, {}])).toEqual([false, false, true, false]);
    expect(ends([{}, { loop: true }, { loop: true }])).toEqual([false, false, true]);
    expect(ends([{}, {}, {}])).toEqual([false, false, false]);
    expect(ends([{ loop: true }])).toEqual([true]);
  });
  // 존재 이유: 화살표는 마지막 단계 뒤에는 없다(전부 true·전부 false 변형 구별). 단계 1개면 false.
  it("next는 마지막 단계만 false", () => {
    const r = flowSteps(model([], { flow: [{ text: "가" }, { text: "나" }, { text: "다" }, { text: "라" }] }));
    if (!Array.isArray(r)) throw new Error("배열이어야 함");
    expect(r.map((x) => x.next)).toEqual([true, true, true, false]);
    const one = flowSteps(model([], { flow: [{ text: "혼자" }] }));
    if (!Array.isArray(one)) throw new Error("배열이어야 함");
    expect(one.map((x) => x.next)).toEqual([false]);
  });
  // 존재 이유: 색만으로 구분하지 않도록 loop 단계에만 글자 표지가 붙고, loop 미지정·false는 빈 문자열.
  it("loopNote는 loop가 true인 단계만 '자동 반복'", () => {
    const r = flowSteps(model([], { flow: [{ text: "가", files: ["x.js"] }, { text: "나", loop: true, files: ["y.js"] }, { text: "다", loop: false }] }));
    if (!Array.isArray(r)) throw new Error("배열이어야 함");
    expect(r.map((x) => x.loopNote)).toEqual(["", "자동 반복", ""]);
    expect(r.map((x) => [x.n, x.text, x.files])).toEqual([[1, "가", "x.js"], [2, "나", "y.js"], [3, "다", ""]]);
  });
});

describe("untested 문구·readingRows", () => {
  // 존재 이유: 문구는 정확히 "이 PR의 테스트 없음"(단정형 "테스트 없음" 변형 구별), 테스트 있음, 비테스트는 빈 문자열.
  it("testNote 3종", () => {
    const rows = readingRows(model([], { reading: [
      { path: "a.js", test: "a.test.mjs", untested: false },
      { path: "b.js", test: null, untested: true },
      { path: "README.md", test: null, untested: false },
    ] }));
    expect(rows.map((r) => r.testNote)).toEqual(["테스트 있음", "이 PR의 테스트 없음", ""]);
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(rows[0].test).toBe("a.test.mjs");
  });
  // 존재 이유: role 없으면 빈 문자열, cycle이면 "(서로 가져다 씀)" 덧붙임.
  it("role·cycle", () => {
    const rows = readingRows(model([], { reading: [
      { path: "a.js", test: null, untested: false },
      { path: "b.js", role: "화면 조립", test: null, untested: false },
      { path: "c.js", role: "데이터 정리", test: null, untested: false, cycle: true },
    ] }));
    expect(rows[0].role).toBe("");
    expect(rows[1].role).toBe("화면 조립");
    expect(rows[2].role).toBe("데이터 정리 (서로 가져다 씀)");
  });
});

describe("statusLine", () => {
  // 존재 이유: 상태별 평문 문구와 noRepo 안내 줄.
  it("상태별", () => {
    expect(statusLine("loading", "")).toBe("변경을 읽는 중입니다");
    expect(statusLine("empty", "")).toBe("보여줄 작업이 없습니다(오늘 런 로그에 작업 없음)");
    expect(statusLine("noRepo", "폴더 없음")).toBe("변경을 읽지 못했습니다: 폴더 없음\n작업 폴더를 `props.repo`로 지정할 수 있습니다");
    expect(statusLine("error", "깨짐")).toBe("오류: 깨짐");
  });
});

describe("errorsNote", () => {
  // 존재 이유: 건수 표기와 빈 목록의 빈 문자열.
  it("건수", () => {
    expect(errorsNote(model([], { errors: [] }))).toBe("");
    expect(errorsNote(model([], { errors: ["a"] }))).toBe("일부 정보를 읽지 못했습니다(1건)");
    expect(errorsNote(model([], { errors: ["a", "b", "c"] }))).toBe("일부 정보를 읽지 못했습니다(3건)");
  });
});

describe("readingRows 순환·역할 없음", () => {
  // 존재 이유: L2 지적 P2 — role 이 없는 순환 항목은 앞 공백 없이 "(서로 가져다 씀)" 만 나온다.
  it("cycle 이면서 role 없음", () => {
    const rows = readingRows(model([], { reading: [{ path: "a.js", test: null, untested: false, cycle: true }] }));
    expect(rows[0].role).toBe("(서로 가져다 씀)");
  });
});

describe("평문 규칙", () => {
  // 존재 이유: 도장·기호·약어가 어떤 표시 문자열에도 들어가지 않는다.
  it("금지 문자 없음", () => {
    const m = model([
      { id: "feature", label: "기능", files: [file("a/b/x.js", "A", 1200, 3)] },
      { id: "test", label: "테스트", files: [file("t.test.mjs", "A", 1, 0, "test"), file("d.txt", "M", 1, 0, "data"), file("i.png", "A", 0, 0, "test", true)] },
    ], {
      flow: [{ text: "읽는다", files: ["x.js", "y.js"] }, { text: "단계", files: ["x.js"], loop: true }, { text: "반복", loop: true }, { text: "끝", files: ["z.js"] }],
      reading: [
        { path: "a.js", role: "화면 조립", test: null, untested: true, cycle: true },
        { path: "b.js", test: "b.test.mjs", untested: false },
        { path: "c.js", role: "데이터 정리", test: null, untested: true },
        { path: "d.js", role: "순환", test: "d.test.mjs", untested: false, cycle: true },
        { path: "README.md", test: null, untested: false },
      ],
      errors: ["e"],
    });
    /** @type {string[]} */
    const strings = [];
    /** @param {unknown} v */
    const walk = (v) => { if (typeof v === "string") strings.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
    walk(headline(m)); walk(flowSteps(m)); walk(flowSteps(model([]))); walk(flowSteps(model([], { flow: [{ text: "반복", loop: true }] })));
    walk(readingRows(m)); walk(errorsNote(m));
    for (const s of /** @type {const} */ (["loading", "empty", "noRepo", "error"])) walk(statusLine(s, "사유"));
    expect(strings.length).toBeGreaterThan(20);
    for (const s of strings) expect(s).not.toMatch(/[✕✓✔⚠⚑★●■▲▶]|\bS[0-4]\b|\bL[0-3]'?|\bP[0-2]\b/);
  });
});

// factory-review mod의 changes-view.js(패널 표시 값)를 앱 없이 검증한다. 입력은 모두 합성 모델이다.
import { describe, expect, it } from "vitest";
import { TABS, changeRows, errorsNote, flowSteps, headline, readingRows, statusLine } from "../mods/factory-review/changes-view.js";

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

/** 한 그룹짜리 모델의 첫 행. @param {ReturnType<typeof file>[]} files @param {string} [id] @param {Set<string>} [exp] */
const rowOf = (files, id = "added", exp = new Set()) => changeRows(model([{ id, label: "그룹", files }]), exp)[0];

describe("TABS·headline", () => {
  // 존재 이유: 탭 id·라벨 순서가 화면과 어긋나지 않게 고정한다.
  it("탭 3개", () => {
    expect(TABS).toEqual([
      { id: "changes", label: "무엇이 바뀌었나" },
      { id: "flow", label: "어떻게 동작하나" },
      { id: "reading", label: "읽는 순서" },
    ]);
  });
  // 존재 이유: headline이 summary를 그대로 쓰는지.
  it("summary 그대로", () => {
    expect(headline(model([]))).toBe("요약 문장");
  });
});

describe("changeRows 3개·펼침", () => {
  /** @param {number} n */
  const mk = (n) => Array.from({ length: n }, (_, i) => file(`d/f${i}.js`, "A", 10 + i, 0));

  // 존재 이유: 정확히 3개면 hidden 0, 4개면 hidden 1(경계값, 3 대신 4를 자르는 변형 구별).
  it.each([[1, 1, 0], [3, 3, 0], [4, 3, 1], [10, 3, 7]])("파일 %i개 → 보임 %i · hidden %i", (n, shown, hidden) => {
    const r = rowOf(mk(n));
    expect(r.lines).toHaveLength(shown);
    expect(r.hidden).toBe(hidden);
  });

  // 존재 이유: 펼치면 전부 보이고 hidden 0. 다른 그룹 id가 펼쳐진 경우엔 영향 없어야 한다.
  it("expanded에 그룹 id가 있으면 전부, 없으면 접힘", () => {
    expect(rowOf(mk(5), "added", new Set(["added"]))).toMatchObject({ hidden: 0 });
    expect(rowOf(mk(5), "added", new Set(["added"])).lines).toHaveLength(5);
    expect(rowOf(mk(5), "added", new Set(["test"])).hidden).toBe(2);
  });

  // 존재 이유: 정렬은 add+del 큰 순. del이 큰 파일이 add 만 보는 정렬이면 뒤로 밀린다(변형 구별).
  it("add+del 큰 순 — del이 큰 파일이 앞", () => {
    const r = rowOf([file("a.js", "M", 50, 0), file("b.js", "M", 1, 100), file("c.js", "M", 40, 20), file("d.js", "M", 5, 5)]);
    expect(r.lines.map((l) => l.name)).toEqual(["b.js", "c.js", "a.js"]);
  });

  // 존재 이유: 정렬 방향이 뒤집히지 않았는지(작은 순 변형).
  it("큰 순이지 작은 순이 아니다", () => {
    const r = rowOf([file("s.js", "A", 1, 0), file("m.js", "A", 5, 0), file("l.js", "A", 9, 0), file("xl.js", "A", 99, 0)]);
    expect(r.lines.map((l) => l.name)).toEqual(["xl.js", "l.js", "m.js"]);
  });

  // 존재 이유: 동점이면 경로순(입력 순서에 의존하지 않음).
  it("동점이면 경로순", () => {
    const r = rowOf([file("z.js", "A", 5, 0), file("b.js", "A", 3, 2), file("a.js", "A", 5, 0), file("c.js", "A", 5, 0)]);
    expect(r.lines.map((l) => l.name)).toEqual(["a.js", "b.js", "c.js"]);
  });

  // 존재 이유: 그룹 순서·태그 매핑(feature·added→추가, modified→수정, test→테스트).
  it("그룹별 tag·title", () => {
    const rows = changeRows(model([
      { id: "feature", label: "기능 폴더", files: [file("a/b/x.js", "A", 1, 0)] },
      { id: "added", label: "추가", files: [file("y.js", "A", 1, 0)] },
      { id: "modified", label: "수정", files: [file("z.js", "M", 1, 1)] },
      { id: "test", label: "테스트", files: [file("t.test.mjs", "A", 1, 0, "test")] },
    ]), new Set());
    expect(rows.map((r) => r.tag)).toEqual(["추가", "추가", "수정", "테스트"]);
    expect(rows[0].group).toBe("feature");
    expect(rows[0].title).toBe("기능 폴더");
  });

  // 존재 이유: 그룹이 없거나 파일 목록에 없는 경로가 있어도 예외 없이 처리한다.
  it("빈 모델·알 수 없는 경로", () => {
    expect(changeRows(model([]), new Set())).toEqual([]);
    const m = model([{ id: "added", label: "추가", files: [file("a.js", "A", 1, 0)] }]);
    m.groups[0].files.push("ghost.js");
    expect(() => changeRows(m, new Set())).not.toThrow();
  });

  // 존재 이유: L2 지적 P1 — 사전은 "경로 끝 파일명" 기준이다. 하위 경로에서도 6개 항목 모두 설명이 나온다(전체 경로로 찾는 변형 방어).
  it("note 사전은 경로 끝 파일명 기준(6개 전부)", () => {
    const expected = { "README.md": "사용 안내 문서", "package.json": "패키지 설정", "mod.json": "mod 설정", "tsconfig.json": "타입 검사 설정", "jsconfig.json": "편집기 타입 설정", ".gitignore": "버전 관리 제외 목록" };
    const files = Object.keys(expected).map((n) => file(`mods/x/${n}`, "M", 1, 0, "modified"));
    const r = rowOf(files, "modified");
    expect(r.lines.length + r.hidden).toBe(6);
    const full = rowOf(files, "modified", new Set(["modified"]));
    for (const l of full.lines) expect(l.note).toBe(/** @type {Record<string, string>} */ (expected)[l.name.split("/").pop() ?? ""]);
    expect(full.lines).toHaveLength(6);
  });

  // 존재 이유: NOTES 사전에 있는 파일명은 설명이, 없으면 빈 문자열이 나온다.
  it("note 사전", () => {
    const r = rowOf([file("package.json", "M", 2, 1), file("x/unknown-file.js", "A", 1, 0)], "modified");
    const byName = Object.fromEntries(r.lines.map((l) => [l.name, l.note]));
    expect(byName["package.json"]).not.toBe("");
    expect(byName["unknown-file.js"] ?? byName["x/unknown-file.js"]).toBe("");
  });
});

describe("줄 수 표기", () => {
  // 존재 이유: del이 0이면 +n, 있으면 "+n −m"(U+2212), add 0·del 0 경계, 바이너리.
  it.each([
    [10, 0, "+10"], [0, 0, "+0"], [3, 2, "+3 −2"], [0, 5, "+0 −5"], [999, 0, "+999"], [1000, 0, "+1,000"], [1234567, 12345, "+1,234,567 −12,345"],
  ])("add %i del %i → %s", (add, del, text) => {
    expect(rowOf([file("a.js", "M", add, del)]).lines[0].count).toBe(text);
  });
  it("바이너리", () => {
    expect(rowOf([file("a.png", "A", 0, 0, "added", true)]).lines[0].count).toBe("바이너리");
  });

  // 존재 이유: meta는 파일 수와 합계를 쉼표로, del 있으면 "+83 −7". 999/1000 경계.
  it.each([
    [[file("a.js", "A", 999, 0)], "파일 1개 · +999"],
    [[file("a.js", "A", 1000, 0)], "파일 1개 · +1,000"],
    [[file("a.js", "M", 80, 5), file("b.js", "M", 3, 2)], "파일 2개 · +83 −7"],
    [[file("a.js", "A", 0, 0)], "파일 1개 · +0"],
  ])("meta %#", (files, meta) => {
    expect(rowOf(files).meta).toBe(meta);
  });
  it("meta 큰 그룹 13개 +1,397", () => {
    const files = Array.from({ length: 13 }, (_, i) => file(`f${i}.js`, "A", i === 0 ? 1397 - 12 * 10 : 10, 0));
    expect(rowOf(files).meta).toBe("파일 13개 · +1,397");
  });
});

describe("테스트 구성", () => {
  // 존재 이유: 추가·수정·고정 데이터 개수를 status와 kind=data 기준으로 센다(data는 status와 무관하게 고정 데이터).
  it("추가 7 · 수정 3 · 고정 데이터 7", () => {
    const files = [
      ...Array.from({ length: 7 }, (_, i) => file(`t/a${i}.test.mjs`, "A", 5, 0, "test")),
      ...Array.from({ length: 3 }, (_, i) => file(`t/m${i}.test.mjs`, "M", 2, 1, "test")),
      ...Array.from({ length: 7 }, (_, i) => file(`t/fixtures/d${i}.txt`, i % 2 ? "A" : "M", 1, 0, "data")),
    ];
    const r = rowOf(files, "test");
    expect(r.meta).toContain("추가 7 · 수정 3 · 고정 데이터 7");
    expect(r.meta).toContain("파일 17개");
  });
  // 존재 이유: 0인 항목은 적지 않고, 삭제·이름 변경도 센다.
  it("0 항목 생략, 삭제·이름 변경", () => {
    const r = rowOf([file("a.test.mjs", "A", 1, 0, "test"), file("b.test.mjs", "D", 0, 4, "test"), file("c.test.mjs", "R", 0, 0, "test")], "test");
    expect(r.meta).toContain("추가 1");
    expect(r.meta).toContain("삭제 1");
    expect(r.meta).toContain("이름 변경 1");
    expect(r.meta).not.toContain("수정");
    expect(r.meta).not.toContain("고정 데이터");
  });
  // 존재 이유: 테스트 그룹이 아닌 그룹에는 구성 표기가 붙지 않는다.
  it("비테스트 그룹에는 구성 없음", () => {
    expect(rowOf([file("a.js", "A", 1, 0)], "added").meta).toBe("파일 1개 · +1");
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
      { n: 1, text: "읽는다", files: "a.js · b.js", loop: false, loopNote: "" },
      { n: 2, text: "반복", files: "", loop: true, loopNote: "자동 반복" },
      { n: 3, text: "끝", files: "c.js", loop: false, loopNote: "" },
    ]);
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
      flow: [{ text: "단계", files: ["x.js"], loop: true }],
      reading: [{ path: "a.js", test: null, untested: true, cycle: true }, { path: "b.js", test: "b.test.mjs", untested: false }],
      errors: ["e"],
    });
    /** @type {string[]} */
    const strings = [];
    /** @param {unknown} v */
    const walk = (v) => { if (typeof v === "string") strings.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
    walk(TABS); walk(headline(m)); walk(changeRows(m, new Set(["test"]))); walk(flowSteps(m)); walk(flowSteps(model([]))); walk(flowSteps(model([], { flow: [{ text: "반복", loop: true }] })));
    walk(readingRows(m)); walk(errorsNote(m));
    for (const s of /** @type {const} */ (["loading", "empty", "noRepo", "error"])) walk(statusLine(s, "사유"));
    expect(strings.length).toBeGreaterThan(20);
    for (const s of strings) expect(s).not.toMatch(/[✕✓✔⚠⚑★●■▲▶]|\bS[0-4]\b|\bL[0-3]'?|\bP[0-2]\b/);
  });
});

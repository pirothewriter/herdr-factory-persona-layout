// factory-review mod의 changes.js(PR 변경 파싱·분류·요약·그룹·flow 검증)를 앱 없이 검증한다. 입력은 모두 합성 fixture다.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildChangeModel, buildGraph, classify, groupFiles, pairTests, parseImports, parseNameStatus, parseNumstat, readingOrder, resolveRelative, summarize, validateFlow } from "../mods/factory-review/changes.js";

/** 시드 고정 의사 난수(mulberry32). 새 의존성 없이 property를 재현 가능하게 만든다. */
/** @param {number} seed */
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** classify 입력 단축 생성기. @param {string} path @param {"A"|"M"|"D"|"R"} status @param {number} [add] @param {number} [del] @returns {import("../mods/factory-review/changes.js").ChangeFile} */
const f = (path, status, add = 1, del = 0) => ({ path, status, add, del });
/** @param {import("../mods/factory-review/changes.js").ChangeFile[]} files */
const kinds = (files) => classify(files).map((x) => x.kind);

describe("parseNumstat", () => {
  // 존재 이유: 탭 구분 기본 형식을 읽고 빈 줄을 무시하는지(추가·삭제 숫자 변환).
  it("탭 구분 줄과 빈 줄", () => {
    expect(parseNumstat("3\t1\tsrc/a.js\n\n10\t0\tb.md\n")).toEqual([
      { path: "src/a.js", add: 3, del: 1, binary: false },
      { path: "b.md", add: 10, del: 0, binary: false },
    ]);
  });

  // 존재 이유: 한글·공백이 들어간 경로가 잘리지 않아야 한다(탭만 구분자).
  it("한글·공백 경로", () => {
    expect(parseNumstat("2\t2\tdoc/한글 폴더/파일 이름.md")).toEqual([{ path: "doc/한글 폴더/파일 이름.md", add: 2, del: 2, binary: false }]);
  });

  // 존재 이유: 바이너리(`-`)가 NaN이 되지 않고 0·binary:true 로 나와야 한다.
  it("바이너리", () => {
    expect(parseNumstat("-\t-\tassets/logo.png")).toEqual([{ path: "assets/logo.png", add: 0, del: 0, binary: true }]);
  });

  // 존재 이유: 이름 변경 두 표기(`a => b`, `{old => new}`)가 새 경로 path 와 oldPath 로 풀려야 한다.
  it("이름 변경 표기 두 가지", () => {
    expect(parseNumstat("0\t0\told.js => new.js")).toEqual([{ path: "new.js", oldPath: "old.js", add: 0, del: 0, binary: false }]);
    expect(parseNumstat("1\t1\tsrc/{old => new}/x.js")).toEqual([{ path: "src/new/x.js", oldPath: "src/old/x.js", add: 1, del: 1, binary: false }]);
  });

  // 존재 이유: 중괄호 한쪽이 비어도(`{ => sub}`) 슬래시가 겹치지 않아야 한다.
  it("이름 변경 한쪽이 빈 중괄호", () => {
    expect(parseNumstat("0\t0\tsrc/{ => sub}/x.js")).toEqual([{ path: "src/sub/x.js", oldPath: "src/x.js", add: 0, del: 0, binary: false }]);
  });

  // 존재 이유: 비문자열 입력에도 예외 없이 빈 배열.
  it("문자열이 아니면 빈 배열", () => {
    expect(parseNumstat(undefined)).toEqual([]);
    expect(parseNumstat(42)).toEqual([]);
  });
});

describe("parseNameStatus", () => {
  // 존재 이유: A·M·D 가 각자 구별되어야 한다(A와 M을 뒤바꾼 구현 방어).
  it("A·M·D", () => {
    expect(parseNameStatus("A\ta.js\nM\tb.js\nD\tc.js\n")).toEqual([
      { status: "A", path: "a.js" },
      { status: "M", path: "b.js" },
      { status: "D", path: "c.js" },
    ]);
  });

  // 존재 이유: R100 의 숫자는 무시하고 새 경로가 path, 옛 경로가 oldPath.
  it("R100 이름 변경", () => {
    expect(parseNameStatus("R100\told/a.js\tnew/a.js\nR087\tx\ty")).toEqual([
      { status: "R", path: "new/a.js", oldPath: "old/a.js" },
      { status: "R", path: "y", oldPath: "x" },
    ]);
  });

  // 존재 이유: C·T 같은 알 수 없는 상태는 M으로 안전하게 수렴.
  it("알 수 없는 상태는 M", () => {
    expect(parseNameStatus("T\tt.js\nC075\tsrc\tcopy.js")).toEqual([
      { status: "M", path: "t.js" },
      { status: "M", path: "copy.js" },
    ]);
  });
});

describe("classify 표", () => {
  // 존재 이유: 규칙 1(fixtures → data)이 규칙 2(tests/)보다 먼저여야 한다.
  it("fixtures 는 tests 아래여도 data", () => {
    const r = classify([f("tests/fixtures/a.json", "A"), f("mods/x/fixtures/b.js", "M")]);
    expect(r.map((x) => x.kind)).toEqual(["data", "data"]);
  });

  // 존재 이유: 규칙 2 — tests/·test/ 디렉터리, .test.·.spec. 파일명.
  it("test 판정", () => {
    expect(kinds([f("tests/a.mjs", "A"), f("test/b.js", "M"), f("src/c.test.js", "A"), f("src/d.spec.ts", "D"), f("mods/x/y/e.test.js", "A")])).toEqual(["test", "test", "test", "test", "test"]);
  });

  // 존재 이유: 규칙 3 — M·D·R 은 modified, 이름 변경(R)도 포함.
  it("M·D·R 은 modified", () => {
    expect(kinds([f("a/b/c.js", "M"), f("a/b/d.js", "D"), { ...f("a/b/e.js", "R"), oldPath: "a/b/z.js" }])).toEqual(["modified", "modified", "modified"]);
  });

  // 존재 이유: 규칙 5 — 디렉터리 2개 미만 경로의 A 는 added(feature 아님), featureDir 없음.
  it("디렉터리가 2개 미만이면 added", () => {
    const r = classify([f("scripts/apply-factory.mjs", "A"), f("README.md", "A")]);
    expect(r.map((x) => x.kind)).toEqual(["added", "added"]);
    expect(r.every((x) => x.featureDir === undefined)).toBe(true);
  });

  // 존재 이유: 규칙 4 — 앞 두 디렉터리 구간에 전부 A 인 3개 이상이면 feature, featureDir 는 그 두 디렉터리.
  it("feature 판정과 featureDir", () => {
    const r = classify([f("mods/foo/a.js", "A"), f("mods/foo/lib/b.js", "A"), f("mods/foo/c.json", "A")]);
    expect(r.map((x) => x.kind)).toEqual(["feature", "feature", "feature"]);
    expect(r.map((x) => x.featureDir)).toEqual(["mods/foo", "mods/foo", "mods/foo"]);
  });
});

describe("feature 구간 경계", () => {
  // 존재 이유: 2개는 added, 3개는 feature — 경계값(>=3) 오프바이원 방어.
  it("구간 파일 2개는 added, 3개는 feature", () => {
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A")])).toEqual(["added", "added"]);
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A"), f("mods/foo/c.js", "A")])).toEqual(["feature", "feature", "feature"]);
  });

  // 존재 이유: 구간에 M 이 하나라도 섞이면 A 도 feature 가 아니다("전부 A" 조건).
  it("M 이 섞이면 feature 아님", () => {
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A"), f("mods/foo/c.js", "A"), f("mods/foo/d.js", "M")])).toEqual(["added", "added", "added", "modified"]);
  });

  // 존재 이유: AC8 변형 방어 — R(이름 변경)을 A 로 취급하는 구현은 구간을 feature 로 오판한다. R 이 섞이면 "전부 A" 가 아니다.
  it("R 이 섞이면 A 와 구별되어 feature 아님", () => {
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A"), { ...f("mods/foo/c.js", "R"), oldPath: "mods/old/c.js" }])).toEqual(["added", "added", "modified"]);
  });

  // 존재 이유: test·data 파일은 구간의 개수에도 "전부 A" 판정에도 들어가지 않는다.
  it("test·data 는 구간 계산에서 제외", () => {
    // test 2개를 더해도 본체 2개는 feature 가 아니다
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A"), f("mods/foo/a.test.js", "A"), f("mods/foo/fixtures/x.json", "A")])).toEqual(["added", "added", "test", "data"]);
    // M 인 test 파일이 있어도 본체 3개 A 는 feature
    expect(kinds([f("mods/foo/a.js", "A"), f("mods/foo/b.js", "A"), f("mods/foo/c.js", "A"), f("mods/foo/a.test.js", "M")])).toEqual(["feature", "feature", "feature", "test"]);
  });

  // 존재 이유: 구간은 "앞 두 디렉터리"다 — 세 번째 디렉터리가 달라도 같은 구간, 두 번째가 다르면 다른 구간.
  it("앞 두 디렉터리로만 구간을 나눈다", () => {
    const r = classify([f("mods/foo/a/x.js", "A"), f("mods/foo/b/y.js", "A"), f("mods/foo/z.js", "A"), f("mods/bar/q.js", "A")]);
    expect(r.map((x) => x.kind)).toEqual(["feature", "feature", "feature", "added"]);
    expect(r[0].featureDir).toBe("mods/foo");
  });
});

describe("summarize 문장", () => {
  const feat = ["a", "b", "c"].map((n) => f(`mods/foo/${n}.js`, "A", 10, 0));
  // 존재 이유: 새 기능만 있을 때 ` · 새 기능 N개 추가` 만 붙고 수정 문구는 없다.
  it("새 기능만", () => {
    const { totals, summary } = summarize(classify(feat));
    expect(summary).toBe("파일 3개 변경 · 새 기능 1개 추가");
    expect(totals).toEqual({ files: 3, add: 30, del: 0, featureDirs: 1, modified: 0, tests: 0 });
  });

  // 존재 이유: 둘 다 있으면 `, 기존 코드 N곳 수정` 으로 이어진다.
  it("새 기능 + 수정", () => {
    expect(summarize(classify([...feat, f("src/x.js", "M", 1, 2)])).summary).toBe("파일 4개 변경 · 새 기능 1개 추가, 기존 코드 1곳 수정");
  });

  // 존재 이유: 새 기능이 없고 수정만 있으면 ` · 기존 코드 N곳 수정`.
  it("수정만", () => {
    expect(summarize(classify([f("src/x.js", "M", 1, 2), f("src/y.js", "D", 0, 5)])).summary).toBe("파일 2개 변경 · 기존 코드 2곳 수정");
  });

  // 존재 이유: 둘 다 없으면 기본 문장만. tests 는 test+data 합산, 테스트는 modified 에 세지 않는다.
  it("둘 다 없음 + tests 집계", () => {
    const { totals, summary } = summarize(classify([f("README.md", "A"), f("tests/a.mjs", "M"), f("tests/fixtures/b.json", "A")]));
    expect(summary).toBe("파일 3개 변경");
    expect(totals).toMatchObject({ files: 3, featureDirs: 0, modified: 0, tests: 2 });
  });

  // 존재 이유: featureDirs 는 서로 다른 featureDir 의 수(파일 수가 아님).
  it("featureDirs 는 서로 다른 디렉터리 수", () => {
    const two = ["a", "b", "c"].map((n) => f(`mods/bar/${n}.js`, "A"));
    expect(summarize(classify([...feat, ...two])).totals.featureDirs).toBe(2);
  });
});

describe("groupFiles", () => {
  // 존재 이유: 그룹 순서 feature → modified → added → test, 라벨, 줄 수 큰 순 정렬, 합계, test 에 data 포함, 빈 그룹 없음.
  it("순서·라벨·정렬·합계", () => {
    const files = classify([
      f("tests/a.mjs", "A", 5, 0),
      f("tests/fixtures/d.json", "A", 50, 0),
      f("README.md", "A", 4, 0),
      f("src/small.js", "M", 1, 1),
      f("src/big.js", "M", 10, 5),
      f("mods/foo/a.js", "A", 2, 0),
      f("mods/foo/b.js", "A", 20, 0),
      f("mods/foo/c.js", "A", 3, 0),
    ]);
    const g = groupFiles(files);
    expect(g.map((x) => x.id)).toEqual(["feature", "modified", "added", "test"]);
    expect(g.map((x) => x.label)).toEqual(["추가 · 새 기능 본체", "수정 · 기존 코드", "추가 · 기타", "테스트"]);
    expect(g[0].featureDir).toBe("mods/foo");
    expect(g[0].files).toEqual(["mods/foo/b.js", "mods/foo/c.js", "mods/foo/a.js"]);
    expect(g[1].files).toEqual(["src/big.js", "src/small.js"]);
    expect(g[1]).toMatchObject({ add: 11, del: 6 });
    expect(g[3].files).toEqual(["tests/fixtures/d.json", "tests/a.mjs"]);
  });

  // 존재 이유: feature 는 featureDir 마다 그룹이 하나, 비어 있는 종류는 그룹을 만들지 않는다.
  it("featureDir 별 그룹, 빈 그룹 없음", () => {
    const files = classify(["foo", "bar"].flatMap((d) => ["a", "b", "c"].map((n) => f(`mods/${d}/${n}.js`, "A"))));
    const g = groupFiles(files);
    expect(g.map((x) => x.id)).toEqual(["feature", "feature"]);
    expect(g.map((x) => x.featureDir).sort()).toEqual(["mods/bar", "mods/foo"]);
    expect(groupFiles([])).toEqual([]);
  });
});

describe("validateFlow", () => {
  // 존재 이유: 정상 입력이 그대로 채택되고 errors 가 비어야 한다.
  it("정상", () => {
    const r = validateFlow({
      version: 1,
      base: "origin/main",
      flow: [{ text: " 시작 ", files: ["a.js"], loop: true }, { text: "끝" }],
      states: [{ from: "a", to: "b", label: "go" }, { from: "b", to: "a" }],
      unverified: ["수동 확인 안 함"],
    });
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.base).toBe("origin/main");
    expect(r.flow[0]).toMatchObject({ text: "시작", files: ["a.js"], loop: true });
    expect(r.flow[1].text).toBe("끝");
    expect(r.states).toHaveLength(2);
    expect(r.unverified).toEqual(["수동 확인 안 함"]);
  });

  // 존재 이유: 21번째 단계부터 버리고 errors 에 남긴다(20 경계).
  it("단계 21개는 20개로 자른다", () => {
    const r = validateFlow({ version: 1, flow: Array.from({ length: 21 }, (_, i) => ({ text: `s${i}` })) });
    expect(r.flow).toHaveLength(20);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(validateFlow({ version: 1, flow: Array.from({ length: 20 }, () => ({ text: "x" })) }).errors).toEqual([]);
  });

  // 존재 이유: text 길이 경계(1~200, 공백 제거 후), 줄바꿈은 공백 치환, 잘못된 항목은 errors 에 `flow[i].text:` 로.
  it("text 검증", () => {
    const r = validateFlow({ version: 1, flow: [{ text: "ok" }, { text: "   " }, { text: "a".repeat(201) }, { text: "b".repeat(200) }, { text: 5 }, { text: "x\ny" }] });
    expect(r.flow.map((x) => x.text)).toEqual(["ok", "b".repeat(200), "x y"]);
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0].startsWith("flow[1].text: ")).toBe(true);
    expect(r.errors[1].startsWith("flow[2].text: ")).toBe(true);
    expect(r.errors[2].startsWith("flow[4].text: ")).toBe(true);
  });

  // 존재 이유: files 는 문자열 최대 5개, loop 는 boolean 만, 알 수 없는 필드는 무시.
  it("files·loop·알 수 없는 필드", () => {
    const r = validateFlow({ version: 1, extra: 1, flow: [{ text: "a", files: ["1", "2", "3", "4", "5", "6"], loop: "yes", bogus: true }] });
    expect(r.flow[0].files).toHaveLength(5);
    expect(r.flow[0].loop).toBeUndefined();
    expect("bogus" in r.flow[0]).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  // 존재 이유: states 는 from·to 가 비어 있지 않은 문자열인 항목만, 최대 30개.
  it("states 검증", () => {
    const r = validateFlow({ version: 1, states: [{ from: "a", to: "" }, { from: 1, to: "b" }, { from: "a", to: "b", label: "ok" }] });
    expect(r.states).toEqual([{ from: "a", to: "b", label: "ok" }]);
    expect(r.errors).toHaveLength(2);
    const many = validateFlow({ version: 1, states: Array.from({ length: 31 }, () => ({ from: "a", to: "b" })) });
    expect(many.states).toHaveLength(30);
    expect(many.errors.length).toBeGreaterThan(0);
  });

  // 존재 이유: unverified 는 1~200자 문자열 최대 10개.
  it("unverified 검증", () => {
    const r = validateFlow({ version: 1, unverified: ["a", "", "b".repeat(201), 3, "c"] });
    expect(r.unverified).toEqual(["a", "c"]);
    expect(r.errors).toHaveLength(3);
    const many = validateFlow({ version: 1, unverified: Array.from({ length: 11 }, (_, i) => `u${i}`) });
    expect(many.unverified).toHaveLength(10);
    expect(many.errors.length).toBeGreaterThan(0);
  });

  // 존재 이유: version 이 1 이 아니면 ok:false 이고 나머지를 비운다.
  it("version 불일치", () => {
    const r = validateFlow({ version: 2, flow: [{ text: "a" }], base: "main", unverified: ["x"] });
    expect(r.ok).toBe(false);
    expect(r.flow).toEqual([]);
    expect(r.states).toEqual([]);
    expect(r.unverified).toEqual([]);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(validateFlow({ flow: [] }).ok).toBe(false);
  });

  // 존재 이유: base 는 git 인자로 쓰이므로 `-` 시작·`..`·공백·200자 초과는 버리고 errors 에 남긴다.
  it("base 위험 값", () => {
    for (const bad of ["--upload-pack=x", "-n", "a..b", "a b", "a;rm", "", "a".repeat(201), 5]) {
      const r = validateFlow({ version: 1, base: bad });
      expect(r.base, String(bad)).toBeFalsy();
      expect(r.ok).toBe(true);
      expect(r.errors.length, String(bad)).toBeGreaterThan(0);
    }
    expect(validateFlow({ version: 1, base: "release/v1.2-rc_1" }).base).toBe("release/v1.2-rc_1");
    expect(validateFlow({ version: 1, base: "a".repeat(200) }).base).toBe("a".repeat(200));
  });

  // 존재 이유: 객체가 아닌 입력(null·배열·원시값)은 예외 없이 ok:false.
  it("객체 아님", () => {
    for (const v of [null, undefined, 1, "x", true, [], [{ version: 1 }]]) {
      const r = validateFlow(v);
      expect(r.ok).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
    }
  });
});

describe("property (시드 고정)", () => {
  const SEGS = ["mods", "foo", "bar", "tests", "test", "fixtures", "src", "a.js", "b.test.js", "c.spec.ts", "README.md", "한글", "x y", "scripts"];
  const STATUS = /** @type {const} */ (["A", "M", "D", "R"]);

  /** @param {() => number} r */
  const randomFiles = (r) =>
    Array.from({ length: Math.floor(r() * 12) }, (_, i) => {
      const depth = 1 + Math.floor(r() * 4);
      const path = `${Array.from({ length: depth }, () => SEGS[Math.floor(r() * SEGS.length)]).join("/")}.${i}`;
      return { path, status: STATUS[Math.floor(r() * 4)], add: Math.floor(r() * 50), del: Math.floor(r() * 50) };
    });

  // 존재 이유: 임의 목록에서도 모든 파일은 정확히 하나의 kind, 요약 총 파일 수는 입력과 같고 그룹은 중복 없이 전체를 덮는다.
  it("classify·summarize·groupFiles 불변식", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const files = randomFiles(rng(seed));
      const c = classify(files);
      expect(c).toHaveLength(files.length);
      for (const x of c) expect(["data", "test", "modified", "feature", "added"]).toContain(x.kind);
      expect(summarize(c).totals.files).toBe(files.length);
      const all = groupFiles(c).flatMap((g) => g.files);
      expect(all.length).toBe(files.length);
      expect(new Set(all)).toEqual(new Set(files.map((x) => x.path)));
    }
  });

  // 존재 이유: 어떤 JSON 값에도 validateFlow 는 예외를 던지지 않고 ok 가 boolean, 나머지 배열이다.
  it("validateFlow 는 임의 값에 예외 없음", () => {
    /** @param {() => number} r @param {number} d @returns {unknown} */
    const gen = (r, d) => {
      const k = Math.floor(r() * (d > 2 ? 6 : 9));
      switch (k) {
        case 0: return null;
        case 1: return Math.floor(r() * 5) - 1;
        case 2: return r() < 0.5;
        case 3: return ["", "a", "x\ny", "a".repeat(Math.floor(r() * 250)), "--x", "1"][Math.floor(r() * 6)];
        case 4: return undefined;
        case 5: return r();
        case 6: return Array.from({ length: Math.floor(r() * 25) }, () => gen(r, d + 1));
        default: {
          /** @type {Record<string, unknown>} */
          const o = {};
          for (const key of ["version", "base", "flow", "states", "unverified", "text", "files", "loop", "from", "to", "label", "zzz"]) if (r() < 0.5) o[key] = key === "version" && r() < 0.7 ? 1 : gen(r, d + 1);
          return o;
        }
      }
    }
    for (let seed = 1; seed <= 500; seed++) {
      const r = validateFlow(gen(rng(seed), 0));
      expect(typeof r.ok).toBe("boolean");
      expect(Array.isArray(r.flow) && Array.isArray(r.states) && Array.isArray(r.unverified) && Array.isArray(r.errors)).toBe(true);
    }
  });
});

// 최소 실패 사례 회귀(shrink 결과 고정): 시드와 무관하게 같은 사례를 계속 검사한다.
describe("회귀 사례", () => {
  // 존재 이유: 디렉터리 1개짜리 경로 3개의 A 는 구간이 없으므로 feature 가 아니다.
  it("한 단계 디렉터리의 A 3개는 added", () => {
    expect(kinds([f("src/a.js", "A"), f("src/b.js", "A"), f("src/c.js", "A")])).toEqual(["added", "added", "added"]);
  });
});

// ───────── Task 1.4: import 그래프·읽는 순서·테스트 짝·buildChangeModel ─────────

/** 경로 → 본문 사전을 readFile 로 바꾼다(없으면 null). @param {Record<string, string>} map */
const reader = (map) => (/** @type {string} */ p) => (p in map ? map[p] : null);
/** 경로 목록을 모두 M 으로 분류한 파일 목록(줄 수는 add 로 지정 가능). @param {string[]} paths @param {Record<string, number>} [adds] */
const mk = (paths, adds = {}) => classify(paths.map((p) => f(p, "M", adds[p] ?? 1, 0)));
/** @param {{path: string}[]} reading */
const order = (reading) => reading.map((x) => x.path);

describe("parseImports", () => {
  // 존재 이유: 세 구문(import from · 부수효과 import · export from)과 작은/큰따옴표를 모두 읽는지.
  it("import 3종 구문과 따옴표 두 가지", () => {
    const src = [
      `import { a } from "./a.js";`,
      `import b from './b.js'`,
      `import "./side.js";`,
      `import './side2.js'`,
      `export * from "./c.js";`,
      `export { d } from './d.js';`,
      `import * as ns from "herdr";`,
    ].join("\n");
    expect(parseImports(src)).toEqual(["./a.js", "./b.js", "./side.js", "./side2.js", "./c.js", "./d.js", "herdr"]);
  });

  // 존재 이유: 여러 줄에 걸친 중괄호 import 가 한 건으로 읽혀야 한다.
  it("여러 줄 import", () => {
    expect(parseImports(`import {\n  a,\n  b as c,\n} from "../x/y.js";\nconst z = 1;`)).toEqual(["../x/y.js"]);
  });

  // 존재 이유: 줄 맨 앞 // 주석 안의 가짜 import 는 무시한다.
  it("// 주석 줄은 건너뜀", () => {
    expect(parseImports(`// import a from "./no.js"\n  // export * from "./no2.js"\nimport b from "./yes.js"`)).toEqual(["./yes.js"]);
  });

  // 존재 이유: 문자열 대입·동적 import·import.meta 는 import 구문이 아니다(한계 내에서 무시).
  it("문자열·동적 import 는 읽지 않음", () => {
    expect(parseImports(`const s = "import x from './no.js'";\nconst m = await import("./dyn.js");\nconsole.log(import.meta.url);`)).toEqual([]);
  });

  // 존재 이유: 문자열이 아니거나 비어 있어도 예외 없이 빈 배열.
  it("깨진 입력", () => {
    expect(parseImports(null)).toEqual([]);
    expect(parseImports(42)).toEqual([]);
    expect(parseImports("")).toEqual([]);
  });
});

describe("resolveRelative", () => {
  // 존재 이유: 같은 폴더·상위 폴더·중간 `..` 정규화(구분자 `/`).
  it("정규화", () => {
    expect(resolveRelative("mods/a/main.js", "./view.js")).toBe("mods/a/view.js");
    expect(resolveRelative("tests/x.test.mjs", "../mods/a/view.js")).toBe("mods/a/view.js");
    expect(resolveRelative("a/b/c.js", "./d/../e.js")).toBe("a/b/e.js");
    expect(resolveRelative("main.js", "./x.js")).toBe("x.js");
  });

  // 존재 이유: 외부 모듈·절대 경로·비문자열은 null. 확장자 보충은 하지 않는다.
  it("상대 경로가 아니면 null", () => {
    expect(resolveRelative("a/b.js", "herdr")).toBeNull();
    expect(resolveRelative("a/b.js", "gpui-kit")).toBeNull();
    expect(resolveRelative("a/b.js", "/abs/x.js")).toBeNull();
    expect(resolveRelative("a/b.js", "node:fs")).toBeNull();
    expect(resolveRelative("a/b.js", 3)).toBeNull();
    expect(resolveRelative("a/b.js", "./x")).toBe("a/x");
  });

  // 존재 이유: 저장소 루트 위로 벗어나는 경로는 해석하지 않는다.
  it("루트를 벗어나면 null", () => {
    expect(resolveRelative("a.js", "../x.js")).toBeNull();
  });
});

describe("buildGraph", () => {
  const files = mk(["mods/m/a.js", "mods/m/b.js", "mods/m/c.mjs", "tests/a.test.mjs", "README.md", "mods/m/data.json"]);
  const read = reader({
    "mods/m/a.js": `import { b } from "./b.js";\nimport x from "herdr";\nimport y from "./not-changed.js";`,
    "mods/m/b.js": `import "./c.mjs";\nexport * from "gpui-kit";`,
    "mods/m/c.mjs": ``,
    "tests/a.test.mjs": `import { a } from "../mods/m/a.js";`,
  });

  // 존재 이유: 대상은 변경된 .js/.mjs 비테스트뿐이고, 간선은 변경 파일끼리만 만든다.
  it("노드는 변경된 JS 소스, 간선은 변경 파일 사이", () => {
    const g = buildGraph(files, read);
    expect(g.nodes).toEqual([
      { path: "mods/m/a.js", kind: "modified" },
      { path: "mods/m/b.js", kind: "modified" },
      { path: "mods/m/c.mjs", kind: "modified" },
    ]);
    expect(g.edges).toEqual([
      { from: "mods/m/a.js", to: "mods/m/b.js" },
      { from: "mods/m/b.js", to: "mods/m/c.mjs" },
    ]);
  });

  // 존재 이유: 외부 모듈과 변경되지 않은 상대 경로 대상은 externals 에 중복 없이 모인다.
  it("externals 는 외부 모듈 + 변경되지 않은 상대 대상(중복 제거)", () => {
    const g = buildGraph(files, reader({ "mods/m/a.js": `import a from "herdr";\nimport b from "./gone.js";`, "mods/m/b.js": `import a from "herdr";\nimport b from "./gone.js";` }));
    expect(g.externals).toEqual(["herdr", "mods/m/gone.js"]);
  });

  // 존재 이유: 읽기 실패(null·예외·1 MiB 초과)는 그 파일을 노드로만 두고 errors 에 남긴다.
  it("읽기 실패는 노드 유지 + errors", () => {
    const g = buildGraph(mk(["a.js", "b.js", "c.js", "d.js"]), (p) => {
      if (p === "a.js") return null;
      if (p === "b.js") throw new Error("boom");
      if (p === "c.js") return "x".repeat(1024 * 1024 + 1);
      return `import "./a.js";`;
    });
    expect(g.nodes.map((n) => n.path)).toEqual(["a.js", "b.js", "c.js", "d.js"]);
    expect(g.errors).toHaveLength(3);
    expect(g.errors.join("\n")).toMatch(/a\.js/);
    expect(g.errors.join("\n")).toMatch(/b\.js/);
    expect(g.errors.join("\n")).toMatch(/c\.js/);
    expect(g.edges).toEqual([{ from: "d.js", to: "a.js" }]);
  });

  // 존재 이유: readFile 이 함수가 아니어도 예외 없이 노드만 낸다.
  it("readFile 이 함수가 아님", () => {
    // @ts-expect-error 잘못된 입력 방어 확인
    const g = buildGraph(mk(["a.js"]), null);
    expect(g.nodes).toHaveLength(1);
    expect(g.errors).toHaveLength(1);
  });
});

describe("pairTests", () => {
  // 존재 이유: 변경된 테스트의 import 로만 짝이 생기고, 여러 테스트가 같은 소스를 가리키면 변경 줄 수가 큰 쪽이 이긴다.
  it("변경된 테스트의 import 로 짝, 여러 개면 큰 것", () => {
    const files = mk(["src/a.js", "src/b.js", "tests/a-small.test.mjs", "tests/a-big.test.mjs"], { "tests/a-small.test.mjs": 5, "tests/a-big.test.mjs": 50 });
    const read = reader({
      "tests/a-small.test.mjs": `import "../src/a.js";`,
      "tests/a-big.test.mjs": `import "../src/a.js";\nimport "vitest";`,
    });
    const pairs = pairTests(files, read);
    expect([...pairs.entries()]).toEqual([["src/a.js", "tests/a-big.test.mjs"]]);
  });

  // 존재 이유: 줄 수가 같으면 경로가 앞선 테스트(결정적).
  it("동점이면 경로순", () => {
    const files = mk(["src/a.js", "tests/z.test.mjs", "tests/m.test.mjs"]);
    const read = reader({ "tests/z.test.mjs": `import "../src/a.js";`, "tests/m.test.mjs": `import "../src/a.js";` });
    expect(pairTests(files, read).get("src/a.js")).toBe("tests/m.test.mjs");
  });

  // 존재 이유: L2 지적 P1 — 테스트 짝 선택 기준은 add+del 이다. del 이 큰 쪽이 add 만 큰 쪽을 이겨야 하며 add 만 보는 변형을 막는다.
  it("변경 줄 수는 add+del 로 겨룬다", () => {
    const files = classify([f("src/a.js", "M", 1, 0), f("tests/a-del.test.mjs", "M", 5, 40), f("tests/a-add.test.mjs", "M", 30, 0)]);
    const read = reader({ "tests/a-del.test.mjs": `import "../src/a.js";`, "tests/a-add.test.mjs": `import "../src/a.js";` });
    expect(pairTests(files, read).get("src/a.js")).toBe("tests/a-del.test.mjs");
  });

  // 존재 이유: 변경되지 않은 소스를 가리키거나 테스트끼리 import 하는 경우는 짝이 아니다(테스트가 안 바뀐 것뿐 — 없다는 뜻이 아님).
  it("변경 소스가 아닌 import 는 짝이 아님", () => {
    const files = mk(["src/a.js", "tests/a.test.mjs", "tests/helper.test.mjs"]);
    const read = reader({ "tests/a.test.mjs": `import "../src/other.js";\nimport "./helper.test.mjs";` });
    expect(pairTests(files, read).size).toBe(0);
  });

  // 존재 이유: 읽기 실패는 짝을 만들지 않고 예외도 없으며 errors 로 모을 수 있다.
  it("읽기 실패", () => {
    const errors = /** @type {string[]} */ ([]);
    const pairs = pairTests(mk(["src/a.js", "tests/a.test.mjs"]), () => { throw new Error("x"); }, errors);
    expect(pairs.size).toBe(0);
    expect(errors).toHaveLength(1);
  });
});

describe("readingOrder", () => {
  /** @param {string[]} paths @param {Record<string, string>} src */
  const run = (paths, src) => {
    const files = mk(paths);
    const read = reader(src);
    return readingOrder(files, buildGraph(files, read), pairTests(files, read));
  };

  // 존재 이유: 의존되는 쪽(말단)이 먼저, 조립부가 마지막.
  it("의존되는 쪽이 먼저", () => {
    const r = run(["s/main.js", "s/mid.js", "s/leaf.js"], { "s/main.js": `import "./mid.js";`, "s/mid.js": `import "./leaf.js";` });
    expect(order(r)).toEqual(["s/leaf.js", "s/mid.js", "s/main.js"]);
  });

  // 존재 이유: 동순위(서로 무관)는 경로 오름차순.
  it("동순위는 경로순", () => {
    expect(order(run(["s/c.js", "s/a.js", "s/b.js"], {}))).toEqual(["s/a.js", "s/b.js", "s/c.js"]);
  });

  // 존재 이유: L2 지적 P1 — 동순위는 "준비된 노드 중 경로가 가장 앞선 것부터 하나씩"으로 고정한다(층별 정렬이 아님).
  // a→c(a 가 c 를 import), z 단독이면 c 가 풀린 뒤 a 가 z 보다 앞선다: c, a, z (층별이면 c, z, a).
  it("동순위는 준비된 노드 중 최소 경로부터(층별 아님)", () => {
    expect(order(run(["s/a.js", "s/c.js", "s/z.js"], { "s/a.js": `import "./c.js";` }))).toEqual(["s/c.js", "s/a.js", "s/z.js"]);
  });

  // 존재 이유: L2 지적 P2 — 같은 import 를 두 번 써도 간선은 하나이고, 자기 자신 import 는 간선이 아니다.
  it("중복 import·자기참조는 간선을 늘리지 않음", () => {
    const files = mk(["s/a.js", "s/b.js"]);
    const g = buildGraph(files, reader({ "s/a.js": `import "./b.js";
import { x } from "./b.js";
import "./a.js";` }));
    expect(g.edges).toEqual([{ from: "s/a.js", to: "s/b.js" }]);
  });

  // 존재 이유: 순환은 남은 노드를 경로순으로 잇고 그 항목에 cycle:true. 순환 밖 항목에는 붙지 않는다.
  it("순환은 경로순 + cycle 표시", () => {
    const r = run(["s/a.js", "s/b.js", "s/free.js"], { "s/a.js": `import "./b.js";`, "s/b.js": `import "./a.js";` });
    expect(order(r)).toEqual(["s/free.js", "s/a.js", "s/b.js"]);
    expect(r.map((x) => x.cycle)).toEqual([undefined, true, true]);
  });

  // 존재 이유: 그래프 밖 수정 파일(설정·문서)은 그래프 뒤에 경로순. data·test·추가(A) 비그래프 파일은 항목이 아니다.
  it("그래프 밖 수정 파일은 뒤에, data·test 는 제외", () => {
    const files = classify([
      f("s/b.js", "M"), f("s/a.js", "M"), f("z/config.json", "M"), f("docs/readme.md", "M"),
      f("tests/fixtures/x.json", "M"), f("tests/a.test.mjs", "M"), f("assets/icon.svg", "A"),
    ]);
    const read = reader({ "s/b.js": `import "./a.js";`, "tests/a.test.mjs": `import "../s/a.js";` });
    const r = readingOrder(files, buildGraph(files, read), pairTests(files, read));
    expect(order(r)).toEqual(["s/a.js", "s/b.js", "docs/readme.md", "z/config.json"]);
  });

  // 존재 이유: 짝 있는 소스는 test 경로와 untested:false, 짝 없는 JS 소스는 untested:true, 비JS 는 untested:false. role 은 채우지 않는다.
  it("test·untested 필드", () => {
    const files = mk(["s/a.js", "s/b.js", "tests/a.test.mjs", "README.md"]);
    const read = reader({ "tests/a.test.mjs": `import "../s/a.js";` });
    const r = readingOrder(files, buildGraph(files, read), pairTests(files, read));
    expect(r).toEqual([
      { path: "s/a.js", test: "tests/a.test.mjs", untested: false },
      { path: "s/b.js", test: null, untested: true },
      { path: "README.md", test: null, untested: false },
    ]);
  });
});

describe("방향 변형 방어", () => {
  // 존재 이유: 간선 방향을 뒤집어 "import 하는 쪽을 먼저" 내는 구현을 거른다(말단이 뒤에 오면 실패).
  it("import 하는 쪽이 의존되는 쪽보다 뒤에 온다", () => {
    const files = mk(["a.js", "b.js", "c.js", "d.js"]);
    const read = reader({ "a.js": `import "./d.js";`, "b.js": `import "./d.js";`, "d.js": `import "./c.js";` });
    const g = buildGraph(files, read);
    const o = order(readingOrder(files, g, new Map()));
    for (const e of g.edges) expect(o.indexOf(e.to)).toBeLessThan(o.indexOf(e.from));
    expect(o).toEqual(["c.js", "d.js", "a.js", "b.js"]);
  });
});

describe("buildChangeModel", () => {
  const numstat = "10\t2\tsrc/main.js\n5\t0\tsrc/util.js\n3\t3\tdocs/한글 문서.md\n-\t-\tassets/a.png\n";
  const nameStatus = "M\tsrc/main.js\nA\tsrc/util.js\nM\tdocs/한글 문서.md\n";
  const read = reader({ "src/main.js": `import "./util.js";\nimport "herdr";`, "src/util.js": `` });

  // 존재 이유: 계약 모양(필드 이름·값)을 그대로 낸다. name-status 에 없는 numstat 경로는 M, 바이너리는 binary:true.
  it("ChangeModel 모양", () => {
    const m = buildChangeModel({ base: "main", head: "HEAD", numstat, nameStatus, readFile: read, flow: null });
    expect(Object.keys(m).sort()).toEqual(["base", "errors", "files", "flow", "groups", "head", "modules", "reading", "states", "summary", "totals", "unverified"]);
    expect(m.base).toBe("main");
    expect(m.head).toBe("HEAD");
    expect(m.totals).toEqual({ files: 4, add: 18, del: 5, featureDirs: 0, modified: 3, tests: 0 });
    expect(m.files.map((x) => [x.path, x.status, x.kind])).toEqual([
      ["src/main.js", "M", "modified"], ["src/util.js", "A", "added"], ["docs/한글 문서.md", "M", "modified"], ["assets/a.png", "M", "modified"],
    ]);
    expect(m.files[3].binary).toBe(true);
    expect(m.files[0].binary).toBeUndefined();
    expect(m.modules).toEqual({
      nodes: [{ path: "src/main.js", kind: "modified" }, { path: "src/util.js", kind: "added" }],
      edges: [{ from: "src/main.js", to: "src/util.js" }],
      externals: ["herdr"],
    });
    expect(order(m.reading)).toEqual(["src/util.js", "src/main.js", "assets/a.png", "docs/한글 문서.md"]);
    expect(m.flow).toBeNull();
    expect(m.states).toBeNull();
    expect(m.unverified).toEqual([]);
    expect(m.errors).toEqual([]);
    expect(m.groups.map((g) => g.id)).toEqual(["modified", "added"]);
  });

  // 존재 이유: 이름 변경은 새 경로 + oldPath 가 numstat·name-status 어느 쪽에서든 보존된다.
  it("이름 변경 병합", () => {
    const m = buildChangeModel({ base: "b", head: "h", numstat: "1\t1\tsrc/{old => new}.js\n", nameStatus: "R100\tsrc/old.js\tsrc/new.js\n", readFile: () => "" });
    expect(m.files).toEqual([{ path: "src/new.js", oldPath: "src/old.js", status: "R", add: 1, del: 1, kind: "modified" }]);
  });

  // 존재 이유: flow(validateFlow 결과)를 모델에 싣고, 비어 있으면 null. unverified 도 전달.
  it("flow 전달·빈 flow 는 null", () => {
    const flow = validateFlow({ version: 1, flow: [{ text: "시작", loop: true }], states: [{ from: "a", to: "b" }], unverified: ["수동 확인 전"] });
    const m = buildChangeModel({ base: "b", head: "h", numstat: "", nameStatus: "", readFile: read, flow });
    expect(m.flow).toEqual([{ text: "시작", loop: true }]);
    expect(m.states).toEqual([{ from: "a", to: "b" }]);
    expect(m.unverified).toEqual(["수동 확인 전"]);
    const empty = buildChangeModel({ base: "b", head: "h", numstat: "", nameStatus: "", readFile: read, flow: validateFlow({ version: 1 }) });
    expect(empty.flow).toBeNull();
    expect(empty.states).toBeNull();
  });
});

describe("buildChangeModel 오류 경로", () => {
  // 존재 이유: 입력이 통째로 깨져도 예외 없이 빈 모델 + errors.
  it("입력이 객체가 아님", () => {
    for (const bad of [null, undefined, 3, "x", []]) {
      // @ts-expect-error 잘못된 입력 방어 확인
      const m = buildChangeModel(bad);
      expect(m.totals.files).toBe(0);
      expect(m.errors.length).toBeGreaterThan(0);
      expect(m.flow).toBeNull();
    }
  });

  // 존재 이유: numstat·nameStatus 가 문자열이 아니거나 줄이 깨진 경우 errors 로 알린다.
  it("깨진 numstat·name-status", () => {
    // @ts-expect-error 잘못된 입력 방어 확인
    const a = buildChangeModel({ base: "b", head: "h", numstat: 5, nameStatus: null, readFile: () => "" });
    expect(a.errors.join("\n")).toMatch(/numstat/);
    const b = buildChangeModel({ base: "b", head: "h", numstat: "garbage line\n1\t1\tok.js\n", nameStatus: "", readFile: () => "" });
    expect(b.files.map((x) => x.path)).toEqual(["ok.js"]);
    expect(b.errors.join("\n")).toMatch(/numstat/);
  });

  // 존재 이유: readFile 의 null·예외·비함수가 모델 전체를 깨지 않고 errors 로만 나온다.
  it("읽기 실패", () => {
    const base = { base: "b", head: "h", numstat: "1\t0\ta.js\n1\t0\tb.js\n", nameStatus: "" };
    const m = buildChangeModel({ ...base, readFile: (/** @type {string} */ p) => { if (p === "a.js") throw new Error("x"); return null; } });
    expect(m.modules.nodes).toHaveLength(2);
    expect(m.errors.length).toBeGreaterThanOrEqual(2);
    const n = buildChangeModel({ ...base, readFile: undefined });
    expect(n.modules.nodes).toHaveLength(2);
    expect(n.errors.length).toBeGreaterThan(0);
  });
});

describe("실데이터 고정 입력", () => {
  // 선행 PR(factory/20261202-PR-리뷰-시각화-mod) 대비 fcd8af31...HEAD(1.3 커밋 시점)의 git 출력을 고정한 입력이다.
  // 명세는 37개 파일·+4576 −14 였으나, 그 값은 changes.js·changes.test.mjs·.gitignore 를 제외한 수치다. 고정 입력은 실제 출력(40개·+5279 −14)이다.
  const dir = fileURLToPath(new URL("./fixtures/changes/", import.meta.url));
  const numstat = readFileSync(`${dir}numstat.txt`, "utf8");
  const nameStatus = readFileSync(`${dir}name-status.txt`, "utf8");
  /** @param {string} p */
  const readFile = (p) => {
    try { return readFileSync(`${dir}sources/${p}.txt`, "utf8"); } catch { return null; }
  };
  const m = buildChangeModel({ base: "factory/20261202-PR-리뷰-시각화-mod", head: "HEAD", numstat, nameStatus, readFile, flow: null });

  // 존재 이유: 합계가 git 출력의 고정값(40개 · +5279 −14)과 같고, 읽기 오류가 없다.
  it("합계·오류 없음", () => {
    expect(m.totals.files).toBe(40);
    expect(m.totals.add).toBe(5279);
    expect(m.totals.del).toBe(14);
    expect(m.files).toHaveLength(40);
    expect(m.errors).toEqual([]);
  });

  // 존재 이유: 분류 규칙의 실제 결과 — 새 기능 구간은 mods/factory-review 하나, 요약 문장은 totals 로 조합된 값.
  it("feature 구간·요약·그룹", () => {
    expect(m.totals.featureDirs).toBe(1);
    expect(new Set(m.files.filter((x) => x.kind === "feature").map((x) => x.featureDir))).toEqual(new Set(["mods/factory-review"]));
    expect(m.summary).toBe(`파일 40개 변경 · 새 기능 1개 추가, 기존 코드 ${m.totals.modified}곳 수정`);
    expect(m.groups[0]).toMatchObject({ id: "feature", featureDir: "mods/factory-review" });
    expect(m.groups.map((g) => g.id)).toEqual(["feature", "modified", "added", "test"]);
    expect(m.groups.reduce((n, g) => n + g.files.length, 0)).toBe(40);
  });

  // 존재 이유: 읽는 순서 — main.js 는 자신이 import 하는 변경 파일보다 뒤, 짝 테스트는 줄 수가 큰 쪽(evidence.js ↔ review-evidence).
  it("읽는 순서·테스트 짝", () => {
    const o = order(m.reading);
    for (const e of m.modules.edges) expect(o.indexOf(e.to)).toBeLessThan(o.indexOf(e.from));
    expect(o.indexOf("mods/factory-review/main.js")).toBeGreaterThan(o.indexOf("mods/factory-review/providers.js"));
    expect(o.indexOf("mods/factory-review/main.js")).toBeGreaterThan(o.indexOf("mods/factory-review/view.js"));
    /** @param {string} p */
    const item = (p) => m.reading.find((x) => x.path === p);
    expect(item("mods/factory-review/evidence.js")?.test).toBe("tests/review-evidence.test.mjs");
    expect(item("mods/factory-review/providers.js")?.test).toBe("tests/review-providers.test.mjs");
    expect(item("mods/factory-review/main.js")).toMatchObject({ test: null, untested: true });
    expect(m.modules.externals).toContain("herdr");
    expect(m.modules.externals).toContain("gpui-kit");
  });
});

describe("property(시드 고정): buildChangeModel", () => {
  const DIRS = ["mods/a", "mods/b", "src", "tests", "docs", "tests/fixtures", "x"];
  const EXTS = [".js", ".mjs", ".md", ".json", ".test.mjs", ".svg"];
  const STATUS = ["A", "M", "D", "R"];

  // 존재 이유: 임의 파일·임의 import 그래프(순환·읽기 실패 포함)에서 예외 없음, reading 집합·순서·totals 불변식이 성립한다.
  it("불변식", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed);
      const n = Math.floor(r() * 14);
      const paths = [...new Set(Array.from({ length: n }, () => `${DIRS[Math.floor(r() * DIRS.length)]}/f${Math.floor(r() * 8)}${EXTS[Math.floor(r() * EXTS.length)]}`))];
      const numstat = paths.map((p) => `${Math.floor(r() * 50)}\t${Math.floor(r() * 50)}\t${p}`).join("\n");
      const nameStatus = paths.filter(() => r() < 0.8).map((p) => `${STATUS[Math.floor(r() * 4)]}\t${p}`).join("\n");
      /** @type {Record<string, string>} */
      const src = {};
      for (const p of paths) {
        const lines = [];
        for (const t of paths) if (r() < 0.25) lines.push(`import "${r() < 0.9 ? "./" + t.split("/").pop() : "../" + t}";`);
        if (r() < 0.3) lines.push(`import "herdr";`);
        src[p] = lines.join("\n");
      }
      const readFile = (/** @type {string} */ p) => {
        const x = r();
        if (x < 0.1) throw new Error("boom");
        if (x < 0.2) return null;
        return src[p] ?? null;
      };
      const m = buildChangeModel({ base: "b", head: "h", numstat, nameStatus, readFile });
      expect(m.totals.files).toBe(m.files.length);
      const nodes = new Set(m.modules.nodes.map((x) => x.path));
      const expected = new Set([...nodes, ...m.files.filter((x) => x.kind === "modified" && !nodes.has(x.path)).map((x) => x.path)]);
      const got = order(m.reading);
      expect(new Set(got).size).toBe(got.length);
      expect(new Set(got)).toEqual(expected);
      // 노드는 변경된 JS 비테스트/비데이터 소스와 같다.
      expect(nodes).toEqual(new Set(m.files.filter((x) => /\.m?js$/.test(x.path) && x.kind !== "test" && x.kind !== "data").map((x) => x.path)));
      const cyc = new Set(m.reading.filter((x) => x.cycle).map((x) => x.path));
      for (const e of m.modules.edges) if (!cyc.has(e.from) && !cyc.has(e.to)) expect(got.indexOf(e.to)).toBeLessThan(got.indexOf(e.from));
    }
  });
});

// factory-review mod의 changes.js(PR 변경 파싱·분류·요약·그룹·flow 검증)를 앱 없이 검증한다. 입력은 모두 합성 fixture다.
import { describe, expect, it } from "vitest";
import { classify, groupFiles, parseNameStatus, parseNumstat, summarize, validateFlow } from "../mods/factory-review/changes.js";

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

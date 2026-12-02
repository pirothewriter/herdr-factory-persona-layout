// 파일 탐색기 mod의 순수 로직(`git ls-files` 출력 → 트리)을 앱 없이 검증한다.
import { describe, expect, it } from "vitest";
import { buildTree, isIgnoredEvent, kindOf, normalizePath, splitNul } from "../mods/factory-files/tree.js";

/** @typedef {import("../mods/factory-files/tree.js").Node} Node */

/** @param {Node[]} nodes @returns {Node[]} 전위 순회한 모든 노드 */
const flatten = (nodes) => nodes.flatMap((n) => [n, ...flatten(n.children ?? [])]);
/** @param {Node[]} nodes @param {Node["type"]} type */
const ofType = (nodes, type) => flatten(nodes).filter((n) => n.type === type);
/** @param {Node[]} nodes */
const brief = (nodes) => nodes.map((n) => `${n.type}:${n.name}`);
/** @param {number} n @param {string} [prefix] */
const files = (n, prefix = "") => Array.from({ length: n }, (_, i) => `${prefix}f${String(i).padStart(5, "0")}`);

describe("buildTree", () => {
  // 빈 저장소에서도 오류 없이 빈 목록이어야 한다.
  it("빈 입력은 빈 트리", () => {
    expect(buildTree([])).toEqual([]);
    expect(buildTree([""])).toEqual([]);
  });

  // UI가 그대로 쓰는 노드 모양(상대 경로, 폴더만 children)을 고정한다.
  it("노드 모양", () => {
    expect(buildTree(["a/b.md"])).toEqual([
      { type: "dir", name: "a", path: "a", children: [{ type: "file", name: "b.md", path: "a/b.md" }] },
    ]);
  });

  // 탐색기 관례: 폴더 먼저, 각 묶음은 이름순. 입력 순서에 기대지 않아야 한다.
  it("정렬: 폴더가 파일보다 먼저, 이름순(모든 깊이)", () => {
    const tree = buildTree(["z.txt", "b/y", "a.txt", "b/c/x", "b/a", "c/x"]);
    expect(brief(tree)).toEqual(["dir:b", "dir:c", "file:a.txt", "file:z.txt"]);
    expect(brief(tree[0].children ?? [])).toEqual(["dir:c", "file:a", "file:y"]);
  });

  // 대문자 이름이 앞에 몰리지 않고, 대소문자만 다른 이름도 순서가 결정적이어야 한다.
  it("정렬: 대소문자를 무시하고 같으면 코드 순", () => {
    expect(brief(buildTree(["b", "a", "C", "A"]))).toEqual(["file:A", "file:a", "file:b", "file:C"]);
  });

  // 한글·공백·점으로 시작하는 이름이 변형 없이 남아야 한다.
  it("한글·공백·점 이름 보존", () => {
    const tree = buildTree([".github/work flow.yml", "문서/설계 안.md", ".env.example"]);
    expect(flatten(tree).map((n) => n.path)).toEqual([
      ".github",
      ".github/work flow.yml",
      "문서",
      "문서/설계 안.md",
      ".env.example",
    ]);
  });

  // 객체 기본 속성과 같은 이름도 보통 파일이어야 한다.
  it("__proto__·constructor 이름", () => {
    expect(brief(buildTree(["constructor/__proto__", "toString"]))).toEqual(["dir:constructor", "file:toString"]);
    expect(ofType(buildTree(["constructor/__proto__"]), "file").map((n) => n.name)).toEqual(["__proto__"]);
  });

  // 병합 충돌 중인 파일은 git ls-files가 여러 번 내보낸다.
  it("중복 경로는 한 번만", () => {
    expect(brief(buildTree(["a", "a", "a"]))).toEqual(["file:a"]);
  });

  // 추적되지 않는 중첩 저장소는 `dir/`로 나온다. 파일로 오인하면 안 된다.
  it("`/`로 끝나는 항목은 폴더", () => {
    expect(buildTree(["sub/"])).toEqual([{ type: "dir", name: "sub", path: "sub", children: [] }]);
  });

  // 기본 폴더당 상한의 경계(500은 전부, 503은 3개 생략).
  it("상한: 폴더당 500", () => {
    expect(buildTree(files(500, "d/"))[0].children).toHaveLength(500);
    expect(ofType(buildTree(files(500, "d/")), "more")).toEqual([]);
    const children = buildTree(files(503, "d/"))[0].children ?? [];
    expect(children).toHaveLength(501);
    expect(children[499].name).toBe("f00499");
    expect(children[500]).toEqual({ type: "more", name: "3개 더 있음", path: "d", count: 3 });
  });

  // 루트도 폴더이므로 같은 상한을 받는다. 폴더와 파일을 합쳐 센다.
  it("상한: 루트와 폴더·파일 합산", () => {
    const tree = buildTree(["x", "y", "d/a", "e/a"], { perFolder: 3, total: 100, depth: 40 });
    expect(brief(tree)).toEqual(["dir:d", "dir:e", "file:x", "more:1개 더 있음"]);
    expect(tree[3]).toMatchObject({ path: "", count: 1 });
  });

  // 기본 전체 상한의 경계. more 노드는 상한에 세지 않는다.
  it("상한: 전체 5,000", () => {
    const paths = Array.from({ length: 10 }, (_, i) => files(499, `d${i}/`)).flat();
    const exact = buildTree(paths);
    expect(flatten(exact)).toHaveLength(5000);
    expect(ofType(exact, "more")).toEqual([]);
    const over = buildTree([...paths, "d9/zzz"]);
    expect(flatten(over).filter((n) => n.type !== "more")).toHaveLength(5000);
    expect(ofType(over, "more")).toEqual([{ type: "more", name: "1개 더 있음", path: "d9", count: 1 }]);
  });

  // 앞쪽의 큰 폴더가 전체 상한을 다 써서 최상위 항목이 사라지면 안 된다.
  it("상한: 전체 상한은 얕은 항목부터 채운다", () => {
    const tree = buildTree(["a/1", "a/2", "a/3", "b/1", "z"], { perFolder: 10, total: 4, depth: 40 });
    expect(brief(tree)).toEqual(["dir:a", "dir:b", "file:z"]);
    expect(brief(tree[0].children ?? [])).toEqual(["file:1", "more:2개 더 있음"]);
    expect(brief(tree[1].children ?? [])).toEqual(["more:1개 더 있음"]);
  });

  // 깊이 우선 구현은 `a/x`가 상한을 먼저 써서 형제 폴더 `b`의 파일이 more로 밀린다.
  it("상한: 전체 상한은 하위 폴더보다 형제 폴더를 먼저 채운다", () => {
    const tree = buildTree(["a/x/1", "a/x/2", "b/1"], { perFolder: 10, total: 5, depth: 40 });
    expect(brief(tree[1].children ?? [])).toEqual(["file:1"]);
  });

  // more를 상한에 세는 구현은 루트의 more가 한 칸을 써서 `a`의 파일이 하나도 안 보인다.
  it("상한: more 노드는 전체 상한에 세지 않는다", () => {
    const tree = buildTree(["a/1", "a/2", "b"], { perFolder: 1, total: 2, depth: 40 });
    expect(brief(tree[0].children ?? [])).toEqual(["file:1", "more:1개 더 있음"]);
  });

  // 기본 깊이 상한의 경계(40단계까지 보이고 41단계는 생략).
  it("상한: 깊이 40", () => {
    const at = buildTree([[...Array(39).fill("d"), "f"].join("/")]);
    expect(ofType(at, "file")).toHaveLength(1);
    expect(ofType(at, "more")).toEqual([]);
    const over = buildTree([[...Array(40).fill("d"), "f"].join("/")]);
    expect(ofType(over, "file")).toEqual([]);
    expect(ofType(over, "dir")).toHaveLength(40);
    expect(ofType(over, "more")).toEqual([
      { type: "more", name: "1개 더 있음", path: Array(40).fill("d").join("/"), count: 1 },
    ]);
  });
});

describe("kindOf", () => {
  // 마지막 확장자만 본다. 부분 문자열 일치로 md 렌더를 시도하면 안 된다.
  it("확장자 경계", () => {
    for (const p of ["a.md.bak", "md", "html", ".md", ".html", "docs/.markdown", "a.mdx", "a.md/b", "x.md/README", "a.", ""]) {
      expect(kindOf(p), p).toBe("other");
    }
  });

  // 역슬래시도 구분자다. 마지막 구분자 뒤의 이름만 보고 확장자를 정한다.
  it("역슬래시 경로", () => {
    expect(kindOf("a.md\\b")).toBe("other");
    expect(kindOf("x\\.md")).toBe("other");
  });

  // 대문자 확장자와 긴 형태도 같은 종류다.
  it("대소문자·종류", () => {
    for (const p of ["a.md", "A.MD", "a.markdown", "a.MarkDown", ".notes.md", "문서/설계 안.md", "a.bak.md"]) {
      expect(kindOf(p), p).toBe("md");
    }
    for (const p of ["a.html", "a.HTM", "d/a.Html"]) expect(kindOf(p), p).toBe("html");
    expect(kindOf("a.txt")).toBe("other");
  });
});

describe("splitNul", () => {
  // `git ls-files -z`는 항목마다 NUL이 붙으므로 끝의 빈 요소가 파일로 보이면 안 된다.
  it("마지막 빈 요소 제거, 빈 문자열은 []", () => {
    expect(splitNul("a\0b\0")).toEqual(["a", "b"]);
    expect(splitNul("a\0b")).toEqual(["a", "b"]);
    expect(splitNul("")).toEqual([]);
    expect(splitNul("\0")).toEqual([]);
  });

  // 중간의 빈 요소는 건너뛰고, 파일 이름의 한글·공백·개행은 그대로 둔다.
  it("중간 빈 요소 건너뜀, 한글·공백 보존", () => {
    expect(splitNul("\0 앞 공백\0\0설계 안.md \0a\nb\0")).toEqual([" 앞 공백", "설계 안.md ", "a\nb"]);
  });
});

describe("normalizePath", () => {
  // 앱·git·watchFolder가 주는 서로 다른 표기를 한 형태로 비교하기 위한 규칙.
  it("구분자와 드라이브 문자", () => {
    expect(normalizePath("C:\\a\\b")).toBe("c:/a/b");
    expect(normalizePath("c:/a/b")).toBe("c:/a/b");
    expect(normalizePath("C:\\Dir\\File.MD")).toBe("c:/Dir/File.MD");
    expect(normalizePath("a\\b c/한글")).toBe("a/b c/한글");
    expect(normalizePath("/Home/A")).toBe("/Home/A");
    expect(normalizePath("")).toBe("");
  });

  // watchFolder가 돌려주는 확장 길이 접두를 제거해야 목록 경로와 일치한다.
  it("`\\\\?\\` 접두 제거", () => {
    expect(normalizePath("\\\\?\\C:\\a\\b")).toBe("c:/a/b");
    expect(normalizePath("//?/D:/a")).toBe("d:/a");
    expect(normalizePath("\\\\?\\c:\\a")).toBe("c:/a");
    expect(normalizePath("\\\\?\\C:\\")).toBe("c:/");
  });

  // 드라이브 문자가 없는 접두는 범위 밖(미시험 경로)이라 구분자만 바꾼다.
  it("`\\\\?\\UNC\\`는 구분자만 통일", () => {
    expect(normalizePath("\\\\?\\UNC\\Srv\\share\\")).toBe("//?/UNC/Srv/share/");
    expect(normalizePath("\\\\Srv\\share")).toBe("//Srv/share");
  });

  // 끝 구분자는 비교를 깨뜨리지만 루트는 루트로 남아야 한다.
  it("끝의 `/` 제거, 루트 유지", () => {
    expect(normalizePath("C:\\a\\")).toBe("c:/a");
    expect(normalizePath("a//")).toBe("a");
    expect(normalizePath("C:\\")).toBe("c:/");
    expect(normalizePath("c:///")).toBe("c:/");
    expect(normalizePath("C:")).toBe("c:");
    expect(normalizePath("/")).toBe("/");
  });

  // watch 이벤트 필터는 세그먼트 이름으로 판정하므로 점·밑줄 폴더 이름이 정규화로 바뀌면 안 된다.
  it("점·밑줄 폴더 세그먼트 보존", () => {
    expect(normalizePath("\\\\?\\C:\\repo\\.git\\index")).toBe("c:/repo/.git/index");
    expect(normalizePath("\\\\?\\C:\\repo\\.github\\x.yml")).toBe("c:/repo/.github/x.yml");
    expect(normalizePath("C:\\repo\\node_modules\\x\\")).toBe("c:/repo/node_modules/x");
  });
});

describe("isIgnoredEvent", () => {
  // git 내부 파일과 의존성 폴더의 변경은 목록을 다시 읽을 이유가 아니다.
  it("무시 대상", () => {
    for (const p of [
      "c:/repo/.git/index",
      "c:/repo/.git",
      "c:/repo/node_modules/x/y.js",
      "c:/repo/node_modules",
      "c:/repo/pkg/node_modules/x.js",
      ".git/HEAD",
      "node_modules/x",
    ]) {
      expect(isIgnoredEvent(p), p).toBe(true);
    }
  });

  // 이름의 일부만 같은 항목을 무시하면 실제 변경이 화면에 반영되지 않는다.
  it("오탐 방지", () => {
    for (const p of [
      "c:/repo/.github/x.yml",
      "c:/repo/doc/.git-notes.md",
      "c:/repo/.gitignore",
      "c:/repo/my.git/a",
      "c:/repo/src/node_modules_backup/a.js",
      "c:/repo/src/my_node_modules/a.js",
      "c:/repo/git/index",
      "c:/repo/a.js",
      "",
    ]) {
      expect(isIgnoredEvent(p), p).toBe(false);
    }
  });

  // watchFolder는 `\\?\C:\…` 형태를 돌려주므로 정규화 전 입력도 같은 판정이어야 한다.
  it("정규화 전 입력", () => {
    expect(isIgnoredEvent("\\\\?\\C:\\repo\\.git\\index")).toBe(true);
    expect(isIgnoredEvent("\\\\?\\C:\\repo\\node_modules\\x\\y.js")).toBe(true);
    expect(isIgnoredEvent("C:\\repo\\.git\\")).toBe(true);
    expect(isIgnoredEvent("\\\\?\\UNC\\srv\\share\\.git\\index")).toBe(true);
    expect(isIgnoredEvent("\\\\?\\C:\\repo\\.github\\x.yml")).toBe(false);
    expect(isIgnoredEvent("C:\\repo\\src\\node_modules_backup\\a.js")).toBe(false);
  });
});

// 예시로 놓친 조합을 찾는 property. FACTORY_SEED가 같으면 같은 입력을 만든다.
describe("property", () => {
  const SEED = Number(process.env.FACTORY_SEED ?? 1);
  const RUNS = 500;

  /** @param {number} seed @returns {(n: number) => number} 0 이상 n 미만 정수(mulberry32) */
  const rng = (seed) => {
    let a = seed >>> 0;
    return (n) => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
    };
  };
  /** @param {(n: number) => number} rand @param {string[]} parts @param {number} max */
  const word = (rand, parts, max) => Array.from({ length: rand(max + 1) }, () => parts[rand(parts.length)]).join("");
  /** @param {(n: number) => number} rand 서로 다른 상대 경로(폴더가 자주 겹치게 작은 이름 집합) */
  const relPaths = (rand) => {
    const names = ["a", "B", "b", ".c", "한 글", "d.md"];
    const paths = Array.from({ length: rand(30) }, () =>
      Array.from({ length: 1 + rand(4) }, () => names[rand(names.length)]).join("/"),
    );
    return [...new Set(paths)];
  };

  it("normalizePath는 멱등", () => {
    const rand = rng(SEED);
    const parts = ["\\", "/", "?", ":", "C", "d", "UNC", " ", "한", ".", "\\\\?\\", "C:"];
    for (let i = 0; i < RUNS; i++) {
      const input = word(rand, parts, 8);
      const once = normalizePath(input);
      expect(normalizePath(once), `seed=${SEED} input=${JSON.stringify(input)}`).toBe(once);
    }
  });

  it("buildTree의 파일 노드는 입력 경로와 일치(상한 미만)", () => {
    const rand = rng(SEED + 1);
    for (let i = 0; i < RUNS; i++) {
      const paths = relPaths(rand);
      const got = ofType(buildTree(paths), "file").map((n) => n.path);
      expect(got.sort(), `seed=${SEED} paths=${JSON.stringify(paths)}`).toEqual([...paths].sort());
    }
  });

  it("buildTree의 모든 폴더는 폴더 먼저·이름순", () => {
    const rand = rng(SEED + 2);
    /** @param {Node} x @param {Node} y */
    const order = (x, y) => {
      if (x.type !== y.type) return x.type === "dir" ? -1 : 1;
      const [p, q] = [x.name.toLowerCase(), y.name.toLowerCase()];
      if (p !== q) return p < q ? -1 : 1;
      return x.name < y.name ? -1 : x.name > y.name ? 1 : 0;
    };
    for (let i = 0; i < RUNS; i++) {
      const paths = relPaths(rand);
      const tree = buildTree(paths);
      for (const children of [tree, ...ofType(tree, "dir").map((n) => n.children ?? [])]) {
        expect(children, `seed=${SEED} paths=${JSON.stringify(paths)}`).toEqual([...children].sort(order));
      }
    }
  });

  it("splitNul은 join의 역연산", () => {
    const rand = rng(SEED + 3);
    const parts = ["a", " ", "한", "\n", "/", "\\", "."];
    for (let i = 0; i < RUNS; i++) {
      const items = Array.from({ length: rand(8) }, () => "x" + word(rand, parts, 6));
      expect(splitNul(items.join("\0") + "\0"), `seed=${SEED} items=${JSON.stringify(items)}`).toEqual(items);
    }
  });

  it("isIgnoredEvent는 정규화 전후 같은 결과이고 세그먼트 일치와 같다", () => {
    const rand = rng(SEED + 4);
    const names = ["a", ".git", "node_modules", ".github", ".git-notes.md", "my.git", "node_modules_backup", "한 글"];
    const prefixes = ["", "C:\\", "c:/", "\\\\?\\C:\\", "//?/D:/", "\\\\?\\UNC\\srv\\", "/"];
    for (let i = 0; i < RUNS; i++) {
      const parts = Array.from({ length: 1 + rand(4) }, () => names[rand(names.length)]);
      const joined = parts.reduce((acc, part) => acc + ["/", "\\"][rand(2)] + part);
      const input = prefixes[rand(prefixes.length)] + joined + ["", "/", "\\"][rand(3)];
      const message = `seed=${SEED} input=${JSON.stringify(input)}`;
      const expected = parts.includes(".git") || parts.includes("node_modules");
      expect(isIgnoredEvent(input), message).toBe(expected);
      expect(isIgnoredEvent(normalizePath(input)), message).toBe(expected);
    }
  });
});

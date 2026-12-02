// factory-files의 화면 판정 로직. main.js는 앱 안에서만 실행되므로 틀리기 쉬운 판정은 여기서 검사합니다.
import { describe, expect, it } from "vitest";
import {
  BROWSER_MISSING,
  BROWSER_REJECTED,
  NOT_REPO,
  absolutePath,
  assetsAvailable,
  isCalm,
  browserPath,
  followRoot,
  hexColor,
  isRemoteSpace,
  errorWatchDir,
  keepsTree,
  listError,
  needsReload,
  openHtml,
  relativePath,
  rowId,
  startArgs,
  titleLetters,
  visibleRows,
} from "../mods/factory-files/browse.js";
import { buildTree, isIgnoredEvent } from "../mods/factory-files/tree.js";

describe("followRoot", () => {
  // 고정 root가 있는데 포커스를 따라가면 layout에서 지정한 폴더가 무시됩니다.
  it("고정 root가 있으면 포커스와 무관하게 그 폴더", () => {
    expect(followRoot("c:/fixed", "c:/focus", "c:/prev", "c:/home")).toBe("c:/fixed");
  });
  // 포커스가 옮겨가면 탐색기도 옮겨가야 합니다.
  it("고정 root가 없으면 포커스 cwd", () => {
    expect(followRoot(undefined, "c:/focus", "c:/prev", "c:/home")).toBe("c:/focus");
  });
  // mod pane 등으로 cwd가 null이 될 때 home으로 튀면 보던 트리를 잃습니다.
  it("cwd가 null·undefined·빈 문자열이면 직전 폴더를 유지", () => {
    for (const cwd of [null, undefined, ""]) {
      expect(followRoot(undefined, cwd, "c:/prev", "c:/home")).toBe("c:/prev");
    }
  });
  // 처음부터 포커스가 없을 때만 home을 씁니다.
  it("직전 폴더도 없으면 home", () => {
    expect(followRoot(undefined, null, null, "c:/home")).toBe("c:/home");
  });
  // props.root에 문자열이 아닌 값을 넣어도 exec의 cwd로 넘어가면 안 됩니다.
  it("문자열이 아니거나 빈 고정 root는 무시", () => {
    for (const fixed of [3, true, {}, ""]) {
      expect(followRoot(fixed, "c:/focus", null, "c:/home")).toBe("c:/focus");
    }
  });
});

describe("isRemoteSpace", () => {
  const spaces = [
    { id: "local", machine: null, active: false },
    { id: "far", machine: "box", active: true },
  ];
  // 원격 space에서 로컬 git을 돌리면 엉뚱한 폴더를 보여줍니다.
  it("현재 space에 machine 문자열이 있으면 원격", () => {
    expect(isRemoteSpace(spaces, "far")).toBe(true);
  });
  // 활성 space가 원격이어도 포커스된 space가 로컬이면 로컬입니다.
  it("space id가 주어지면 활성 여부보다 우선", () => {
    expect(isRemoteSpace(spaces, "local")).toBe(false);
  });
  // focused()가 null일 때 원격 space를 로컬로 보면 안 됩니다.
  it("id가 없거나 찾지 못하면 활성 space로 판정", () => {
    expect(isRemoteSpace(spaces, undefined)).toBe(true);
    expect(isRemoteSpace(spaces, "gone")).toBe(true);
  });
  // 활성 space가 목록 앞에 있을 때 "id 일치 또는 활성"으로 찾으면 포커스한 로컬 space가 원격이 됩니다.
  it("활성 원격 space가 앞에 있어도 id가 일치하는 로컬 space", () => {
    const reversed = [
      { id: "far", machine: "box", active: true },
      { id: "local", machine: null },
    ];
    expect(isRemoteSpace(reversed, "local")).toBe(false);
  });
  // space가 하나도 없는 초기 상태에서 "원격" 안내가 뜨면 안 됩니다.
  it("space가 없거나 machine 필드가 없으면 로컬", () => {
    expect(isRemoteSpace([], "x")).toBe(false);
    expect(isRemoteSpace([{ id: "a", active: true }], "a")).toBe(false);
  });
});

describe("absolutePath", () => {
  // shared에 저장하는 경로는 뷰어가 그대로 읽으므로 구분자와 드라이브 표기가 정규화돼야 합니다.
  it("root와 상대 경로를 정규화해 잇기", () => {
    expect(absolutePath("C:\\work\\repo", "doc/한글 파일.md")).toBe("c:/work/repo/doc/한글 파일.md");
    expect(absolutePath("c:/work/repo/", "a.md")).toBe("c:/work/repo/a.md");
  });
  // 드라이브 루트·`/` 저장소에서 `//`가 생기면 안 됩니다.
  it("루트 폴더에서는 슬래시를 겹치지 않음", () => {
    expect(absolutePath("C:/", "a.md")).toBe("c:/a.md");
    expect(absolutePath("/", "a.md")).toBe("/a.md");
  });
});

describe("browserPath", () => {
  // cmd start에는 역슬래시 경로를 넘깁니다(Phase 0 확인).
  it("html·htm은 역슬래시 경로", () => {
    expect(browserPath("c:/work/a b/보고.html")).toBe("c:\\work\\a b\\보고.html");
    expect(browserPath("c:/work/A.HTM")).toBe("c:\\work\\A.HTM");
  });
  // cmd로 임의 파일을 실행할 수 있으면 안 됩니다.
  it("html이 아니면 null", () => {
    for (const p of ["c:/a.exe", "c:/a.bat", "c:/a.md", "c:/a.html.cmd", "c:/html", "c:/.html"]) {
      expect(browserPath(p), p).toBeNull();
    }
  });
  // cmd 메타 문자는 파일 이름뿐 아니라 상위 폴더에 있어도 위험합니다.
  it("경로 어디에든 cmd가 해석하는 문자나 제어 문자가 있으면 null", () => {
    // ; , = 는 인용 없는 경로를 잘라 앞부분의 다른 파일을 실행하게 합니다.
    const punctuation = ["&", "^", "%", "!", '"', ";", ",", "=", "|", "<", ">"];
    const control = ["\x00", "\t", "\n", "\r", "\x1f"];
    const rejected = [...punctuation, ...control];
    for (const ch of rejected) {
      expect(browserPath(`c:/work/a${ch}b.html`), ch).toBeNull();
      expect(browserPath(`c:/work${ch}/a.html`), ch).toBeNull();
    }
  });
  // 허용 목록 방식: 흔한 문서 이름(한글·분해형 한글·숫자·ASCII 공백·_-.)은 열 수 있어야 합니다.
  it("글자·결합 문자·숫자·ASCII 공백·_-. 는 허용", () => {
    expect(browserPath("c:/work 1/보고 서_최종-v1.2.html")).toBe("c:\\work 1\\보고 서_최종-v1.2.html");
    expect(browserPath("D:/\u1112\u1161\u11ab/cafe\u0301.htm")).toBe("D:\\\u1112\u1161\u11ab\\cafe\u0301.htm");
    expect(browserPath("c:\\a\\b.html")).toBe("c:\\a\\b.html");
  });
  // 거부 목록은 두 번 새었습니다. cmd는 비ASCII 공백에서도 경로를 자르므로 허용하지 않은 문자는 모두 거부합니다.
  it("허용 목록 밖의 문자는 파일·폴더 이름 어디에 있어도 null", () => {
    const spaces = ["\u00a0", "\u3000", "\u0085", "\u2003", "\u2028", "\ufeff", "\v", "\f"];
    const marks = ["(", ")", ";", "'", "`", "~", "@", "#", "$", "+", "[", "]", "{", "}", ":", "\u00b7", "\u2019"];
    for (const ch of [...spaces, ...marks]) {
      const code = `U+${ch.charCodeAt(0).toString(16)}`;
      expect(browserPath(`c:/work/a${ch}b.html`), code).toBeNull();
      expect(browserPath(`c:/work${ch}/a.html`), code).toBeNull();
      expect(browserPath(`c:/work/a.html${ch}`), code).toBeNull();
    }
  });
  // UNC나 상대 경로는 어느 파일이 실행될지 이 검사로 정할 수 없습니다.
  it("드라이브 문자로 시작하지 않으면 null", () => {
    for (const p of [
      "//server/share/a.html",
      "\\\\server\\share\\a.html",
      "a.html",
      "doc/a.html",
      "/home/a.html",
      "c:a.html",
      "1:/a.html",
      "ab:/a.html",
    ]) {
      expect(browserPath(p), p).toBeNull();
    }
  });
  // 거부 이유를 알 수 없으면 사용자가 파일 이름을 고칠 수 없습니다.
  it("거부 안내 문구가 허용되는 것을 알려 줌", () => {
    for (const word of ["드라이브", "글자", "숫자", "공백", "_", "-", "."]) {
      expect(String(BROWSER_REJECTED), word).toContain(word);
    }
  });
});

describe("startArgs", () => {
  // start는 첫 따옴표 인자를 창 제목으로 읽습니다. 빈 제목이 빠지면 공백 있는 경로가 제목이 되어 열리지 않습니다.
  it("빈 제목 인자 뒤에 경로를 그대로 넘김", () => {
    expect(startArgs("c:\\work 1\\보고 서.html")).toEqual(["/c", "start", "", "c:\\work 1\\보고 서.html"]);
  });
});

describe("openHtml", () => {
  /**
   * @param {{ read?: (path: string) => Promise<string | null>, code?: number, current?: () => boolean }} [options]
   */
  const fake = ({ read = async () => "<p>", code = 0, current = () => true } = {}) => {
    /** @type {string[]} */
    const reads = [];
    /** @type {string[]} */
    const starts = [];
    return {
      reads,
      starts,
      deps: {
        /** @param {string} path */
        read: (path) => {
          reads.push(path);
          return read(path);
        },
        /** @param {string} target */
        start: async (target) => {
          starts.push(target);
          return { code };
        },
        current,
      },
    };
  };

  // 있는 파일은 cmd에 역슬래시 경로로 넘깁니다. 빈 파일도 있는 파일입니다.
  it("파일이 있으면 열고 안내 없음", async () => {
    for (const text of ["<p>", ""]) {
      const f = fake({ read: async () => text });
      expect(await openHtml("c:/a/y.html", f.deps)).toBeNull();
      expect(f.reads).toEqual(["c:/a/y.html"]);
      expect(f.starts).toEqual(["c:\\a\\y.html"]);
    }
  });
  // y.html이 없으면 cmd가 y.html.cmd를 실행할 수 있습니다.
  it("파일이 없으면 열지 않음", async () => {
    const f = fake({ read: async () => null });
    expect(await openHtml("c:/a/y.html", f.deps)).toBe(BROWSER_MISSING);
    expect(f.starts).toEqual([]);
  });
  // readTextFile은 큰 파일에서 reject하지만 파일은 있습니다.
  it("1 MiB 초과 reject는 있는 파일", async () => {
    const f = fake({
      read: async () => {
        throw new Error("'herdr.readTextFile': Text file exceeds 1 MiB");
      },
    });
    expect(await openHtml("c:/a/y.html", f.deps)).toBeNull();
    expect(f.starts).toEqual(["c:\\a\\y.html"]);
  });
  // 존재를 확인하지 못한 오류에서는 열지 않습니다.
  it("그 밖의 읽기 오류는 열지 않고 오류를 알림", async () => {
    const f = fake({
      read: async () => {
        throw new Error("access denied");
      },
    });
    expect(await openHtml("c:/a/y.html", f.deps)).toContain("access denied");
    expect(f.starts).toEqual([]);
  });
  // 거부한 경로는 읽지도 열지도 않습니다.
  it("허용되지 않는 경로는 읽기 없이 거부 안내", async () => {
    const f = fake();
    expect(await openHtml("c:/a(1)/y.html", f.deps)).toBe(BROWSER_REJECTED);
    expect(f.reads).toEqual([]);
    expect(f.starts).toEqual([]);
  });
  // 존재 확인을 기다리는 사이 다른 항목을 눌렀으면 늦게 온 응답으로 브라우저를 열면 안 됩니다.
  it("확인 중에 낡은 요청이 되면 열지 않음", async () => {
    let latest = true;
    const f = fake({
      read: async () => {
        latest = false;
        return "<p>";
      },
      current: () => latest,
    });
    expect(await openHtml("c:/a/y.html", f.deps)).toBeNull();
    expect(f.starts).toEqual([]);
  });
  // 실패를 삼키면 클릭이 아무 일도 하지 않은 것처럼 보입니다.
  it("0이 아닌 종료 코드와 시작 실패를 알림", async () => {
    expect(await openHtml("c:/a/y.html", fake({ code: 1 }).deps)).toContain("종료 코드 1");
    const deps = {
      ...fake().deps,
      start: async () => {
        throw new Error("cannot start cmd");
      },
    };
    expect(await openHtml("c:/a/y.html", deps)).toContain("cannot start cmd");
  });
});

describe("listError", () => {
  // 비-git 폴더는 오류 원문 대신 안내 문장을 보여줍니다.
  it("git 저장소가 아니라는 stderr", () => {
    expect(listError("fatal: not a git repository (or any of the parent directories): .git\n", 128)).toBe(
      "git 저장소가 아닙니다",
    );
  });
  // 128은 dubious ownership 등에도 쓰이므로 코드만으로 "저장소 아님"이라 하면 원인이 가려집니다.
  it("다른 실패는 stderr 첫 줄", () => {
    expect(listError("fatal: detected dubious ownership\nhint: ...", 128)).toBe("fatal: detected dubious ownership");
  });
  // stderr가 비어도 빈 화면이 되면 안 됩니다.
  it("stderr가 없으면 종료 코드", () => {
    expect(listError("  \n", 1)).toBe("git 실행 실패 (종료 코드 1)");
  });
});

describe("rowId", () => {
  // 같은 path의 파일·폴더·more 노드가 같은 id를 가지면 클릭 대상이 섞입니다.
  it("type이 다르면 같은 path라도 id가 다름", () => {
    const ids = [
      rowId({ type: "dir", path: "a" }),
      rowId({ type: "file", path: "a" }),
      rowId({ type: "more", path: "a" }),
    ];
    expect(new Set(ids).size).toBe(3);
  });
  // 실제 트리(같은 이름의 파일·폴더와 생략 노드)에서 id가 전부 유일해야 합니다.
  it("buildTree 결과를 모두 펼쳐도 id가 유일", () => {
    const tree = buildTree(["a", "a/b", "a/c", "a/d"], { perFolder: 2, total: 100, depth: 40 });
    const rows = visibleRows(tree, new Set(["a"]));
    expect(rows.map((r) => [r.node.type, r.node.path])).toEqual([
      ["dir", "a"],
      ["file", "a/b"],
      ["file", "a/c"],
      ["more", "a"],
      ["file", "a"],
    ]);
    expect(new Set(rows.map((r) => rowId(r.node))).size).toBe(rows.length);
  });
});

describe("visibleRows", () => {
  const tree = buildTree(["a/b/c.md", "a/d.md", "e.md"]);
  /** @param {string[]} open */
  const rows = (open) => visibleRows(tree, new Set(open)).map((r) => [r.node.path, r.depth]);

  // 접힌 폴더의 자식 행을 만들면 큰 저장소에서 수천 행이 생깁니다.
  it("접힌 폴더의 자식은 없음", () => {
    expect(rows([])).toEqual([["a", 0], ["e.md", 0]]);
  });
  // 바깥 폴더가 접혀 있으면 안쪽이 펼침 상태여도 보이면 안 됩니다.
  it("상위가 접혀 있으면 펼친 하위도 보이지 않음", () => {
    expect(rows(["a/b"])).toEqual([["a", 0], ["e.md", 0]]);
  });
  // 자식은 부모 바로 뒤에 한 단계 들여서 나와야 합니다.
  it("펼친 폴더의 자식이 부모 뒤에 깊이 +1", () => {
    expect(rows(["a", "a/b"])).toEqual([["a", 0], ["a/b", 1], ["a/b/c.md", 2], ["a/d.md", 1], ["e.md", 0]]);
  });
  // 폴더와 같은 path를 가진 more 노드는 펼침 대상이 아닙니다.
  it("more 노드는 행으로만 나옴", () => {
    const cut = buildTree(["x.md", "y.md"], { perFolder: 1, total: 100, depth: 40 });
    expect(visibleRows(cut, new Set([""])).map((r) => r.node.type)).toEqual(["file", "more"]);
  });
});

describe("hexColor", () => {
  // 색 API는 #로 시작하는 값만 받습니다.
  it("# 값은 그대로, 그 밖에는 대체 색", () => {
    expect(hexColor("#aabbcc", "#000000")).toBe("#aabbcc");
    expect(hexColor("red", "#000000")).toBe("#000000");
    expect(hexColor(undefined, "#000000")).toBe("#000000");
  });
});

describe("isIgnoredEvent에 절대 경로를 넘길 때", () => {
  // 감시 루트 위의 폴더 이름까지 판정하므로 watch는 루트 기준 상대 경로를 넘겨야 합니다.
  it("상위의 node_modules·.git 때문에도 true", () => {
    expect(isIgnoredEvent("c:/x/node_modules/pkg/a.md")).toBe(true);
    expect(isIgnoredEvent("c:/x/.git/wt/a.md")).toBe(true);
  });
});

// watchFolder가 돌려주는 경로 형태(Phase 0 확인)
const EVENT = "\\\\?\\C:\\repo";

describe("relativePath", () => {
  // 접두·구분자·드라이브 대소문자가 git 출력과 달라 문자열 비교로는 루트를 찾지 못합니다.
  it("\\\\?\\ 접두·구분자·대소문자가 달라도 루트 기준 상대 경로", () => {
    expect(relativePath("C:/repo", `${EVENT}\\src\\A.md`)).toBe("src/A.md");
    expect(relativePath("c:\\Repo\\", "C:/repo/src")).toBe("src");
    expect(relativePath("c:/", "C:\\repo")).toBe("repo");
    expect(relativePath("/", "/home/u")).toBe("home/u");
  });
  // 배치에 루트가 있으면 전체 새로고침이라 루트 자체를 구별해야 합니다.
  it("루트 자체는 빈 문자열", () => {
    expect(relativePath("C:/repo", EVENT)).toBe("");
    expect(relativePath("C:/repo/", "c:\\repo\\")).toBe("");
  });
  // 이름이 앞부분만 같은 형제 폴더를 하위로 보면 다른 저장소의 트리를 붙들게 됩니다.
  it("밖의 경로는 null", () => {
    expect(relativePath("c:/repo", "c:/repo2/a")).toBe(null);
    expect(relativePath("c:/repo/sub", "c:/repo")).toBe(null);
    expect(relativePath("c:/repo", "d:/repo/a")).toBe(null);
  });
});

describe("needsReload", () => {
  /** @param {...string} names */
  const batch = (...names) => names.map((n) => `${EVENT}\\${n}`);

  // git 내부와 의존성 폴더의 이벤트마다 다시 읽으면 화면이 계속 갱신됩니다.
  it(".git·node_modules 안의 이벤트만 있으면 false", () => {
    expect(needsReload(batch(".git\\index", "node_modules\\a\\b.js", "sub\\.git"), "C:/repo")).toBe(false);
    expect(needsReload([], "C:/repo")).toBe(false);
  });
  // 무시 대상이 섞여 있어도 실제 변경이 하나면 반영해야 합니다.
  it("하나라도 다른 파일이면 true", () => {
    expect(needsReload(batch(".git\\index", "doc\\a.md"), "C:/repo")).toBe(true);
    expect(needsReload(batch(".github\\x.yml"), "C:/repo")).toBe(true);
  });
  // 루트 위에 node_modules나 .git이 있으면 절대 경로 판정은 전부 버립니다.
  it("루트의 상위 폴더 이름은 보지 않음", () => {
    for (const root of ["C:/x/node_modules/pkg", "C:/x/.git/wt"]) {
      expect(needsReload([`\\\\?\\${root.replaceAll("/", "\\")}\\a.md`], root)).toBe(true);
    }
  });
  // 배치에 루트가 있으면 이벤트가 넘쳤다는 뜻이라 필터를 적용하지 않습니다.
  it("루트가 들어 있으면 true", () => {
    expect(needsReload([...batch(".git\\index"), EVENT], "C:/repo")).toBe(true);
  });
  // 링크 폴더처럼 경로 표기가 루트와 다르면 버리지 않고 다시 읽어야 갱신이 멈추지 않습니다.
  it("루트 밖으로 보이는 경로는 true", () => {
    expect(needsReload(["\\\\?\\D:\\real\\a.md"], "C:/repo")).toBe(true);
  });
  // git init은 .git 이벤트만 내므로 오류 상태에서는 .git을 버리면 복구되지 않습니다.
  it("오류 상태에서는 .git은 보고 node_modules만 무시", () => {
    expect(needsReload(batch(".git", ".git\\HEAD"), "C:/repo", true)).toBe(true);
    expect(needsReload(batch("node_modules\\a.js"), "C:/repo", true)).toBe(false);
  });

  // 여러 저장소를 담은 작업 폴더에서 아무 변경에나 rev-parse를 되풀이하면 안 됩니다.
  it("저장소가 아닌 상태에서는 감시 폴더의 .git 밖 이벤트를 무시", () => {
    const noise = batch(
      "a.md",
      "sub\\deep\\b.js",
      ".gitignore",
      ".github\\x.yml",
      "x.git",
      "repoA",
      "repoA\\.git",
      "repoA\\.git\\index",
      "node_modules\\p\\.git\\HEAD",
    );
    for (const path of noise) {
      expect(needsReload([path], "C:/repo", true, true), path).toBe(false);
    }
    expect(needsReload([], "C:/repo", true, true)).toBe(false);
  });
  // git init으로 복구돼야 합니다. 배치에 감시 폴더가 있으면 이벤트가 넘친 것이라 다시 시도합니다.
  it("저장소가 아닌 상태에서도 .git과 감시 폴더 자체는 다시 시도", () => {
    for (const path of [...batch(".git", ".git\\HEAD", ".git\\refs\\heads"), EVENT]) {
      expect(needsReload([path], "C:/repo", true, true), path).toBe(true);
    }
    expect(needsReload(batch("a.md", ".git\\config"), "c:\\Repo\\", true, true)).toBe(true);
  });
  // 링크 폴더는 이벤트가 실제 경로로 올 수 있어, 상대 경로를 알 수 없으면 .git이 든 경로만 봅니다.
  it("저장소가 아닌 상태의 루트 밖 경로는 .git이 있을 때만", () => {
    expect(needsReload(["\\\\?\\D:\\real\\a.md"], "C:/repo", true, true)).toBe(false);
    expect(needsReload(["\\\\?\\D:\\real\\.gitignore"], "C:/repo", true, true)).toBe(false);
    expect(needsReload(["\\\\?\\D:\\real\\.git\\HEAD"], "C:/repo", true, true)).toBe(true);
  });
  // timeout 같은 다른 오류는 원인이 풀렸는지 알 수 없어 기존처럼 일반 변경에도 다시 시도합니다.
  it("다른 오류 상태에서는 일반 파일 변경에도 다시 시도", () => {
    expect(needsReload(batch("a.md"), "C:/repo", true, false)).toBe(true);
  });
  // main.js는 이 상수로 "저장소 아님" 상태를 가려내므로 listError의 결과와 같아야 합니다.
  it("NOT_REPO는 저장소가 아닐 때의 안내 문장", () => {
    expect(NOT_REPO).toBe("git 저장소가 아닙니다");
    expect(listError("fatal: not a git repository", 128)).toBe(NOT_REPO);
  });
});

describe("keepsTree", () => {
  // 같은 저장소의 하위 폴더로 옮길 때 loading으로 바꾸면 트리가 깜빡이고 스크롤을 잃습니다.
  it("보이는 트리의 저장소 안이면 true", () => {
    expect(keepsTree("ready", "C:/repo", "C:\\repo\\src")).toBe(true);
    expect(keepsTree("ready", "C:/repo", "c:\\repo")).toBe(true);
  });
  // 다른 저장소의 트리를 남기거나, 트리가 없는 상태를 ready로 보이면 안 됩니다.
  it("저장소 밖이거나 ready가 아니면 false", () => {
    expect(keepsTree("ready", "C:/repo", "C:\\repo2")).toBe(false);
    expect(keepsTree("ready", null, "C:\\repo")).toBe(false);
    expect(keepsTree("ready", "C:/repo", null)).toBe(false);
    for (const phase of ["loading", "error", "unsupported"]) {
      expect(keepsTree(phase, "C:/repo", "C:/repo")).toBe(false);
    }
  });
});

describe("errorWatchDir", () => {
  // 오류에서 복구하려면 실패한 폴더를 봐야 합니다.
  it("일반 폴더는 그대로", () => {
    expect(errorWatchDir("C:\\Users\\u\\work", "C:\\Users\\u")).toBe("C:\\Users\\u\\work");
    expect(errorWatchDir("D:\\data", "C:\\Users\\u")).toBe("D:\\data");
  });
  // 홈·그 상위·드라이브 루트는 이벤트가 끊이지 않아 재조회가 계속 돕니다.
  it("홈, 홈의 상위, 드라이브 루트, 빈 값은 null", () => {
    for (const dir of ["c:/users/u/", "C:\\Users", "C:\\", "D:\\", "/", "", null]) {
      expect(errorWatchDir(dir, "C:\\Users\\u")).toBe(null);
    }
  });
});

describe("assetsAvailable", () => {
  const paths = ["mods/factory-files/a.svg", "mods/factory-files/b.svg"];

  // 앱은 없는 에셋을 빈칸으로 그리므로, 설정 폴더에 모두 있을 때만 글리프를 에셋으로 바꿔야 합니다.
  it("설정 폴더 아래의 파일이 모두 읽히면 true", async () => {
    /** @type {string[]} */
    const read = [];
    const ok = await assetsAvailable("C:\\Users\\u", paths, async (p) => {
      read.push(p);
      return "<svg/>";
    });
    expect(ok).toBe(true);
    expect(read).toEqual(paths.map((p) => `c:/Users/u/.config/herdr-app/${p}`));
  });

  // 하나라도 없거나 읽기가 실패하면 폴더 표시가 사라지지 않도록 글리프를 유지합니다.
  it("하나라도 없거나(null) 읽기가 reject하면 false", async () => {
    expect(await assetsAvailable("C:/u", paths, async (p) => (p.endsWith("b.svg") ? null : "<svg/>"))).toBe(false);
    expect(await assetsAvailable("C:/u", paths, async () => Promise.reject(new Error("denied")))).toBe(false);
  });
});

describe("titleLetters", () => {
  // 가운데 한 글자만 반전해야 목업의 제목 장식이 됩니다.
  it("글자마다 크기를 주고 가운데 글자만 반전", () => {
    const letters = titleLetters("FILES");
    expect(letters.map((l) => l.char).join("")).toBe("FILES");
    expect(letters.map((l) => l.inverted)).toEqual([false, false, true, false, false]);
    expect(new Set(letters.map((l) => l.size)).size).toBeGreaterThan(1);
  });

  // 30px 헤더에 들어가야 하고 읽혀야 합니다. 긴 제목에서도 크기가 undefined가 되면 안 됩니다.
  it("크기는 12~17px 안에서 반복", () => {
    for (const { size } of titleLetters("ABCDEFGHIJKL")) {
      expect(size).toBeGreaterThanOrEqual(12);
      expect(size).toBeLessThanOrEqual(17);
    }
  });
});

describe("isCalm", () => {
  // 탐색기의 선택 행 삼각 끝 장식을 끄는 스위치. true 외의 값(오타 포함)은 기본 화면을 유지해야 합니다.
  it("props.calm이 true일 때만 켜진다", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [undefined, null, {}, { calm: false }, { calm: "true" }, { calm: 1 }]) expect(isCalm(given)).toBe(false);
  });
});

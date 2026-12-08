// 뷰어의 문서 표시 보조(자르기·링크 허용·선택 읽기) 순수 로직 검사
import { describe, expect, it } from "vitest";
import { PANEL_CHILDREN, PANEL_KEY, isCalm, isOpenableLink, needsReload, normalizePath, panelCommand, panelTabs, parentDir, pickLatest, pickSelected, truncate } from "../mods/factory-viewer/doc.js";
import { normalizePath as treeNormalizePath } from "../mods/factory-files/tree.js";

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

describe("truncate", () => {
  // 한도 이하인 문서에 "잘렸습니다" 안내가 붙으면 안 된다(경계: 정확히 한도).
  it.each([
    ["", 0],
    ["", 5],
    ["abc", 4],
    ["abc", 3],
    ["a😀", 3],
  ])("한도 이하는 그대로: %j / %i", (text, limit) => {
    expect(truncate(text, limit)).toEqual({ text, truncated: false });
  });

  // 한도를 하나라도 넘으면 정확히 한도에서 자른다.
  it("초과(+1)는 한도에서 자르고 truncated", () => {
    expect(truncate("abcd", 3)).toEqual({ text: "abc", truncated: true });
    expect(truncate("a", 0)).toEqual({ text: "", truncated: true });
  });

  // 이모지 같은 서로게이트 쌍을 반으로 자르면 깨진 글자가 렌더된다.
  it("서로게이트: 쌍 중간이면 한 글자 덜 자름", () => {
    expect(truncate("ab😀cd", 3)).toEqual({ text: "ab", truncated: true });
    expect(truncate("😀", 1)).toEqual({ text: "", truncated: true });
    // 서로게이트 범위의 양 끝(U+D800, U+DBFF)
    expect(truncate("a\ud800\udc00", 2)).toEqual({ text: "a", truncated: true });
    expect(truncate("a\udbff\udfff", 2)).toEqual({ text: "a", truncated: true });
  });

  // 쌍이 온전히 들어가는 경계나 일반 문자에서는 덜 자르면 안 된다.
  it("서로게이트: 쌍 바로 뒤와 범위 밖 문자는 한도 그대로", () => {
    expect(truncate("ab😀cd", 4)).toEqual({ text: "ab😀", truncated: true });
    expect(truncate("ab😀cd", 2)).toEqual({ text: "ab", truncated: true });
    expect(truncate("a\ud7ffbc", 2)).toEqual({ text: "a\ud7ff", truncated: true });
    expect(truncate("a\ue000bc", 2)).toEqual({ text: "a\ue000", truncated: true });
    expect(truncate("한글문서", 2)).toEqual({ text: "한글", truncated: true });
  });

  // 임의 문자열·한도에서 결과가 한도를 넘지 않고 접두사이며 쌍이 깨지지 않는지 확인한다.
  it(`property: 길이 상한, 접두사, 쌍 보존 (seed ${SEED})`, () => {
    const next = rng(SEED);
    const alphabet = ["a", " ", "\n", "한", "😀", "𝄞"];
    for (let i = 0; i < 500; i++) {
      const text = Array.from({ length: next(20) }, () => alphabet[next(alphabet.length)]).join("");
      const limit = next(30);
      const result = truncate(text, limit);

      expect(result.text.length).toBeLessThanOrEqual(limit);
      expect(text.startsWith(result.text)).toBe(true);
      expect(result.truncated).toBe(text.length > limit);
      if (result.truncated) expect(result.text.length).toBeGreaterThanOrEqual(limit - 1);
      else expect(result.text).toBe(text);
      expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(result.text)).toBe(false);
    }
  });
});

describe("isOpenableLink", () => {
  // 문서 속 일반 웹 링크는 브라우저로 열 수 있어야 한다.
  it.each([
    "http://example.com",
    "https://example.com/a/b?q=1#top",
    "HTTPS://EXAMPLE.COM",
    "Http://localhost:3000/x",
    "https://127.0.0.1",
    "http://[::1]:8080/",
    "https://user@example.com/",
    "https://example.com?q=1",
    "https://example.com#top",
    "https://한글.kr/문서",
  ])("허용: %s", (url) => {
    expect(isOpenableLink(url)).toBe(true);
  });

  // 문서는 신뢰할 수 없는 입력이므로 로컬 파일·스크립트·다른 스킴·host 없는 값은 열지 않는다.
  it.each([
    "",
    "file:///c:/windows/system32/calc.exe",
    "javascript:alert(1)",
    "javascript://example.com/%0aalert(1)",
    "javascript:https://example.com",
    "httpx://example.com",
    "httpss://example.com",
    "ftp://example.com",
    "http:example.com",
    "https:/example.com",
    "//example.com",
    "example.com",
    "./a.md",
    "/abs/a.md",
    "#top",
    "http",
    "http://",
    "https://",
    "https:///path",
    "https://?q=1",
    "https://#top",
    "https://:80",
    "https://user@",
    "https://user@/path",
    "https:// example.com",
    "https://\\\\server\\share",
    " https://example.com",
    "see https://example.com",
    // userinfo·port·IPv6 자리를 느슨하게 읽거나 줄 단위로 맞추면 통과해 버리는 값
    "https:///@x",
    "https://?q=@x",
    "https://#@x",
    "https://good.com\\@evil.com",
    "https://a b@evil.com",
    "https://exa mple.com",
    "https://a\tb",
    "https://a.com:abc",
    "https://[javascript]",
    "x\nhttps://a.com",
  ])("거부: %j", (url) => {
    expect(isOpenableLink(url)).toBe(false);
  });
});

describe("pickSelected", () => {
  const entry = { path: "c:/a.md", at: 5 };

  // 현재 space의 항목만 꺼내야 다른 space의 문서가 보이지 않는다.
  it("현재 space의 항목", () => {
    const value = { a: entry, b: { path: "c:/b.md", at: 6 } };
    expect(pickSelected(value, "a")).toEqual(entry);
    expect(pickSelected(value, "b")).toEqual({ path: "c:/b.md", at: 6 });
  });

  // shared 값은 영속값이라 어떤 모양이든 올 수 있고, render에서 예외가 나면 패널이 깨진다.
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["배열", [entry]],
    ["속성이 붙은 배열", Object.assign([], { a: entry })],
    ["문자열", "a"],
    ["숫자", 1],
    ["불리언", true],
    ["빈 객체", {}],
    ["다른 space만", { b: entry }],
    ["항목이 null", { a: null }],
    ["항목이 문자열", { a: "c:/a.md" }],
    ["항목이 배열", { a: Object.assign([], entry) }],
    ["path 없음", { a: { at: 1 } }],
    ["path가 숫자", { a: { path: 1, at: 1 } }],
  ])("잘못된 입력: 값이 %s이면 null", (_name, value) => {
    expect(pickSelected(value, "a")).toBeNull();
  });

  // focused()가 null이면 space가 없다. 문자열화된 "null"·"undefined" 키를 읽으면 안 된다.
  it.each([null, undefined, ""])("잘못된 입력: space가 %j이면 null", (space) => {
    expect(pickSelected({ null: entry, undefined: entry, "": entry }, space)).toBeNull();
  });

  // 객체 원형의 속성 이름이 space id로 와도 항목으로 오인하지 않는다.
  it.each(["constructor", "toString", "__proto__"])("잘못된 입력: 원형 속성 %s는 null", (space) => {
    expect(pickSelected({}, space)).toBeNull();
  });

  // 뷰어는 path만 쓰므로 시각이 깨져도 선택은 살리되 반환 타입(number)은 지킨다.
  it("at이 숫자가 아니면 0", () => {
    expect(pickSelected({ a: { path: "c:/a.md" } }, "a")).toEqual({ path: "c:/a.md", at: 0 });
    expect(pickSelected({ a: { path: "c:/a.md", at: "5" } }, "a")).toEqual({ path: "c:/a.md", at: 0 });
  });
});

describe("pickLatest", () => {
  // 다른 space에 다녀와도 마지막으로 연 문서를 보여 줘야 하므로 space와 무관하게 at이 가장 큰 항목을 고른다.
  it("가장 최근 at", () => {
    const value = { a: { path: "c:/a.md", at: 5 }, b: { path: "c:/b.md", at: 9 }, c: { path: "c:/c.md", at: 7 } };
    expect(pickLatest(value)).toEqual({ path: "c:/b.md", at: 9 });
    expect(pickLatest({ only: { path: "c:/x.md", at: 1 } })).toEqual({ path: "c:/x.md", at: 1 });
    // 음수 시각도 비교 대상이다(0보다 작아도 유효 항목).
    expect(pickLatest({ a: { path: "c:/a.md", at: -3 }, b: { path: "c:/b.md", at: -1 } })).toEqual({ path: "c:/b.md", at: -1 });
  });

  it("비숫자 at은 0으로 본다", () => {
    expect(pickLatest({ a: { path: "c:/a.md", at: "999" }, b: { path: "c:/b.md", at: 1 } })).toEqual({ path: "c:/b.md", at: 1 });
    expect(pickLatest({ a: { path: "c:/a.md" } })).toEqual({ path: "c:/a.md", at: 0 });
    expect(pickLatest({ a: { path: "c:/a.md", at: "5" } })).toEqual({ path: "c:/a.md", at: 0 });
    expect(pickLatest({ a: { path: "c:/a.md", at: null }, b: { path: "c:/b.md", at: -1 } })).toEqual({ path: "c:/a.md", at: 0 });
  });

  it("동률이면 키 순서상 먼저인 항목", () => {
    expect(pickLatest({ a: { path: "c:/a.md", at: 3 }, b: { path: "c:/b.md", at: 3 } })).toEqual({ path: "c:/a.md", at: 3 });
    expect(pickLatest({ b: { path: "c:/b.md", at: 3 }, a: { path: "c:/a.md", at: 3 } })).toEqual({ path: "c:/b.md", at: 3 });
    // 비숫자 at(0)과 at 0도 동률이다.
    expect(pickLatest({ x: { path: "c:/x.md", at: "7" }, y: { path: "c:/y.md", at: 0 } })).toEqual({ path: "c:/x.md", at: 0 });
  });

  it("잘못된 path는 무시한다", () => {
    const value = {
      a: { path: 1, at: 100 },
      b: { at: 99 },
      c: null,
      d: "c:/d.md",
      e: Object.assign([], { path: "c:/e.md", at: 98 }),
      f: { path: "c:/f.md", at: 2 },
    };
    expect(pickLatest(value)).toEqual({ path: "c:/f.md", at: 2 });
    expect(pickLatest({ a: { path: null, at: 1 }, b: { path: ["c:/b.md"], at: 2 } })).toBeNull();
  });

  // shared 값은 영속값이라 어떤 모양이든 올 수 있고, render에서 예외가 나면 패널이 깨진다.
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["배열", [{ path: "c:/a.md", at: 1 }]],
    ["속성이 붙은 배열", Object.assign([], { a: { path: "c:/a.md", at: 1 } })],
    ["문자열", "c:/a.md"],
    ["숫자", 1],
    ["불리언", true],
    ["빈 객체", {}],
  ])("모양 불일치: 값이 %s이면 null", (_name, value) => {
    expect(pickLatest(value)).toBeNull();
  });

  // 객체 원형의 속성을 항목으로 오인하지 않는다.
  it("원형 속성은 항목이 아니다", () => {
    expect(pickLatest(Object.create({ a: { path: "c:/a.md", at: 1 } }))).toBeNull();
  });

  // 결과는 새 객체라 shared 값을 고쳐도 영향이 없다. 반환 타입(number)을 지킨다.
  it("반환값은 path와 숫자 at만 담는다", () => {
    const result = pickLatest({ a: { path: "c:/a.md", at: 4, extra: true } });
    expect(result).toStrictEqual({ path: "c:/a.md", at: 4 });
  });

  // 임의 record에서 결과가 유효 항목 중 at이 최대인 것인지 확인한다.
  it(`pickLatest property: 유효 항목 중 최대 at, 없으면 null (seed ${SEED})`, () => {
    const next = rng(SEED + 2);
    const paths = ["c:/a.md", "c:/b.md", "", "d:/한글.md"];
    /** @returns {unknown} */
    const anyPath = () => [paths[next(paths.length)], paths[next(paths.length)], 1, null, undefined, ["c:/a.md"]][next(6)];
    /** @returns {unknown} */
    const anyAt = () => [next(10), -next(10), String(next(10)), undefined, null, 1.5][next(6)];
    /** @returns {unknown} */
    const anyEntry = () => {
      const kind = next(10);
      if (kind === 0) return null;
      if (kind === 1) return "c:/a.md";
      /** @type {Record<string, unknown>} */
      const entry = {};
      if (next(8) !== 0) entry.path = anyPath();
      if (next(4) !== 0) entry.at = anyAt();
      return entry;
    };
    for (let i = 0; i < 500; i++) {
      /** @type {Record<string, unknown>} */
      const value = {};
      const count = next(6);
      for (let k = 0; k < count; k++) value[`s${next(8)}`] = anyEntry();

      const valid = Object.values(value).flatMap((entry) => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
        const { path, at } = /** @type {{path?: unknown, at?: unknown}} */ (entry);
        return typeof path === "string" ? [{ path, at: typeof at === "number" ? at : 0 }] : [];
      });
      const result = pickLatest(value);

      if (result === null) {
        expect(valid).toEqual([]);
      } else {
        expect(valid).toContainEqual(result);
        for (const entry of valid) expect(result.at).toBeGreaterThanOrEqual(entry.at);
        // 동률이면 키 순서상 먼저인 항목이다.
        expect(valid.find((entry) => entry.at === result.at)).toEqual(result);
      }
    }
  });
});

describe("normalizePath 동일성", () => {
  // mod끼리 import할 수 없어 복제한 규칙이다. 갈라지면 뷰어가 watch 이벤트를 선택 파일로 알아보지 못한다.
  it.each([
    "",
    "/",
    "a//",
    "C:",
    "C:\\",
    "c:///",
    "C:\\Dir\\File.MD",
    "D:/Dir/file.md/",
    "/Home/A",
    "a\\b c/한글",
    "\\\\?\\C:\\",
    "\\\\?\\C:\\repo\\.git\\index",
    "\\\\?\\c:\\Repo\\Doc.md",
    "//?/D:/a",
    "\\\\?\\UNC\\Srv\\share\\",
    "\\\\Srv\\share",
    "//?/",
  ])("고정 입력: %j", (input) => {
    expect(normalizePath(input)).toBe(treeNormalizePath(input));
  });

  it(`property: 임의 입력에서 같은 결과 (seed ${SEED})`, () => {
    const next = rng(SEED + 1);
    const parts = ["\\", "/", "?", ":", "C", "d", "UNC", " ", "한", ".", "A", "\\\\?\\", "C:", "//?/"];
    for (let i = 0; i < 2000; i++) {
      const input = Array.from({ length: next(9) }, () => parts[next(parts.length)]).join("");
      expect(normalizePath(input), `seed=${SEED} input=${JSON.stringify(input)}`).toBe(treeNormalizePath(input));
    }
  });
});

describe("parentDir", () => {
  // watch 대상은 선택 파일이 있는 폴더다. 드라이브·파일시스템 루트는 `/`를 잃으면 안 된다.
  it.each([
    ["c:/repo/doc/a.md", "c:/repo/doc"],
    ["c:/repo/a.md", "c:/repo"],
    ["c:/a.md", "c:/"],
    ["/a.md", "/"],
    ["/home/u/a.md", "/home/u"],
    ["//srv/share/a.md", "//srv/share"],
    ["C:\\repo\\doc\\a.md", "c:/repo/doc"],
  ])("%j → %j", (file, dir) => {
    expect(parentDir(file)).toBe(dir);
  });
});

describe("needsReload", () => {
  const file = "c:/repo/doc/a.md";

  // watchFolder는 `\\?\C:\…` 형태로 돌려주므로 정규화 없이 비교하면 갱신이 한 번도 일어나지 않는다.
  it.each([
    ["watchFolder 형태", ["\\\\?\\C:\\repo\\doc\\a.md"]],
    ["같은 표기", [file]],
    ["배치의 뒤쪽", ["c:/repo/doc/b.md", "\\\\?\\C:\\repo\\doc\\a.md"]],
    // herdr.d.ts: batch에 감시 폴더 자체가 있으면 전체를 다시 읽으라는 뜻이다.
    ["감시 폴더 자체", ["\\\\?\\C:\\repo\\doc"]],
  ])("다시 읽음: %s", (_name, paths) => {
    expect(needsReload(paths, file)).toBe(true);
  });

  // Windows watch는 하위 폴더까지 재귀 감시하므로 다른 파일 이벤트에 다시 읽으면 안 된다.
  it.each([
    ["빈 배치(cancel)", []],
    ["다른 파일", ["c:/repo/doc/b.md"]],
    ["하위 폴더의 같은 이름", ["c:/repo/doc/sub/a.md"]],
    ["상위 폴더의 같은 이름", ["c:/repo/a.md"]],
    ["이름이 접두", ["c:/repo/doc/a.md.tmp", "c:/repo/doc/a.m"]],
    ["이름이 접미", ["c:/repo/doc/aa.md"]],
    ["하위 폴더", ["c:/repo/doc/sub"]],
    ["상위 폴더", ["c:/repo"]],
  ])("무시: %s", (_name, paths) => {
    expect(needsReload(paths, file)).toBe(false);
  });

  // 드라이브 루트의 파일은 감시 폴더 표기(`c:/`)가 다른 폴더와 다르다.
  it("드라이브 루트의 파일", () => {
    expect(needsReload(["\\\\?\\C:\\a.md"], "c:/a.md")).toBe(true);
    expect(needsReload(["\\\\?\\C:\\"], "c:/a.md")).toBe(true);
    expect(needsReload(["\\\\?\\C:\\b.md"], "c:/a.md")).toBe(false);
  });

  // Windows는 대소문자를 구별하지 않아 이벤트 경로와 선택 경로의 표기가 다를 수 있다.
  it.each([
    ["파일", ["\\\\?\\C:\\repo\\doc\\spec.md"], "c:/repo/Doc/Spec.md"],
    ["선택 경로가 소문자", ["\\\\?\\C:\\Repo\\DOC\\Spec.MD"], "c:/repo/doc/spec.md"],
    ["감시 폴더 자체", ["\\\\?\\C:\\repo\\doc"], "c:/Repo/Doc/Spec.md"],
    ["드라이브 루트", ["\\\\?\\C:\\SPEC.md"], "c:/spec.md"],
  ])("대소문자만 다르면 같은 경로: %s", (_name, paths, selected) => {
    expect(needsReload(paths, selected)).toBe(true);
  });

  // 대소문자를 무시해도 다른 파일·폴더는 여전히 구별해야 한다.
  it.each([
    ["다른 파일", ["\\\\?\\C:\\repo\\doc\\SPEC2.md"]],
    ["하위 폴더의 같은 이름", ["\\\\?\\C:\\REPO\\DOC\\SUB\\SPEC.MD"]],
    ["상위 폴더", ["\\\\?\\C:\\REPO"]],
  ])("대소문자를 무시해도 다른 경로는 무시: %s", (_name, paths) => {
    expect(needsReload(paths, "c:/repo/Doc/Spec.md")).toBe(false);
  });
});

describe("isCalm", () => {
  // 뷰어의 기울어진 탭·사선 장식을 끄는 스위치. true 외의 값(오타 포함)은 기본 화면을 유지해야 합니다.
  it("props.calm이 true일 때만 켜진다", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [undefined, null, {}, { calm: false }, { calm: "true" }, { calm: 1 }]) expect(isCalm(given)).toBe(false);
  });
});

describe("panelTabs", () => {
  /** @param {string} child @param {boolean} active */
  const tab = (child, active) => ({
    label: child, id: `factory-panel-tab-${child}`, child, active, args: { stack: "panel-body", child },
  });

  // factory-review/panel.js·factory-files/selection.js와 같은 키·순서여야 한다(Task 2.4가 동일성 단언).
  it("상수: shared 키와 panel-body child 순서", () => {
    expect(PANEL_KEY).toBe("factory-panel.active");
    expect(PANEL_CHILDREN).toEqual(["viewer", "changes", "review"]);
  });

  it.each(["viewer", "changes", "review"])("세 탭을 viewer·changes·review 순서로, current(%s)만 active", (current) => {
    expect(panelTabs(current)).toEqual([
      tab("viewer", current === "viewer"),
      tab("changes", current === "changes"),
      tab("review", current === "review"),
    ]);
  });

  // 대소문자·접두·비문자열은 어느 탭과도 같지 않다.
  it.each([["VIEWER"], ["viewerx"], ["panel-viewer"], [""], ["x"], [null], [undefined], [0], [1], [{ child: "viewer" }], [["viewer"]]])(
    "알 수 없는 current(%j)면 모두 비활성",
    (current) => {
      expect(panelTabs(current)).toEqual([tab("viewer", false), tab("changes", false), tab("review", false)]);
    },
  );

  it("호출마다 새 배열·객체(호출자가 고쳐도 다음 결과에 남지 않음)", () => {
    const first = panelTabs("viewer");
    first[0].active = false;
    first[1].args.child = "review";
    expect(panelTabs("viewer")).toEqual([tab("viewer", true), tab("changes", false), tab("review", false)]);
  });
});

describe("panelCommand", () => {
  it.each([
    ["panel-viewer", "viewer"],
    ["panel-changes", "changes"],
    ["panel-review", "review"],
  ])("%s → %s", (command, child) => {
    expect(panelCommand(command)).toBe(child);
  });

  // 정확히 일치할 때만. 접두·접미·대소문자·공백이 다르면 null.
  it.each([
    ["panel-viewerx"], ["xpanel-viewer"], ["panel-"], ["panel"], [""], ["viewer"], ["changes"],
    ["PANEL-VIEWER"], ["panel-Viewer"], [" panel-viewer"], ["panel-viewer "], ["panel-viewer\n"],
    ["panel-panel-viewer"], ["focus"], [null], [undefined], [0], [1], [{}], [["panel-viewer"]],
  ])("%j → null", (command) => {
    expect(panelCommand(command)).toBeNull();
  });
});

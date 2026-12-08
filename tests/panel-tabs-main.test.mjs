// factory-panel-tabs main.js를 소스 텍스트로 고정합니다(새 파일이라 줄 전부).
// 앱 경계(shared 영속·layout.select·nextCommand 수신·클릭)는 앱에서만 효과가 보이므로 자동 oracle이 없습니다.
// 여기서는 기록과 전환의 순서·인자, 복원 가드, 탭 렌더 분기를 봅니다. 앱 동작은 사람이 확인합니다(Task 3.1).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const file = path.join(path.resolve(import.meta.dirname, ".."), "mods", "factory-panel-tabs", "main.js");
// 파일이 없을 때도 단언별로 실패 이유가 보이도록 빈 문자열로 읽습니다.
const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";

/**
 * start 줄부터 end 줄(포함)까지. start는 정확히 한 번 나와야 한다.
 * @param {string} start
 * @param {string} end
 */
function block(start, end) {
  const from = source.indexOf(start);
  expect(from, `${start} 없음`).toBeGreaterThanOrEqual(0);
  expect(source.indexOf(start, from + 1), `${start} 중복`).toBe(-1);
  const to = source.indexOf(end, from);
  expect(to, `${end} 없음`).toBeGreaterThan(from);
  return source.slice(from, to + end.length);
}

/** @param {RegExp} re 전역 정규식 */
const count = (re) => (source.match(re) ?? []).length;

/** @param {string[]} lines */
const text = (lines) => lines.join("\n");

const HEAD = text([
  "// 오른쪽 패널(panel-body) 바로 위에 늘 보이는 공통 탭 바. 어느 패널을 보든 viewer·changes·review로 오갈 수 있다.",
  "// stack의 활성 자식을 읽는 API가 없어 활성 탭은 shared에 PANEL_KEY로 기록한 값으로 정한다.",
  'import { View, div } from "gpui-kit";',
  'import { h_flex } from "gpui-base";',
  'import { checking, nextCommand, props, run, setShared, shared } from "herdr";',
  'import { PANEL_KEY, activeChild, isCalm, panelCommand, panelTabs } from "./tabs.js";',
  "",
  "// factory-viewer 헤더 탭과 같은 색. 띠와 글자를 짝으로 고정해 theme가 바뀌어도 대비가 유지된다.",
  'const BAND = "#15171b";',
  'const BAND_TEXT = "#e8e4da";',
  'const AMBER = "#d8b85a";',
  "",
  "export default class FactoryPanelTabs extends View {",
  "",
]);

const INIT = text([
  "  /**",
  '   * @param {import("gpui-shell").Props | undefined} _props',
  '   * @param {import("gpui-kit").AsyncContext} cx',
  "   */",
  "  init(_props, cx) {",
  "    // 시작할 때 한 번, 저장된 활성 탭으로 되돌렸는지(render 첫머리).",
  "    this.restored = false;",
  "    cx.spawn(async (cx) => {",
  "      for (;;) {",
  "        const child = panelCommand(await nextCommand());",
  "        if (child) {",
  "          this.selectPanel(child);",
  "          cx.notify();",
  "        }",
  "      }",
  "    });",
  "  }",
  "",
]);

const SELECT = text([
  "  /**",
  '   * 오른쪽 패널 탭을 바꾸고 활성 탭을 shared에 기록한다. 탭 클릭과 키 명령(keys.json "factory-panel-tabs.panel-<child>")이 부른다.',
  "   *",
  "   * @param {string} child layouts/factory.json panel-body의 child id",
  "   */",
  "  selectPanel(child) {",
  "    setShared(PANEL_KEY, child);",
  "    try {",
  '      run("layout.select", { stack: "panel-body", child });',
  "    } catch {",
  "      // factory layout이 아니면 panel-body가 없다. 기록만 남긴다.",
  "    }",
  "  }",
  "",
]);

const RESTORE = text([
  "  render() {",
  "    if (!checking() && !this.restored) {",
  "      this.restored = true;",
  "      const saved = shared(PANEL_KEY);",
  '      if (saved === "changes" || saved === "review") {',
  "        try {",
  '          run("layout.select", { stack: "panel-body", child: saved });',
  "        } catch {",
  "          // factory layout이 아니면 panel-body가 없다.",
  "        }",
  "      }",
  "    }",
  "",
]);

const TABS = text([
  "    // layout 기본 활성 자식이 viewer라 기록이 없으면 viewer가 활성이다. 기록이 바뀌면 setShared가 모든 mod를 다시 그린다.",
  "    const calm = isCalm(props());",
  '    return h_flex().id("factory-panel-tabs").size_full().px(12).gap(6).items_end().bg(BAND)',
  "      .when(!calm, (el) => el.border_b_3().border_color(AMBER))",
  "      .children(panelTabs(activeChild(shared(PANEL_KEY))).map((tab) => div().id(tab.id).flex_none().mb(5).px(10).py(2).text_size(11).font_bold()",
  "        .when(tab.active, (el) => el.cursor_default().bg(AMBER).text_color(BAND))",
  "        .when(!tab.active, (el) => el.cursor_pointer().bg(BAND_TEXT).text_color(BAND)",
  "          .when(!calm, (el) => el.hover((s) => s.bg(AMBER)))",
  "          .on_click(() => { this.selectPanel(tab.child); }))",
  "        .child(tab.label)));",
  "  }",
  "}",
  "",
]);

describe("factory-panel-tabs main.js", () => {
  // herdr API는 쓰는 것만, 순수 로직은 같은 폴더 tabs.js에서(mod끼리는 import할 수 없다).
  it("import와 색 상수", () => {
    expect(source.startsWith(HEAD)).toBe(true);
    expect(count(/^\s*import\b/gm)).toBe(4);
  });

  // 기록이 먼저다. select가 실패해도(다른 layout) 기록은 남고, select 뒤에 기록하면 예외 시 기록이 빠진다.
  it("selectPanel은 setShared(PANEL_KEY, child) 다음 layout.select", () => {
    expect(block("  /**\n   * 오른쪽 패널 탭을 바꾸고", "\n  }\n")).toBe(SELECT);
    expect(count(/\bsetShared\s*\(/g)).toBe(1);
    expect(count(/\bsetShared\s*\(\s*PANEL_KEY\s*,\s*child\s*\)/g)).toBe(1);
    expect(count(/\bselectPanel\s*\(/g)).toBe(3); // 정의 1 · 탭 클릭 1 · 키 명령 1
  });

  // init이 cx(AsyncContext)를 받으므로 키 명령 루프는 init에서 한 번만 띄운다.
  it("init에서 nextCommand 루프가 panelCommand로 해석해 selectPanel하고 다시 그린다", () => {
    expect(block("  /**\n   * @param {import(\"gpui-shell\").Props", "\n  }\n")).toBe(INIT);
    expect(count(/\bnextCommand\s*\(/g)).toBe(1);
    expect(count(/\bpanelCommand\s*\(/g)).toBe(1);
    expect(count(/\bcx\s*\.\s*notify\s*\(/g)).toBe(1);
    expect(count(/\bcx\s*\.\s*spawn\s*\(/g)).toBe(1);
  });

  // check 중에는 앱 layout이 없다. 매 render 복원하면 사용자가 고른 탭을 되돌려 놓는다.
  // 값이 같으므로 setShared하지 않는다. viewer는 layout 기본 활성이라 복원할 필요가 없다.
  it("복원은 render 첫머리에서 checking()·this.restored로 한 번만, changes·review만 select하고 기록하지 않는다", () => {
    expect(block("  render() {\n", "\n    }\n")).toBe(RESTORE);
    expect(count(/\bthis\s*\.\s*restored\s*=(?!=)/g)).toBe(2); // init의 false · 복원의 true
    expect(count(/\bthis\s*\.\s*restored\s*=\s*true\b/g)).toBe(1);
    expect(count(/\bthis\s*\.\s*restored\s*=\s*false\b/g)).toBe(1);
    expect(count(/\bchecking\s*\(/g)).toBe(1);
    expect(count(/\bshared\s*\(\s*PANEL_KEY\s*\)/g)).toBe(2); // 복원 1 · 탭 렌더 1
    expect(count(/\brun\s*\(\s*"layout\.select"/g)).toBe(2); // selectPanel 1 · 복원 1
    expect(count(/\brun\s*\(/g)).toBe(2);
    expect(count(/"viewer"/g)).toBe(0);
  });

  // 활성 탭은 저장값(없으면 viewer)이다. 활성 탭은 강조만 하고 클릭을 받지 않는다. calm이면 밑줄·hover 장식을 뺀다.
  it("탭 렌더는 panelTabs(activeChild(shared(PANEL_KEY)))이고 비활성 탭 클릭만 selectPanel", () => {
    expect(block("    // layout 기본 활성 자식이 viewer라", "\n}\n")).toBe(TABS);
    expect(count(/\bpanelTabs\s*\(/g)).toBe(1);
    expect(count(/\bactiveChild\s*\(/g)).toBe(1);
    expect(count(/\.\s*on_click\s*\(/g)).toBe(1);
    expect(count(/\.\s*hover\s*\(/g)).toBe(1);
    expect(count(/\bisCalm\s*\(/g)).toBe(1);
  });

  // 위 블록 밖에 다른 줄이 없다.
  it("파일 전체가 위 블록들로만 이루어진다", () => {
    expect(source).toBe(HEAD + INIT + "\n" + SELECT + "\n" + RESTORE + TABS);
  });
});

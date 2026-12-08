// factory-viewer main.js render가 문서를 고르는 방식을 소스 텍스트로 고정합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없습니다. 여기서는 선택 경로와 다시 읽기 가드만 봅니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const source = fs.readFileSync(path.join(repo, "mods", "factory-viewer", "main.js"), "utf8").replace(/\r\n/g, "\n");

/** render 메서드 본문(첫 줄부터 tabs 정의 전까지) */
function renderHead() {
  const from = source.indexOf("  render(cx) {\n");
  expect(from, "render 메서드 없음").toBeGreaterThanOrEqual(0);
  const to = source.indexOf("const tabs", from);
  expect(to, "render 안 tabs 정의 없음").toBeGreaterThan(from);
  return source.slice(from, to);
}

describe("render 문서 선택", () => {
  // space가 바뀌거나 focused()가 null이어도 마지막으로 연 문서를 그대로 보여 줘야 한다.
  it("render는 space와 무관하게 마지막 문서를 고른다", () => {
    const head = renderHead();
    expect(head).toContain("const path = pickLatest(shared(SELECTED_KEY))?.path ?? null;");
    expect(source).not.toContain("pickSelected(");
    expect(source).not.toMatch(/\bpickSelected\b/);
  });

  // 같은 문서로 돌아오면 다시 읽지 않아야 인스턴스가 살아 있는 동안 스크롤이 유지된다.
  it("같은 문서면 다시 읽지 않는다(loadedPath 가드 유지)", () => {
    expect(renderHead()).toContain("if (path !== this.loadedPath) this.load(path, cx);");
  });
});

/**
 * start 줄부터 end 줄(포함)까지. 둘 다 정확히 한 번 나와야 한다.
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

// 탭 바 클릭·키 명령은 활성 탭을 shared에 기록하고 layout.select한다. 시작할 때 한 번 저장값으로 되돌린다.
// 앱 경계(shared 영속·layout.select·nextCommand 수신)는 앱에서 사람이 확인한다(Task 3.1).
describe("탭 바·selectPanel·복원·키 명령", () => {
  it("import: herdr의 setShared·nextCommand·checking, doc.js의 PANEL_KEY·panelTabs·panelCommand", () => {
    expect(source).toContain('import { checking, focused, nextCommand, props, readTextFile, run, setShared, shared, theme, watchFolder } from "herdr";\n');
    expect(source).toContain('import { PANEL_KEY, SELECTED_KEY, isCalm, isOpenableLink, needsReload, panelCommand, panelTabs, parentDir, pickLatest, truncate } from "./doc.js";\n');
    expect(source).not.toMatch(/\bheaderButtons\b/);
  });

  // 기록이 먼저다. select가 실패해도(다른 layout) 기록은 남고, select 뒤에 기록하면 예외 시 기록이 빠진다.
  it("selectPanel은 setShared(PANEL_KEY) 다음 layout.select", () => {
    expect(block("  selectPanel(child) {\n", "\n  }\n")).toBe([
      "  selectPanel(child) {",
      "    setShared(PANEL_KEY, child);",
      "    try {",
      '      run("layout.select", { stack: "panel-body", child });',
      "    } catch {",
      "      // factory layout이 아니면 panel-body가 없다. 기록만 남긴다.",
      "    }",
      "  }",
      "",
    ].join("\n"));
    expect(count(/\bsetShared\(/g)).toBe(1);
    expect(count(/\bselectPanel\(/g)).toBe(3); // 정의 1 · 탭 클릭 1 · 키 명령 1
  });

  // viewer가 활성이다. 활성 탭은 강조만 하고 클릭을 받지 않는다. 비활성 탭은 기존 버튼 모양.
  it("헤더는 panelTabs(\"viewer\") 3탭 바이고 비활성 탭 클릭만 selectPanel", () => {
    expect(block("    const tabs = ", "          .child(tab.label))));")).toBe([
      "    const tabs = h_flex().flex_none().h(36).px(12).gap(8).items_end().bg(BAND).border_b_3().border_color(AMBER)",
      "      .child(areaTitle(calm))",
      "      .child(div().flex_1().min_w(0))",
      "      .child(h_flex().flex_none().gap(6).items_end()",
      '        .children(panelTabs("viewer").map((tab) => div().id(tab.id).flex_none().mb(5).px(10).py(2).text_size(11).font_bold()',
      "          .when(tab.active, (el) => el.cursor_default().bg(AMBER).text_color(BAND))",
      "          .when(!tab.active, (el) => el.cursor_pointer().bg(BAND_TEXT).text_color(BAND)",
      "            .hover((s) => s.bg(AMBER))",
      "            .on_click(() => { this.selectPanel(tab.child); }))",
      "          .child(tab.label))));",
    ].join("\n"));
    expect(count(/\bpanelTabs\(/g)).toBe(1);
    expect(count(/\.on_click\(/g)).toBe(1);
  });

  // check 중에는 앱 layout이 없다. 매 render 복원하면 사용자가 고른 탭을 되돌려 놓는다.
  // 값이 같으므로 setShared하지 않는다. viewer는 layout 기본 활성이라 복원할 필요가 없다.
  it("복원은 render 첫머리에서 checking()·this.restored로 가드되고 changes·review만 select", () => {
    const restore = [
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
    ].join("\n");
    expect(renderHead().startsWith("  render(cx) {\n" + restore)).toBe(true);
    expect(source.split(restore)).toHaveLength(2);
    expect(count(/\bthis\.restored\s*=(?!=)/g)).toBe(2); // init의 false · 복원의 true
    expect(source).toContain("    this.restored = false;\n");
    expect(count(/\bshared\(PANEL_KEY\)/g)).toBe(1);
    expect(count(/\bchecking\(\)/g)).toBe(2); // watch 가드 · 복원 가드
  });

  // init이 cx(AsyncContext)를 받으므로 키 명령 루프는 init에서 한 번만 띄운다(render 대체 경로·listening 플래그 없음).
  it("init에서 nextCommand 루프가 panelCommand로 해석해 selectPanel하고 다시 그린다", () => {
    const init = block("  init(_props, cx) {\n", "\n  }\n");
    expect(init).toContain([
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
    ].join("\n"));
    expect(count(/\bnextCommand\(/g)).toBe(1);
    expect(count(/\bpanelCommand\(/g)).toBe(1);
    expect(count(/\bthis\.listening\b/g)).toBe(0);
  });
});

// factory-viewer main.js render가 문서를 고르는 방식을 소스 텍스트로 고정합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없습니다. 여기서는 선택 경로와 다시 읽기 가드만 봅니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as viewerDoc from "../mods/factory-viewer/doc.js";

const repo = path.resolve(import.meta.dirname, "..");
const source = fs.readFileSync(path.join(repo, "mods", "factory-viewer", "main.js"), "utf8").replace(/\r\n/g, "\n");
const docSource = fs.readFileSync(path.join(repo, "mods", "factory-viewer", "doc.js"), "utf8").replace(/\r\n/g, "\n");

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

// 탭 바·전환·키 명령·시작 시 복원은 공통 탭 바 mod(factory-panel-tabs)가 맡는다(Changelog 2026-12-08 17:44).
// viewer에 남아 있으면 탭 바가 둘이 되고, 키 명령·복원이 두 mod에서 겹친다.
describe("viewer에는 패널 전환 코드가 없다", () => {
  it("import: 전환에 쓰던 herdr·doc.js 이름이 없다", () => {
    expect(source).toContain('\nimport { checking, focused, props, readTextFile, shared, theme, watchFolder } from "herdr";\n');
    expect(source).toContain('\nimport { SELECTED_KEY, isCalm, isOpenableLink, needsReload, parentDir, pickLatest, truncate } from "./doc.js";\n');
  });

  it("전환·키·복원 코드 출현 0회(공백 변형 포함)", () => {
    expect(count(/\bnextCommand\b/g)).toBe(0);
    expect(count(/\bsetShared\s*\(\s*PANEL_KEY/g)).toBe(0);
    expect(count(/\bsetShared\b/g)).toBe(0);
    expect(count(/\bpanelTabs\s*\(/g)).toBe(0);
    expect(count(/\bpanelTabs\b/g)).toBe(0);
    expect(count(/\bpanelCommand\b/g)).toBe(0);
    expect(count(/layout\s*\.\s*select/g)).toBe(0);
    expect(count(/\bPANEL_KEY\b/g)).toBe(0);
    expect(count(/\bselectPanel\b/g)).toBe(0);
    expect(count(/\bthis\s*\.\s*restored\b/g)).toBe(0);
    expect(count(/\brun\s*\(/g)).toBe(0);
    expect(count(/\.on_click\s*\(/g)).toBe(0);
  });

  // checking()은 앱 검사 중 watch를 시작하지 않는 가드로 계속 쓴다.
  it("checking()은 watch 가드 한 곳에만 남는다", () => {
    expect(count(/\bchecking\s*\(\s*\)/g)).toBe(1);
    expect(source).toContain("    if (path === null || checking()) return;\n");
  });

  // 헤더는 VIEWER 영역 제목 띠만 남는다.
  it("헤더 블록 전체가 areaTitle 띠뿐이다", () => {
    expect(block("    const tabs = ", ";\n")).toBe([
      "    const tabs = h_flex().flex_none().h(36).px(12).gap(8).items_end().bg(BAND).border_b_3().border_color(AMBER)",
      "      .child(areaTitle(calm));",
      "",
    ].join("\n"));
    expect(count(/\bareaTitle\s*\(/g)).toBe(2); // 정의 1 · 헤더 1
  });

  // 패널 상수·함수는 factory-panel-tabs/tabs.js에만 있다.
  it.each([["PANEL_KEY"], ["PANEL_CHILDREN"], ["panelTabs"], ["panelCommand"]])("doc.js에 %s export·출현이 없다", (name) => {
    expect(Object.hasOwn(viewerDoc, name)).toBe(false);
    expect(docSource.match(new RegExp(`\\b${name}\\b`, "g")) ?? []).toHaveLength(0);
  });
});

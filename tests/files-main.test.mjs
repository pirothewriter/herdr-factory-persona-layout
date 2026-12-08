// factory-files main.js의 파일 클릭(select) 경로를 소스 텍스트로 고정합니다.
// shared 기록·layout.select·layout.show는 앱 안에서만 효과가 보이므로 자동 oracle이 없습니다. 여기서는 순서와 인자를 봅니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const source = fs.readFileSync(path.join(repo, "mods", "factory-files", "main.js"), "utf8").replace(/\r\n/g, "\n");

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

// 파일을 클릭하면 viewer로 전환한다(q6). 공통 탭 바는 stack의 활성 자식을 읽을 수 없어 기록값으로 활성 탭을 그리므로,
// 전환 전에 활성 탭을 viewer로 기록해야 탭 바와 다음 시작 때의 복원이 맞는다(q5). 기록이 먼저다. layout.select가 실패해도 기록은 남는다.
describe("파일 클릭(select)", () => {
  it("파일 클릭은 활성 탭을 viewer로 기록하고 전환한다", () => {
    expect(source).toContain('\nimport { PANEL_KEY, SELECTED_KEY, isSelectedRow, mergeSelected, selectedKey } from "./selection.js";\n');
    expect(block("  select(path, cx) {\n", "\n  }\n")).toBe([
      "  select(path, cx) {",
      "    const space = focused()?.space;",
      "    this.openSeq++;",
      '    this.notice = space ? null : "현재 space를 알 수 없습니다. 터미널을 한 번 클릭해 주세요";',
      "    cx.notify();",
      "    if (!space) return;",
      "    const live = spaces().map((s) => s.id);",
      "    setShared(SELECTED_KEY, mergeSelected(shared(SELECTED_KEY), space, path, Date.now(), live));",
      '    setShared(PANEL_KEY, "viewer");',
      '    run("layout.select", { stack: "panel-body", child: "viewer" });',
      '    run("layout.show", { id: "panel" });',
      "  }",
      "",
    ].join("\n"));
    expect(count(/\bsetShared\s*\(/g)).toBe(2); // 문서 선택 1 · 활성 탭 1
    expect(count(/\bsetShared\s*\(\s*PANEL_KEY\s*,\s*"viewer"\s*\)/g)).toBe(1);
    expect(count(/\bPANEL_KEY\b/g)).toBe(2); // import 1 · select 1
    expect(count(/\brun\s*\(\s*"layout\.select"/g)).toBe(1);
    expect(count(/\brun\s*\(\s*"layout\.show"/g)).toBe(1);
  });
});

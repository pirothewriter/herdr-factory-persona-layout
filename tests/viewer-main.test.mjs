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

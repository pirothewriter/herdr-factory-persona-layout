// factory-review main.js의 읽기·render 구조를 소스 텍스트로 고정합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없습니다. 여기서는 render 자식 순서, 읽는 경로, seq 가드 위치를 봅니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const source = fs.readFileSync(path.join(repo, "mods", "factory-review", "main.js"), "utf8").replace(/\r\n/g, "\n");

/**
 * `start` 로 시작하는 줄부터 `end` 까지 잘라 낸다.
 *
 * @param {string} start
 * @param {string} end
 */
function block(start, end) {
  const from = source.indexOf(start);
  expect(from, `시작 줄 없음: ${start}`).toBeGreaterThanOrEqual(0);
  const to = source.indexOf(end, from + start.length);
  expect(to, `끝 줄 없음: ${end}`).toBeGreaterThan(from);
  return source.slice(from, to + end.length);
}

/**
 * 문자열이 몇 번 나오는지 센다.
 *
 * @param {string} text
 * @param {string} needle
 */
function count(text, needle) {
  return text.split(needle).length - 1;
}

/**
 * `needles` 가 `text` 안에 이 순서대로 나오는지 인덱스로 확인한다.
 *
 * @param {string} text
 * @param {string[]} needles
 */
function expectOrder(text, needles) {
  let prev = -1;
  for (const n of needles) {
    const at = text.indexOf(n, prev + 1);
    expect(at, `순서 어긋남 또는 없음: ${n}`).toBeGreaterThan(prev);
    prev = at;
  }
}

const render = () => block("  render(cx) {\n", "\n  }\n");
const reload = () => block("  reload(cx) {\n", "\n  }\n");
const start = () => block("  start(factory, fixed, cx) {\n", "\n  }\n");
const init = () => block("  init() {\n", "\n  }\n");
/** render의 마지막 return 문(자식 조립 부분) */
const assembly = () => {
  const r = render();
  const from = r.indexOf("    return root\n      .child(header)");
  expect(from, "return root 조립 없음").toBeGreaterThanOrEqual(0);
  return r.slice(from);
};

describe("render 구조(characterization)", () => {
  it("헤더 → slugRow → list → watchFailed → factory-review-body 순서다", () => {
    const a = assembly();
    expectOrder(a, [
      ".child(header)",
      ".child(slugRow)",
      ".children(list ? [list] : [])",
      ".when(this.watchFailed,",
      'v_flex().id("factory-review-body")',
    ]);
    expect(count(source, 'id("factory-review-body")')).toBe(1);
    expect(count(a, ".child(slugRow)")).toBe(1);
    expect(count(a, ".children(list ? [list] : [])")).toBe(1);
    // 본문은 스크롤 영역이고 body(c)만 담는다
    expect(a).toContain('.child(v_flex().id("factory-review-body").flex_1().min_h(0).overflow_y_scrollbar().px(12).pt(10).pb(12)\n        .children(this.body(c)));');
  });

  it("오늘 런 로그를 읽고 seq 가드로 늦은 응답을 버린다", () => {
    const r = reload();
    expect(count(r, "readTextFile(`${factory}/logs/runs/${today}.jsonl`)")).toBe(1);
    expectOrder(r, [
      "const seq = ++this.seq;",
      "readTextFile(`${factory}/logs/runs/${today}.jsonl`)",
      "if (seq !== this.seq) return;",
      "target = slug;",
      "await loadChanges(",
      "if (seq !== this.seq || slug !== this.slug) return;",
    ]);
  });
});

describe("작업 절", () => {
  it("작업 절은 03-tasks.md를 읽어 slug 줄 아래에 그린다", () => {
    // import
    expect(source).toMatch(/import \{[^}]*\bparseTasksMd\b[^}]*\} from "\.\/tasks\.js";/);
    expect(source).toMatch(/import \{[^}]*\btaskRows\b[^}]*\} from "\.\/panel\.js";/);
    expect(source).toMatch(/import \{[^}]*\btaskSummary\b[^}]*\} from "\.\/panel\.js";/);

    // 상태: init에서 null·펼침, start에서 tasks만 null(tasksOpen 유지)
    const i = init();
    expect(count(i, "this.tasks = null;")).toBe(1);
    expect(count(i, "this.tasksOpen = true;")).toBe(1);
    const s = start();
    expect(count(s, "this.tasks = null;")).toBe(1);
    expect(s).not.toContain("this.tasksOpen");
    expect(count(source, "this.tasksOpen =")).toBe(2); // init 1 + 토글 1

    // 읽기: reload 안에서만, slug 결정(target = slug) 뒤, 첫 seq 가드 아래, slug null 분기에서 tasks = null
    const r = reload();
    const path03 = "readTextFile(`${factory}/doc/specs/${slug}/03-tasks.md`)";
    expect(count(source, "03-tasks.md`)")).toBe(1);
    expect(count(r, path03)).toBe(1);
    expect(count(source, "parseTasksMd(")).toBe(1);
    expectOrder(r, ["if (seq !== this.seq) return;", "target = slug;", "if (slug === null) {", "this.tasks = null;", "return;"]);
    const nullBranch = r.slice(r.indexOf("if (slug === null) {"), r.indexOf("}", r.indexOf("if (slug === null) {")));
    expect(nullBranch).toContain("this.tasks = null;");
    // 03-tasks.md 읽기는 slug null 분기 뒤, 그 결과 대입 전에 seq 가드가 다시 있다
    const at = r.indexOf(path03);
    expect(at).toBeGreaterThan(r.indexOf("if (slug === null) {"));
    const after = r.slice(at);
    const guard = "if (seq !== this.seq || slug !== this.slug) return;";
    const guardAt = after.indexOf(guard);
    const parseAt = after.indexOf("parseTasksMd(");
    expect(guardAt, "03-tasks.md 응답 뒤 seq·slug 가드 없음").toBeGreaterThan(0);
    expect(parseAt).toBeGreaterThan(guardAt);
    // then·catch 양쪽 모두 seq와 slug를 함께 비교한 뒤에만 tasks에 대입한다
    expect(r).toContain(
      "        try {\n" +
        "          const text = await readTextFile(`${factory}/doc/specs/${slug}/03-tasks.md`);\n" +
        `          ${guard}\n` +
        "          this.tasks = parseTasksMd(text);\n" +
        "        } catch {\n" +
        `          ${guard}\n` +
        "          this.tasks = null;\n" +
        "        }\n",
    );
    // 성공하면 parseTasksMd 결과, 실패하면 null
    expect(after).toMatch(/this\.tasks = parseTasksMd\(/);
    expect(count(r, "this.tasks = ")).toBe(3); // slug null · 성공 · 실패
    expect(count(source, "this.tasks = ")).toBe(6); // init · start · reload 3 · switchTo

    // slug를 바꾸면 이전 slug의 작업 목록을 즉시 버린다(새 03-tasks.md 읽기가 끝날 때까지 이전 목록이 보이지 않게)
    const sw = block("  switchTo(slug) {\n", "\n  }\n");
    expect(count(sw, "this.tasks = null;")).toBe(1);

    // 렌더: tasksSection 호출 1회, list 뒤·watchFailed 앞·본문 앞, 본문 스크롤 밖
    const a = assembly();
    expect(count(source, "this.tasksSection(")).toBe(1);
    expectOrder(a, [
      ".child(slugRow)",
      ".children(list ? [list] : [])",
      "this.tasksSection(",
      ".when(this.watchFailed,",
      'v_flex().id("factory-review-body")',
    ]);
    expect(this_body_free(a)).toBe(true);
    expect(a).toContain("\n      .children(list ? [list] : [])\n      .children(this.tasksSection(c, accent))\n      .when(this.watchFailed,");

    // tasksSection 메서드
    const t = block("  tasksSection(c", "\n  }\n");
    expect(t).toMatch(/if \(this\.slug === null\) return/);
    expect(count(source, '"factory-review-tasks-toggle"')).toBe(1);
    expect(t).toContain('"factory-review-tasks-toggle"');
    expect(t).toContain(".cursor_pointer()");
    expect(t).toMatch(/this\.tasksOpen = !this\.tasksOpen;\s*cx\.notify\(\);/);
    expect(t).toContain("작업 · 03-tasks.md 없음");
    expect(t).toContain("`작업 · ${taskSummary(this.tasks)}`");
    expect(count(t, "taskRows(this.tasks)")).toBe(1);
    expect(t).toContain("max_h(160)");
    expect(t).toContain("overflow_y_scrollbar()");
    expect(t).toContain("flex_1().min_w(0).truncate()");
    expect(t).toContain("w(32)");
    expect(t).toContain("실패 ");
    expect(t).toContain("▾");
    expect(t).toContain("▸");
    expect(t).toContain("c.card");
    expect(t).toContain("c.border");
    // 펼친 상태일 때만 목록을 그린다
    expect(t).toMatch(/this\.tasksOpen && /);
    expect(t).toContain(
      "const rows = this.tasksOpen && this.tasks !== null && this.tasks.length > 0 ? taskRows(this.tasks) : [];",
    );
    // 화살표: 펼침이면 ▾, 접힘이면 ▸
    expect(t).toContain('.child(this.tasksOpen ? "▾" : "▸")');
    // 상태별 색: blocked→warn, completed→dim, in_progress→accent(calm이면 c.fg), 그 밖→muted
    expect(t).toContain(
      'status === "blocked" ? c.warn : status === "completed" ? c.dim : status === "in_progress" ? accent : c.muted;',
    );
    expect(t).toContain(".text_color(tone(r.status))");
  });

  it("tasksSection 메서드 블록 전체가 기대 문자열과 같다", () => {
    // 조건·열 순서·라벨이 한 글자라도 바뀌면 실패하도록 메서드 블록 전체를 고정한다
    const expected = [
      "  tasksSection(c, accent) {",
      "    if (this.slug === null) return [];",
      "    const head = h_flex().id(\"factory-review-tasks-toggle\").flex_none().items_center().gap(8).px(12).py(5).cursor_pointer()",
      "      .bg(c.card).border_b_1().border_color(c.border).text_size(12)",
      "      .hover((s) => s.bg(c.raised))",
      "      .on_click((_e, cx) => { this.tasksOpen = !this.tasksOpen; cx.notify(); })",
      "      .child(div().flex_1().min_w(0).truncate().text_color(c.muted)",
      "        .child(this.tasks === null ? \"작업 · 03-tasks.md 없음\" : `작업 · ${taskSummary(this.tasks)}`))",
      "      .when(this.tasks !== null, (el) => el.child(div().flex_none().text_color(c.dim).child(this.tasksOpen ? \"▾\" : \"▸\")));",
      "    const rows = this.tasksOpen && this.tasks !== null && this.tasks.length > 0 ? taskRows(this.tasks) : [];",
      "    if (rows.length === 0) return [head];",
      "    const tone = (/** @type {string} */ status) =>",
      "      status === \"blocked\" ? c.warn : status === \"completed\" ? c.dim : status === \"in_progress\" ? accent : c.muted;",
      "    const list = v_flex().id(\"factory-review-tasks\").flex_none().max_h(160).overflow_y_scrollbar().py(4)",
      "      .bg(c.card).border_b_1().border_color(c.border)",
      "      .children(rows.map((r) => h_flex().id(`task-${r.id}`).flex_none().items_center().gap(8).px(12).py(2).text_size(12)",
      "        .text_color(tone(r.status))",
      "        .child(div().flex_none().w(32).child(r.id))",
      "        .child(div().flex_1().min_w(0).truncate().child(r.title))",
      "        .child(div().flex_none().child(r.failures > 0 ? `${r.label} · 실패 ${r.failures}` : r.label))));",
      "    return [head, list];",
      "  }",
      "",
    ].join("\n");
    expect(block("  tasksSection(c, accent) {\n", "\n  }\n")).toBe(expected);
  });
});

/**
 * tasksSection 호출이 본문 스크롤(factory-review-body) 자식 안에 있지 않은지 본다.
 *
 * @param {string} a
 */
function this_body_free(a) {
  const body = a.slice(a.indexOf('v_flex().id("factory-review-body")'));
  return !body.includes("tasksSection(");
}

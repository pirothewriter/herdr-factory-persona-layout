// factory-agents main.js에서 펼친 카드를 바꿔도 그대로 남아야 하는 구조를 소스 텍스트로 고정합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없습니다. 여기서는 rail(접힌 사이드바) 분기와 하위 에이전트 행,
// 클릭·호버·pin·접기의 id와 명령, 기존 에셋 키가 바뀌지 않았는지만 봅니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const source = fs.readFileSync(path.join(repo, "mods", "factory-agents", "main.js"), "utf8").replace(/\r\n/g, "\n");

/**
 * `start` 로 시작하는 줄부터 그 줄의 들여쓰기와 같은 `end` 줄까지 잘라 낸다.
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

describe("rail(collapsed) 분기", () => {
  it("펼친 카드와 별개로 번호·상태 점만 그리는 행이 그대로다", () => {
    expect(block("      if (collapsed) {\n", "\n      }\n")).toBe(`      if (collapsed) {
        return h_flex()
          .id(\`ag-\${a.address}\`)
          .h(26)
          .mx(6)
          .px(2)
          .rounded(6)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
`);
  });

  it("rail에서는 하위 트리를 펼치지 않는다", () => {
    expect(source).toContain("const subs = collapsed ? [] : this.tree(all, a.address);");
    expect(source).toContain("const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));");
    expect(source).toContain("? list.flatMap(withKids)");
  });
});

describe("하위 에이전트 행(subRow)", () => {
  it("트리 선과 프로그램 아이콘을 그리는 subRow가 그대로다", () => {
    expect(block("  subRow(t, s, shown, compact) {\n", "\n  }\n")).toBe(`  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(\`sub-\${k.address}\`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }
`);
  });

  it("icon() 함수가 남아 있다", () => {
    expect(source).toContain("function icon(p, size, color) {");
  });
});

describe("도장·시간", () => {
  it("stamp()는 stampFor·pulseFor로 문구와 점멸을 정하고 calm이거나 tail=false면 기울기 에셋을 뺀다", () => {
    const stamp = block("  stamp(a, calm, tail = true) {\n", "\n  }\n");
    expect(stamp).toContain("const { label, tone } = stampFor(a.status);");
    expect(stamp).toContain("const pulse = pulseFor(tone, calm);");
    expect(stamp).toContain(".when(!calm && tail, (el) => el.child(svg(tone === \"alert\" ? ASSETS.tip : ASSETS.slash)");
    // 기울기 에셋은 이 조건 한 곳에서만 그린다(조건 없는 svg 호출이 남으면 tail=false가 의미 없다).
    expect(stamp.match(/svg\(/g)).toHaveLength(1);
    // 점멸·테두리는 tail과 무관하게 그대로다(FB-3).
    expect(stamp).toContain("if (pulse) box = box.loop(\"opacity\", pulse);");
    expect(stamp).toContain("border_1().border_color(looks.edge)");
  });

  it("펼친 카드는 도장 뒤 기울기 장식 없이(tail=false) 도장과 경과 시간을 그린다", () => {
    expect(source).toContain(".child(this.stamp(a, calm, false))");
    expect(source.match(/this\.stamp\(/g)).toHaveLength(1);
    expect(source).toContain("duration(now - when)");
    expect(source).toContain("const calm = isCalm(props());");
  });
});

describe("클릭·호버·pin·접기", () => {
  it.each([
    ".id(`ag-${a.address}`)",
    ".id(`pin-${a.address}`)",
    ".id(`fold-${a.address}`)",
    ".id(`agent-fold-${a.address}`)",
    ".id(`sub-${k.address}`)",
  ])("id %s 가 유지된다", (id) => {
    expect(source).toContain(id);
  });

  it("카드 클릭은 pane 포커스, pin 클릭은 terminal.pin", () => {
    expect(source).toContain('.on_click(() => run("pane.focus", { pane: a.pane }))');
    expect(source).toContain('run("terminal.pin", { terminal: a.address, pinned: !isPinned });');
  });

  it("호버한 카드에만 pin을 보이고, 아니면 경과 시간을 보인다", () => {
    expect(source).toContain("if (on) this.hovered = a.address;");
    expect(source).toContain(".when(this.hovered === a.address, el => el.child(pin))");
    expect(source).toContain(".when(this.hovered !== a.address && Boolean(when), el =>");
  });

  it("접기 클릭은 전파를 멈추고 this.folded를 뒤집는다", () => {
    expect(source).toContain("this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);");
  });
});

describe("파티 카드 초상·사선 띠·초상 접기", () => {
  it("초상은 배정된 캐릭터의 portraitState(a.status) 표정을 그린다", () => {
    expect(source).toContain("const face = PORTRAITS[cast?.[a.address]] ?? PORTRAITS[PORTRAIT_IDS[0]];");
    expect(source).toContain(".child(image(face[portraitState(a.status)]).w(50).h(50).flex_none()))");
  });

  it("초상은 열린 에이전트 기준으로 유지·무작위 배정한다", () => {
    // 인스턴스에 배정을 들고 있어야 접었다 펴도 같은 캐릭터이고, 접힌 그룹·rail에서도 배정을 갱신해야 합니다.
    expect(source).toContain("this.cast = Object.create(null);");
    const line = source.split("\n").find((l) => l.includes("keepOrPickPortraits(this.cast,"));
    expect(line, "keepOrPickPortraits(this.cast, 줄 없음").toBeDefined();
    expect(line).toContain("this.cast = keepOrPickPortraits(this.cast, groups.flatMap((g) => g.members.map((a) => a.address)));");
    expect(line).not.toContain("folded");
    expect(source).toContain("const cast = collapsed ? null : this.cast;");
    expect(source).not.toContain("assignPortraits(groups");
  });

  it("this.cast는 init에서 한 번 비우고 render에서 조건 없이 한 번 이어 간다", () => {
    // render에서 다시 비우면 열린 동안 유지가 깨지고, 조건으로 감싸면 rail에서 배정이 갱신되지 않습니다.
    expect(source.match(/this\.cast = /g), "this.cast 배정은 init 1 + render 1").toHaveLength(2);
    expect(source.match(/this\.cast = Object\.create\(null\);/g)).toHaveLength(1);
    const init = block("  init(_props, cx) {\n", "\n  }\n");
    expect(init).toContain("    this.cast = Object.create(null);\n");
    const assigns = source.split("\n").filter((l) => l.includes("this.cast = keepOrPickPortraits("));
    expect(assigns).toHaveLength(1);
    const line = assigns[0];
    expect(line.trim().startsWith("this.cast = keepOrPickPortraits(")).toBe(true);
    expect(line).not.toMatch(/\bif\b|\?|&&|\|\|/);
    expect(init).not.toContain("keepOrPickPortraits(");
    // render 본문 바로 아래 들여쓰기(4칸)에서 배정한 뒤 cast를 고릅니다. 여러 줄 if·블록으로 감싸거나 순서를 바꾸면 깨집니다.
    expect(source).toContain("\n    this.cast = keepOrPickPortraits(this.cast, groups.flatMap((g) => g.members.map((a) => a.address)));\n    const cast = collapsed ? null : this.cast;\n");
  });

  it("사선 띠는 blocked이고 calm이 아닐 때만", () => {
    expect(source).toContain('.when(a.status === "blocked" && !calm, (el) => el.child(svg(ASSETS.slash)');
  });

  it("agent-fold 클릭 핸들러 안에서 전파를 멈추고 접기를 뒤집는다", () => {
    const fold = block(".child(div().id(`agent-fold-${a.address}`)", "\n          }))");
    expect(fold).toContain("el.on_click((_e, cx) => {");
    const stop = fold.indexOf("cx.stop_propagation();");
    const toggle = fold.indexOf("this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);");
    expect(stop).toBeGreaterThanOrEqual(0);
    expect(toggle).toBeGreaterThan(stop);
  });
});

describe("초상/이모지 토글(FB-2)", () => {
  it("선택은 localStorage \"faces\"에서 읽고, emoji가 아니면 기본 초상이다", () => {
    expect(source).toContain('try { this.faces = localStorage.getItem("faces") === "portrait" ? "portrait" : "emoji"; } catch { this.faces = "emoji"; }');
  });

  it("머리의 ag-faces 버튼은 모드를 뒤집고 저장한 뒤 다시 그린다", () => {
    const toggle = block('.id("ag-faces")', "cx.notify();");
    const flip = toggle.indexOf('this.faces = this.faces === "emoji" ? "portrait" : "emoji";');
    const save = toggle.indexOf('try { localStorage.setItem("faces", this.faces); } catch {}');
    expect(toggle).toContain(".on_click((_e, cx) => {");
    expect(flip).toBeGreaterThanOrEqual(0);
    expect(save).toBeGreaterThan(flip);
  });

  it("토글 버튼은 AGENTS 머리에서 정렬 버튼 앞에 있다", () => {
    const faces = source.indexOf('.id("ag-faces")');
    const sort = source.indexOf('.id("ag-sort")');
    const title = source.indexOf('titleLetters("AGENTS")');
    expect(faces).toBeGreaterThan(title);
    expect(sort).toBeGreaterThan(faces);
  });

  it("이모지 모드는 초상 칸(50×50)에 faceEmoji(a.status)를 가운데 그리고, 초상 모드는 기존 image를 그린다", () => {
    const fold = block(".child(div().id(`agent-fold-${a.address}`)", ".flex_none())))");
    expect(fold).toContain('.when(this.faces === "emoji", el => el.child(div().size(50).flex_none().flex().items_center().justify_center()');
    expect(fold).toContain(".child(faceEmoji(a.status))))");
    expect(fold).toContain('.when(this.faces !== "emoji", el => el.child(image(face[portraitState(a.status)]).w(50).h(50).flex_none())))');
    expect(source).toMatch(/import \{[^}]*\bfaceEmoji\b[^}]*\} from "\.\/view\.js";/);
  });
});

describe("기존 에셋 키", () => {
  it.each([
    'stripe: "mods/factory-agents/stripe.svg"',
    'tip: "mods/factory-agents/stamp-tip.svg"',
    'slash: "mods/factory-agents/stamp-slash.svg"',
    'clock: "mods/factory-agents/clock.svg"',
    'layers: "mods/factory-agents/layers.svg"',
    'check: "mods/factory-agents/check.svg"',
    'spinner: "mods/factory-agents/spinner.svg"',
    'chevronDown: "mods/factory-agents/chevron-down.svg"',
    'chevronRight: "mods/factory-agents/chevron-right.svg"',
    'pin: "mods/factory-agents/pin.svg"',
    'pinOff: "mods/factory-agents/pin-off.svg"',
  ])("%s", (entry) => {
    expect(source).toContain(entry);
  });
});

describe("카드 바탕 판 크기", () => {
  // 실제 앱에서 absolute svg에 inset_0()·size_full()만 주면 svg가 viewBox 비율대로 사이드바 폭만큼 커져
  // 다른 카드와 아래 패널을 덮었습니다(FB-1). 판은 크기가 정해진 absolute div 안에 두고 높이를 카드와 같게 고정합니다.
  it("판 svg는 absolute div로 감싸고 카드 높이(60)를 직접 준다", () => {
    const line = source.split("\n").find((l) => l.includes("svg(ASSETS.plate)"));
    expect(line, "판 svg 줄 없음").toBeDefined();
    expect(line).toContain("div().absolute().top(0).left(0).right(0).bottom(0).overflow_hidden()");
    expect(line).toContain("svg(ASSETS.plate).w_full().h(60)");
    expect(line).not.toMatch(/svg\(ASSETS\.plate\)\.absolute\(\)/);
    expect(line).not.toContain("size_full()");
  });
});

describe("NEEDS YOU 사선 띠는 경과 시간 앞의 흐름 요소다", () => {
  // 카드 루트에 absolute().right(84)로 고정해 그리면 오른쪽 묶음 폭에 따라 경과 시간 글자 위에 띠가 겹쳤습니다.
  // 띠는 오른쪽 묶음 안에서 pin·경과 시간 앞에 흐름 요소로 둡니다.
  const slash = '.when(a.status === "blocked" && !calm, (el) => el.child(svg(ASSETS.slash).flex_none().w(14).h(48).text_color(PAL.face)))';

  it("고정 위치(right(84)) 사선이 없다", () => {
    expect(source).not.toContain("right(84)");
  });

  it("svg(ASSETS.slash)는 한 번만 나오고 absolute() 체인에 있지 않다", () => {
    expect(source.match(/svg\(ASSETS\.slash\)/g)).toHaveLength(1);
    const line = source.split("\n").find((l) => l.includes("svg(ASSETS.slash)"));
    expect(line, "사선 svg 줄 없음").toBeDefined();
    expect(line).not.toContain(".absolute()");
    expect(line).toContain(slash);
  });

  it("오른쪽 묶음 안에서 pin·경과 시간보다 앞, fold 뒤에 있다", () => {
    const right = block(".child(h_flex().flex_none().items_center().gap(6)", ".child(this.stamp(a, calm, false))");
    const at = right.indexOf(slash);
    expect(at, "오른쪽 묶음에 사선 when 없음").toBeGreaterThanOrEqual(0);
    expect(at).toBeGreaterThan(right.indexOf("el.child(fold(a, subs))"));
    expect(at).toBeLessThan(right.indexOf(".when(this.hovered === a.address, el => el.child(pin))"));
    expect(at).toBeLessThan(right.indexOf("duration(now - when)"));
  });
});

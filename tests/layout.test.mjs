// layouts/factory.json은 앱 없이는 적용해 볼 수 없으므로, 틀리면 화면이 달라지는 핵심 값을 파일에서 단언합니다.
// 파일만 검사합니다. 앱의 개인 상태(layouts/.state/)가 패널을 숨기는 경우는 앱에서 확인해야 합니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// 정적 import여야 `vitest related layouts/factory.json`이 이 테스트를 고릅니다.
import layoutJson from "../layouts/factory.json" with { type: "json" };

/**
 * @typedef {object} LayoutNode
 * @property {string} id
 * @property {string} type
 * @property {Record<string, number>} [size]
 * @property {number} [min]
 * @property {number} [max]
 * @property {boolean} [hidden]
 * @property {string} [active]
 * @property {unknown} [header]
 * @property {{ mod?: string, props?: Record<string, unknown> }} [content]
 * @property {boolean} [resizable]
 * @property {LayoutNode[]} [children]
 * @property {LayoutNode[]} [floating]
 */

const layout = /** @type {LayoutNode} */ (/** @type {unknown} */ (layoutJson));

// 설정 폴더의 Herdr 기본 mod 이름(2026-12-02 기준). 앱 업데이트로 어긋날 수 있습니다.
const DEFAULT_MODS = [
  "agents", "changes", "confirm", "files", "help", "machine-add", "menu", "new-menu", "pane", "peek",
  "picker", "prompt", "spaces", "tabs", "terminals-bar", "terminals-pane", "toast", "win98",
  "workspace-chrome", "workspace-status", "worktree",
];
// 이 저장소가 제공하는 mod
const OWN_MODS = ["factory-files", "factory-viewer", "factory-status", "factory-spaces", "factory-agents", "factory-review", "factory-panel-tabs"];
// 아직 main.js가 없어도 되는 mod. Task 2.4·2.5가 끝나면 여기서 지웁니다.
const PENDING_MODS = /** @type {string[]} */ ([]);

/** @param {LayoutNode} n @returns {LayoutNode[]} */
const walk = (n) => [n, ...[...(n.children ?? []), ...(n.floating ?? [])].flatMap(walk)];
const nodes = walk(layout);

/** @param {string} id */
const byId = (id) => {
  const found = nodes.find((n) => n.id === id);
  if (!found) throw new Error(`id가 ${id}인 노드가 없습니다`);
  return found;
};

/** @param {string} id */
const childIds = (id) => (byId(id).children ?? []).map((c) => c.id);

// pane 프레임의 header처럼 content 안쪽에 중첩된 mod 이름까지 모읍니다.
/** @param {unknown} value @returns {string[]} */
const modNames = (value) => {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (k === "mod" && typeof v === "string" ? [v] : modNames(v)));
};

describe("구조", () => {
  // id는 명령(layout.show 등)의 대상이므로 빠지거나 겹치면 안 됩니다.
  it("모든 노드에 id가 있고 유일", () => {
    const ids = nodes.map((n) => n.id);
    expect(ids.filter((id) => typeof id !== "string" || id === "")).toEqual([]);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });
  // 없는 자식을 가리키면 stack이 의도한 화면을 보여주지 못합니다.
  it("모든 stack.active가 자식 id 중 하나", () => {
    const stacks = nodes.filter((n) => n.type === "stack");
    expect(stacks.length).toBeGreaterThan(0);
    for (const s of stacks) expect((s.children ?? []).map((c) => c.id)).toContain(s.active);
  });
  // px와 weight를 같이 쓰거나 다른 키를 쓰면 크기가 의도와 달라집니다.
  it("모든 size는 px 또는 weight 중 정확히 하나이며 양수", () => {
    for (const n of nodes.filter((x) => x.size !== undefined)) {
      const entries = Object.entries(n.size ?? {});
      expect(entries, n.id).toHaveLength(1);
      expect(["px", "weight"], n.id).toContain(entries[0][0]);
      expect(entries[0][1], n.id).toBeGreaterThan(0);
    }
  });
});

describe("노드 구성", () => {
  // 노드가 빠지거나 늘거나 type이 틀리면(row/column 방향, 오타) 화면 배치가 달라지거나 앱이 layout을 거부합니다.
  it("전체 노드의 id와 type이 정해진 그대로", () => {
    expect(Object.fromEntries(nodes.map((n) => [n.id, n.type]))).toEqual({
      root: "row",
      sidebar: "column",
      brand: "block",
      "sidebar-lists": "column",
      spaces: "block",
      agents: "block",
      files: "block",
      "sidebar-footer": "block",
      work: "column",
      tabs: "block",
      "work-body": "row",
      main: "block",
      panel: "column",
      "panel-tabs": "block",
      "panel-body": "stack",
      viewer: "block",
      changes: "block",
      review: "block",
      status: "row",
      "status-base": "block",
      "status-factory": "block",
    });
  });
  // 같은 노드라도 부모나 순서가 바뀌면 다른 화면이 됩니다.
  it("부모와 자식 순서 유지", () => {
    expect(childIds("root")).toEqual(["sidebar", "work"]);
    expect(childIds("work")).toEqual(["tabs", "work-body", "status"]);
    expect(childIds("work-body")).toEqual(["main", "panel"]);
    expect(childIds("panel")).toEqual(["panel-tabs", "panel-body"]);
    expect(childIds("status")).toEqual(["status-base", "status-factory"]);
  });
  // main.json에서 hidden이던 노드는 panel뿐이었으므로, 이 layout에는 숨긴 노드가 없어야 합니다.
  it("어떤 노드에도 hidden 키가 없음", () => {
    expect(nodes.filter((n) => Object.keys(n).includes("hidden")).map((n) => n.id)).toEqual([]);
  });
});

describe("main.json에서 유지하는 내용", () => {
  // main 블록이 터미널 탭을 보여주지 않거나 pane header가 빠지면 작업 화면이 깨집니다.
  it("main은 활성 탭을 보여주고 pane header는 pane mod", () => {
    expect(byId("main").content).toMatchObject({ tab: "active", pane: { header: { content: { mod: "pane" } } } });
  });
  // 창 제목 영역·하단 버튼·탭 줄·상태바를 담당하는 기본 mod입니다.
  // status는 row가 되었으므로 기본 상태바 content는 아래 "status row"에서 status-base로 단언합니다.
  it("brand·sidebar-footer·tabs의 content", () => {
    expect(byId("brand").content).toEqual({ mod: "workspace-chrome" });
    expect(byId("sidebar-footer").content).toEqual({ mod: "workspace-chrome", props: { footer: true } });
    expect(byId("tabs").content).toEqual({ mod: "tabs" });
  });
});

describe("status row", () => {
  // 높이가 바뀌면 작업 영역이 밀리고, row가 아니면 두 상태 표시가 위아래로 쌓입니다.
  // resizable은 기본이 true라서 끄지 않으면 두 표시 사이가 끌립니다.
  it("28px row이며 크기 조절이 꺼져 있고 자식은 status-base·status-factory 순", () => {
    expect(byId("status")).toMatchObject({ type: "row", size: { px: 28 }, resizable: false });
    expect(byId("status").content).toBeUndefined();
    expect(childIds("status")).toEqual(["status-base", "status-factory"]);
  });
  // 기본 상태바를 유지하면서 factory 상태에 두 배의 폭을 줍니다.
  it("status-base는 workspace-status(weight 1), status-factory는 factory-status(weight 2)", () => {
    expect(byId("status-base")).toMatchObject({ size: { weight: 1 } });
    expect(byId("status-base").content).toEqual({ mod: "workspace-status" });
    expect(byId("status-factory")).toMatchObject({ size: { weight: 2 }, content: { mod: "factory-status" } });
  });
  // factory가 없으면 mod는 안내만 표시합니다. target은 단계 C의 worktree 수 계산에 씁니다.
  it("factory-status props에 이 머신의 factory·target 절대 경로", () => {
    expect(byId("status-factory").content?.props).toEqual({
      factory: "C:\\Users\\Anchors\\workspace\\factory-herdr-custom-ui",
      target: "C:\\Users\\Anchors\\workspace\\herdr-custom-ui",
      calm: false,
    });
  });
});

describe("panel 표시", () => {
  // main.json에서 복사한 hidden이 남으면 뷰어가 처음부터 보이지 않습니다.
  it("panel에 hidden 키가 없음", () => {
    expect(Object.keys(byId("panel"))).not.toContain("hidden");
  });
  // 뷰어가 읽을 만한 폭이어야 합니다.
  it("panel은 420px (min 300, max 900)이고 공통 탭 바와 panel-body를 담음", () => {
    expect(byId("panel")).toMatchObject({ size: { px: 420 }, min: 300, max: 900 });
    expect(childIds("panel")).toEqual(["panel-tabs", "panel-body"]);
  });
});

describe("공통 탭 바 block", () => {
  // changes는 Herdr 기본 mod라 헤더에 탭을 넣을 수 없습니다. 어느 패널을 보든 보이도록 panel-body 바로 위 형제로 둡니다.
  // 높이가 weight면 panel-body와 공간을 나눠 가져 패널 절반이 탭 바가 됩니다.
  it("panel-body 바로 앞 형제가 factory-panel-tabs block이고 높이가 px로 고정", () => {
    const siblings = byId("panel").children ?? [];
    const at = siblings.findIndex((c) => c.id === "panel-body");
    expect(at).toBeGreaterThan(0);
    const bar = siblings[at - 1];
    expect(bar.id).toBe("panel-tabs");
    expect(bar.type).toBe("block");
    expect(bar.content).toEqual({ mod: "factory-panel-tabs", props: { calm: false } });
    expect(Object.keys(bar.size ?? {})).toEqual(["px"]);
    expect(bar.size?.px).toBeGreaterThanOrEqual(30);
    expect(bar.size?.px).toBeLessThanOrEqual(42);
    expect(nodes.filter((n) => n.content?.mod === "factory-panel-tabs").map((n) => n.id)).toEqual(["panel-tabs"]);
  });
  // resizable은 기본이 true라 끄지 않으면 탭 바와 panel-body 경계를 끌어 고정 높이가 깨집니다.
  // panel 바깥 폭 조절은 부모 work-body row의 일이라 영향이 없습니다.
  it("panel column은 resizable: false", () => {
    expect(byId("panel").resizable).toBe(false);
  });
});

describe("panel-body", () => {
  // 첫 화면은 뷰어이고 changes는 전환해서 봅니다.
  it("active가 viewer인 stack이며 자식은 viewer·changes·review", () => {
    expect(byId("panel-body")).toMatchObject({ type: "stack", active: "viewer" });
    expect(childIds("panel-body")).toEqual(["viewer", "changes", "review"]);
    expect(byId("viewer").content).toEqual({ mod: "factory-viewer", props: { calm: false } });
    expect(byId("changes").content).toEqual({ mod: "changes" });
  });
  // 리뷰 패널은 팩토리 폴더를 props로 받아 증거를 읽는다. 팩토리 경로가 문자열이 아니면 "factory prop 누락" 안내만 나온다.
  it("review는 factory-review mod이고 factory 경로 문자열과 calm: false를 가짐", () => {
    const content = byId("review").content;
    expect(content?.mod).toBe("factory-review");
    expect(typeof content?.props?.factory).toBe("string");
    expect(content?.props?.factory).toMatch(/factory-herdr-custom-ui$/);
    expect(content?.props?.calm).toBe(false);
  });
  // 앱은 `"header": "tabs"` 문자열을 거부해 layout 전체가 적용되지 않습니다(Phase 0 항목 12).
  it("header 키가 없음", () => {
    expect(Object.keys(byId("panel-body"))).not.toContain("header");
  });
});

describe("사이드바", () => {
  // 탐색기가 space·agent 목록 아래에 더 큰 비중으로 놓여야 합니다.
  it("sidebar-lists 자식이 spaces·agents·files 순", () => {
    expect(childIds("sidebar-lists")).toEqual(["spaces", "agents", "files"]);
    // spaces·agents 영역은 기본 mod를 복사한 우리 mod를 쓴다. 되돌리려면 content.mod를 "spaces"·"agents"로 바꾼다.
    expect(byId("spaces")).toMatchObject({ size: { weight: 1 }, min: 90, content: { mod: "factory-spaces", props: { calm: false } } });
    expect(byId("agents")).toMatchObject({ size: { weight: 1 }, min: 90, content: { mod: "factory-agents", props: { calm: false } } });
    expect(byId("files")).toMatchObject({ size: { weight: 2 }, min: 120, content: { mod: "factory-files" } });
  });
});

describe("sidebar id", () => {
  // 기본 agents·workspace-chrome mod가 layout.resize {id:"sidebar"}를 가정합니다.
  it("sidebar id를 유지하고 300px (min 44, max 480)", () => {
    expect(byId("sidebar")).toMatchObject({ size: { px: 300 }, min: 44, max: 480 });
    expect(childIds("sidebar")).toEqual(["brand", "sidebar-lists", "sidebar-footer"]);
  });
});

describe("content.mod 이름", () => {
  // 오타 난 mod 이름은 앱에서 빈 블록이 됩니다.
  it("기본 mod이거나 이 저장소의 mod", () => {
    const names = modNames(layout);
    expect(names).toEqual(expect.arrayContaining(OWN_MODS));
    expect(names.filter((n) => !DEFAULT_MODS.includes(n) && !OWN_MODS.includes(n))).toEqual([]);
  });
});

/** @param {string} name */
const hasMain = (name) => fs.existsSync(path.resolve(import.meta.dirname, "..", "mods", name, "main.js"));

describe("mod 폴더", () => {
  // 폴더에 순수 모듈만 있고 main.js가 없으면 아직 mod가 아니므로 main.js로 판정합니다.
  it("이 저장소의 mod는 main.js가 있거나 대기 목록에 있음", () => {
    const missing = modNames(layout)
      .filter((n) => !DEFAULT_MODS.includes(n))
      .filter((n) => !hasMain(n));
    expect(missing.filter((n) => !PENDING_MODS.includes(n))).toEqual([]);
  });
  // 대기 목록에 남아 있으면 main.js가 나중에 사라져도 통과하므로, 생긴 mod는 목록에서 지우게 합니다.
  it("main.js가 생긴 mod는 대기 목록에서 지웠음", () => {
    expect(PENDING_MODS.filter(hasMain)).toEqual([]);
  });
});

const look = /** @type {{ font?: string, theme?: string, colors?: Record<string, string> }} */ (/** @type {unknown} */ (layoutJson));
const colors = look.colors ?? {};

// theme() 색 이름 중 ansi0..15를 뺀 전부(types/herdr.d.ts의 theme() 설명).
// 하나라도 빠지면 기본 테마 값이 섞여 아래 대비 계산이 실제 화면을 보장하지 못합니다.
const COLOR_NAMES = [
  "background", "surface", "canvas", "chrome", "popover", "raised", "hover", "selected", "border", "input",
  "foreground", "muted", "dim", "accent", "accent_foreground", "solid", "solid_foreground", "selection",
  "working", "blocked", "done", "idle", "unknown",
];

/** @param {string} hex @returns {number[]} */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** WCAG 상대 휘도 @param {number[]} c */
const luminance = (c) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** @param {number[]} a @param {number[]} b */
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("룩", () => {
  // 글꼴 이름이 빠지거나 틀리면 앱은 오류 없이 JetBrains Mono로 대체해 조용히 틀립니다.
  it("루트에 터미널 글꼴, 어두운 테마, colors", () => {
    expect(look.font).toBe("Menlo");
    expect(look.theme).toBe("ink");
    expect(look.colors).toBeDefined();
  });
  // #rrggbb가 아닌 값은 layout이 거부되거나 mod의 색 메서드가 받지 못합니다.
  // ansi 색은 터미널 프로그램 출력용이라 덮지 않습니다.
  it("colors는 정해진 theme 색 이름 전부이며 값은 #rrggbb", () => {
    expect(Object.keys(colors).sort()).toEqual([...COLOR_NAMES].sort());
    for (const [name, value] of Object.entries(colors)) expect(value, name).toMatch(/^#[0-9a-f]{6}$/);
  });
  // 색 조정은 루트 colors 한 곳에서만 하도록 합니다. 앱은 루트의 룩만 적용합니다.
  it("룩 설정은 루트에만 있고 노드 색은 theme 색 이름", () => {
    for (const n of nodes.slice(1)) {
      for (const key of ["font", "theme", "colors"]) expect(Object.keys(n), n.id).not.toContain(key);
    }
    expect(JSON.stringify({ ...layoutJson, colors: undefined })).not.toMatch(/"#[0-9a-fA-F]{6}/);
  });
});

describe("색 대비", () => {
  const BACKGROUNDS = ["background", "canvas", "chrome", "surface", "popover", "raised", "hover", "selected"];
  const TEXTS = ["foreground", "muted", "dim", "accent", "working", "blocked", "done", "idle", "unknown"];
  const PAIRS = [
    ...TEXTS.flatMap((text) => BACKGROUNDS.map((bg) => [text, bg])),
    ["accent_foreground", "accent"],
    ["solid_foreground", "solid"],
    ["foreground", "selection"],
  ];
  // 눈이 편해야 한다는 요구의 최소선입니다. 사용자가 값을 조정해도 읽기 어려운 조합은 막습니다.
  it.each(PAIRS)("%s on %s 대비 4.5 이상", (text, bg) => {
    expect(contrast(rgb(colors[text] ?? ""), rgb(colors[bg] ?? ""))).toBeGreaterThanOrEqual(4.5);
  });
  // 기본 agents·pane mod는 "Needs you"를 blocked + "26"(알파 0x26) 바탕 위에 blocked 글자로 그립니다.
  it.each(BACKGROUNDS)("%s 위 blocked 옅은 바탕에서도 blocked 글자 대비 4.5 이상", (bg) => {
    const fg = rgb(colors.blocked ?? "");
    const tint = rgb(colors[bg] ?? "").map((v, i) => v + (fg[i] - v) * (0x26 / 255));
    expect(contrast(fg, tint)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("calm 모드", () => {
  // calm은 mod props로 넘기며 기본은 꺼짐(false)이라 지금 화면이 그대로여야 합니다. 켤 때는 이 값만 true로 바꿉니다.
  it.each(["files", "viewer", "status-factory", "spaces", "agents", "review"])("%s는 calm: false를 명시", (id) => {
    expect(byId(id).content?.props?.calm).toBe(false);
  });
});

describe("노드 룩", () => {
  // 직각·굵은 테두리가 요청한 형태입니다. 색은 theme 이름이라 colors 한 곳을 따라갑니다.
  it.each(["sidebar", "panel"])("%s는 radius 0, 2~3px 테두리", (id) => {
    const node = /** @type {{ radius?: number, border?: { width: number, color: string } }} */ (
      /** @type {unknown} */ (byId(id))
    );
    expect(node.radius).toBe(0);
    expect(node.border?.width).toBeGreaterThanOrEqual(2);
    expect(node.border?.width).toBeLessThanOrEqual(3);
    expect(COLOR_NAMES).toContain(node.border?.color);
  });
  // pane 프레임도 같은 형태이며, 포커스는 산호색(accent)이고 평상시 테두리와 달라야 구분됩니다.
  it("터미널 pane 프레임은 radius 0, 2~3px 테두리, 포커스는 accent", () => {
    const pane = /** @type {{ pane: { radius: number, border: { width: number, color: string }, focus: { width: number, color: string } } }} */ (
      byId("main").content
    ).pane;
    expect(pane.radius).toBe(0);
    for (const line of [pane.border, pane.focus]) {
      expect(line.width).toBeGreaterThanOrEqual(2);
      expect(line.width).toBeLessThanOrEqual(3);
    }
    expect(pane.focus.color).toBe("accent");
    expect(pane.border.color).not.toBe(pane.focus.color);
    expect(COLOR_NAMES).toContain(pane.border.color);
  });
});

describe("설정 화면 preview", () => {
  // 앱은 존재하지 않는 preview 파일을 가리키면 layout을 거부할 수 있으므로, 키가 있으면 파일이 있어야 합니다.
  it("preview 키가 있고 그 파일이 존재", () => {
    const { preview } = /** @type {{ preview?: string }} */ (/** @type {unknown} */ (layoutJson));
    expect(preview, "preview 키가 있어야 설정 화면에 그림이 나옵니다").toBeDefined();
    if (preview === undefined) return;
    expect(preview).toMatch(/^layouts\/[^/]+\.(svg|png)$/);
    expect(fs.existsSync(path.resolve(import.meta.dirname, "..", preview)), preview).toBe(true);
  });
});

// keys/factory.keys.json은 사용자가 자기 keys.json에 손으로 합치는 제안안입니다.
// 틀린 이름은 키를 누를 때에야 오류 토스트로 드러나거나(인자) 아예 적용되지 않으므로(섹션) 파일에서 단언합니다.
// 파일만 검사합니다. 키를 눌렀을 때 앱이 실제로 동작하는지는 확인하지 않습니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import layoutJson from "../layouts/factory.json" with { type: "json" };
import { panelCommand } from "../mods/factory-viewer/doc.js";

/** @typedef {{ id: string, type: string, children?: LayoutNode[], floating?: LayoutNode[] }} LayoutNode */
/** @typedef {{ command: string, args: Record<string, unknown> }} Action */

/** @param {LayoutNode} n @returns {LayoutNode[]} */
const walk = (n) => [n, ...[...(n.children ?? []), ...(n.floating ?? [])].flatMap(walk)];
const nodes = walk(/** @type {LayoutNode} */ (/** @type {unknown} */ (layoutJson)));

// 정적 import는 파일이 없을 때 파일 전체가 로드에 실패해 단언별 실패 이유가 안 보입니다.
// 문자열 리터럴 동적 import라 `vitest related keys/factory.keys.json`도 이 테스트를 고릅니다.
/** @returns {Promise<Record<string, Record<string, unknown>>>} */
const loadKeys = async () => (await import("../keys/factory.keys.json", { with: { type: "json" } })).default;

const bindings = async () => Object.entries((await loadKeys())["layout:factory"]);

// keys.json의 값은 `name:value`(값이 첫 인자) 문자열이거나 {command, args} 객체입니다(AGENTS.md "Keys").
// 문자열은 인자를 하나만 담으므로 인자가 둘인 layout.select는 객체여야 합니다.
// `<mod>:<command>` 문자열은 그 mod의 nextCommand()로 command를 보냅니다(types/herdr.d.ts nextCommand).
// 이름에 `.`이 있는 layout.toggle과 구별되도록 mod 이름은 소문자·숫자·`-`만 받습니다.
/** @param {unknown} value @returns {Action} */
const toAction = (value) => {
  if (typeof value === "string") {
    const toggle = /^layout\.toggle:(.+)$/.exec(value);
    if (toggle) return { command: "layout.toggle", args: { id: toggle[1] } };
    const mod = /^([a-z0-9-]+):([a-z0-9-]+)$/.exec(value);
    if (!mod) throw new Error(`문자열 형식은 layout.toggle:<id> 또는 <mod>:<command>만 가능합니다: ${value}`);
    return { command: "mod", args: { mod: mod[1], command: mod[2] } };
  }
  const object = /** @type {Action} */ (value);
  // 오타 난 필드(arg 등)는 인자가 빠진 명령이 됩니다.
  expect(Object.keys(object).sort()).toEqual(["args", "command"]);
  return object;
};

const actions = async () => (await bindings()).map(([, value]) => toAction(value));

// 2026-12-02에 읽은 설정 폴더 keys.json의 global·terminal 키와, 항상 동작하는 탈출 키(AGENTS.md)입니다.
// 앱 업데이트나 개인 수정으로 어긋날 수 있습니다.
const TAKEN_KEYS = [
  ..."123456789".split("").flatMap((n) => [`alt-${n}`, `ctrl-${n}`]),
  ..."hjkl".split("").flatMap((k) => [`alt-${k}`, `alt-shift-${k}`]),
  ..."bntkpoewxzlcvf".split("").map((k) => `ctrl-shift-${k}`),
  "alt-left", "alt-right", "alt-up", "alt-down", "alt-[", "alt-]",
  "ctrl-+", "ctrl--", "ctrl-0", "ctrl-=", "ctrl-,", "ctrl-?", "ctrl-shift-/", "ctrl-shift-?",
  "ctrl-pagedown", "ctrl-pageup", "ctrl-tab", "ctrl-shift-tab", "ctrl-shift-pagedown", "ctrl-shift-pageup",
  "f2", "shift-f2", "ctrl-backspace", "ctrl-left", "ctrl-right", "ctrl-v", "ctrl-insert", "shift-insert",
  "ctrl-alt-shift-escape",
];

describe("형식", () => {
  // JSON이 깨지면 합치는 순간 사용자의 keys.json 전체가 깨집니다.
  it("JSON으로 읽힘", () => {
    const file = path.resolve(import.meta.dirname, "..", "keys", "factory.keys.json");
    expect(() => JSON.parse(fs.readFileSync(file, "utf8"))).not.toThrow();
  });
  // global에 넣으면 다른 layout에서도 키를 가로채고, 섹션 이름이 틀리면 아무 키도 적용되지 않습니다.
  it("최상위 키는 layout:factory 하나", async () => {
    expect(Object.keys(await loadKeys())).toEqual(["layout:factory"]);
  });
});

describe("교차 확인", () => {
  // 빈 섹션이나 빠진·중복된 동작은 아래의 개별 검사를 그냥 통과하므로 동작 집합을 정확히 고정합니다.
  // 패널 선택은 viewer mod 명령으로 보냅니다. viewer가 활성 탭을 shared에 기록한 뒤 layout.select합니다.
  it("패널 토글, viewer·changes·review 선택이 하나씩", async () => {
    const found = await actions();
    expect(found).toHaveLength(4);
    expect(found).toEqual(
      expect.arrayContaining([
        { command: "layout.toggle", args: { id: "panel" } },
        { command: "mod", args: { mod: "factory-viewer", command: "panel-viewer" } },
        { command: "mod", args: { mod: "factory-viewer", command: "panel-changes" } },
        { command: "mod", args: { mod: "factory-viewer", command: "panel-review" } },
      ]),
    );
  });
  // layout의 노드 id가 바뀌면 키는 오류 토스트만 띄웁니다. layout 파일과 직접 대조합니다.
  // mod 명령은 mod 폴더가 있어야 하고, factory-viewer 명령은 panelCommand가 panel-body의 실제 child로 해석해야 합니다.
  it("명령의 id·stack·child가 layouts/factory.json의 실제 노드를 가리킴", async () => {
    const found = await actions();
    expect(found.length).toBeGreaterThan(0);
    const panelBody = nodes.find((n) => n.id === "panel-body");
    expect(panelBody?.type).toBe("stack");
    for (const { command, args } of found) {
      expect(["layout.toggle", "layout.select", "mod"]).toContain(command);
      if (command === "layout.toggle") {
        expect(Object.keys(args)).toEqual(["id"]);
        expect(nodes.map((n) => n.id)).toContain(args.id);
      } else if (command === "mod") {
        const dir = path.resolve(import.meta.dirname, "..", "mods", String(args.mod));
        expect(fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory(), String(args.mod)).toBe(true);
        if (args.mod === "factory-viewer") {
          const child = panelCommand(args.command);
          expect(child, String(args.command)).not.toBeNull();
          expect((panelBody?.children ?? []).map((c) => c.id)).toContain(child);
        }
      } else {
        expect(Object.keys(args).sort()).toEqual(["child", "stack"]);
        const stack = nodes.find((n) => n.id === args.stack);
        expect(stack?.type, String(args.stack)).toBe("stack");
        expect((stack?.children ?? []).map((c) => c.id)).toContain(args.child);
      }
    }
  });
});

describe("패널 키", () => {
  // 조합은 바꾸지 않고 값만 viewer 명령으로 바꿉니다. 사용자가 이미 합친 keys.json의 키 위치가 그대로입니다.
  it("패널 키는 factory-viewer 명령이고 조합이 그대로다", async () => {
    expect((await loadKeys())["layout:factory"]).toEqual({
      "ctrl-shift-j": "layout.toggle:panel",
      "ctrl-shift-d": "factory-viewer:panel-viewer",
      "ctrl-shift-g": "factory-viewer:panel-changes",
      "ctrl-shift-r": "factory-viewer:panel-review",
    });
  });
});

describe("키 선택", () => {
  // 이미 쓰는 키를 제안하면 합칠 때 기존 단축키가 factory layout에서 가려집니다.
  // plain ctrl·alt 글자는 터미널 프로그램의 것이고 ctrl-alt는 Windows의 AltGr입니다(AGENTS.md).
  it("ctrl-shift-<글자>이고 기본 바인딩과 겹치지 않음", async () => {
    const keys = (await bindings()).map(([key]) => key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).toMatch(/^ctrl-shift-[a-z]$/);
      expect(TAKEN_KEYS).not.toContain(key);
    }
  });
});

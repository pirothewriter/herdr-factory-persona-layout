// apply:factory 통합 테스트. 항상 HERDR_APP_HOME을 임시 폴더로 지정합니다(실제 설정 폴더 금지).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "..", "scripts", "apply-factory.mjs");
/** @type {string} */
let home;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "apply-factory-"));
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

/** @param {string[]} args @param {string} [input] @param {string} [target] */
const run = (args, input = "", target = home) =>
  spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, HERDR_APP_HOME: target },
    input,
    encoding: "utf8",
    timeout: 30000,
  });

describe("apply:factory", () => {
  it("--dry는 아무것도 쓰지 않고 factory 항목을 나열한다", () => {
    const r = run(["--dry"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("layouts/factory.json");
    expect(r.stdout).toContain("mods/factory-review");
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it("--yes는 factory 항목을 복사하고 매니페스트를 만든다", () => {
    const r = run(["--yes"]);
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(home, "layouts", "factory.json"))).toBe(true);
    expect(fs.existsSync(path.join(home, "mods", "factory-review"))).toBe(true);
    expect(fs.existsSync(path.join(home, ".herdr-custom-ui.json"))).toBe(true);
    expect(r.stdout).toContain("keys/factory.keys.json");
  });

  it("설정 폴더가 없으면 종료 코드 1", () => {
    const r = run(["--yes"], "", path.join(home, "없음"));
    expect(r.status).toBe(1);
  });

  it("확인에 n을 주면 쓰기 없이 종료 코드 1", () => {
    const r = run([], "n\n");
    expect(r.status).toBe(1);
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it("사람이 만든 같은 이름이 있으면 sync처럼 실패하고 아무것도 쓰지 않는다", () => {
    fs.mkdirSync(path.join(home, "layouts"));
    fs.writeFileSync(path.join(home, "layouts", "factory.json"), "mine");
    const r = run(["--yes"]);
    expect(r.status).toBe(1);
    expect(fs.readFileSync(path.join(home, "layouts", "factory.json"), "utf8")).toBe("mine");
    expect(fs.existsSync(path.join(home, "mods"))).toBe(false);
    expect(fs.existsSync(path.join(home, ".herdr-custom-ui.json"))).toBe(false);
  });
});

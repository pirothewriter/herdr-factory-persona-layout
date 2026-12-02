import path from "node:path";
import { describe, expect, it } from "vitest";
import { appHome, planSync } from "../scripts/lib.mjs";

describe("appHome", () => {
  it("HERDR_APP_HOME이 있으면 그 경로", () => {
    expect(appHome({ HERDR_APP_HOME: "/x" }, "/h")).toBe("/x");
  });
  it("없으면 ~/.config/herdr-app", () => {
    expect(appHome({}, "/h")).toBe(path.join("/h", ".config", "herdr-app"));
  });
});

describe("planSync", () => {
  it("새 이름은 복사", () => {
    expect(planSync(["mods/a"], new Set(), new Set())).toEqual({ copy: ["mods/a"], conflicts: [] });
  });
  it("이 저장소가 쓴 이름은 덮어씀", () => {
    expect(planSync(["mods/a"], new Set(["mods/a"]), new Set(["mods/a"]))).toEqual({ copy: ["mods/a"], conflicts: [] });
  });
  it("Herdr 기본·사람이 만든 이름은 충돌", () => {
    expect(planSync(["mods/agents", "mods/b"], new Set(["mods/agents"]), new Set())).toEqual({
      copy: ["mods/b"],
      conflicts: ["mods/agents"],
    });
  });
});

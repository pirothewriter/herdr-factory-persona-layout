// factory-agents 파티 카드 에셋(초상 PNG·카드 바탕 SVG)과 PNG의 binary 취급을 검사합니다.
// 앱은 없는 이미지나 크기가 어긋난 이미지를 오류 없이 그리므로 `herdr-app check`로는 드러나지 않습니다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const portraits = path.join(repo, "mods", "factory-agents", "portraits");

// Task 1.1의 PORTRAIT_IDS와 같은 목록. 병렬 작업이라 import하지 않고 리터럴로 둡니다.
const IDS = ["m01", "m02", "m03", "m04", "m05", "f01", "f02", "f03", "f04", "f05"];
const STATES = ["working", "blocked", "idle", "done"];
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const files = IDS.flatMap((id) => STATES.map((state) => [id, state, path.join(portraits, id, `${state}.png`)]));

describe("초상 PNG", () => {
  it("10명 × 4상태 = 40장", () => {
    expect(files).toHaveLength(40);
  });

  it.each(files)("%s/%s.png 는 100×100 RGBA PNG다", (_id, _state, file) => {
    expect(fs.existsSync(file)).toBe(true);
    const bytes = fs.readFileSync(file);
    expect([...bytes.subarray(0, 8)]).toEqual(SIGNATURE);
    expect(bytes.subarray(12, 16).toString("latin1")).toBe("IHDR");
    expect(bytes.readUInt32BE(16)).toBe(100);
    expect(bytes.readUInt32BE(20)).toBe(100);
    expect(bytes[25]).toBe(6);
  });

  it("portraits/ 에는 캐릭터 폴더만, 폴더마다 정확히 네 상태 파일만 있다", () => {
    expect(fs.readdirSync(portraits).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      expect(fs.readdirSync(path.join(portraits, id)).sort(), id).toEqual(STATES.map((s) => `${s}.png`).sort());
    }
  });
});

describe("card-plate.svg", () => {
  it("currentColor로 그려 틴트를 받고 viewBox가 있다", () => {
    const file = path.join(repo, "mods", "factory-agents", "card-plate.svg");
    expect(fs.existsSync(file)).toBe(true);
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain("currentColor");
    expect(text).toMatch(/viewBox="[^"]+"/);
  });
});

describe(".gitattributes", () => {
  it("PNG를 binary로 취급한다", () => {
    const file = path.join(repo, ".gitattributes");
    expect(fs.existsSync(file)).toBe(true);
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).map((line) => line.trim());
    expect(lines).toContain("*.png binary");
  });
});

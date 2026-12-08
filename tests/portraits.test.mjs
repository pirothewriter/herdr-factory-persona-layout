// factory-agents 파티 카드 에셋(초상 PNG·카드 바탕 SVG)과 PNG의 binary 취급을 검사합니다.
// 앱은 없는 이미지나 크기가 어긋난 이미지를 오류 없이 그리므로 `herdr-app check`로는 드러나지 않습니다.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { PORTRAIT_IDS } from "../mods/factory-agents/view.js";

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

/**
 * 8비트 RGBA·비인터레이스 PNG의 IDAT를 모아 inflate하고 행 필터(0~4)를 풀어 픽셀 바이트를 돌려준다.
 *
 * @param {Buffer} bytes
 * @returns {{ width: number, height: number, pixels: Buffer }}
 */
function decodeRgba(bytes) {
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  /** @type {Buffer[]} */
  const idat = [];
  let offset = 8;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString("latin1");
    if (type === "IDAT") idat.push(bytes.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
    if (type === "IEND") break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  expect(raw.length).toBe(height * (stride + 1));
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0;
      let predictor;
      if (filter === 0) predictor = 0;
      else if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`알 수 없는 필터 ${filter} (행 ${y})`);
      pixels[y * stride + x] = (line[x] + predictor) & 0xff;
    }
  }
  return { width, height, pixels };
}

describe("초상 PNG 투명도", () => {
  // 카드 바탕 위에 얹히므로 배경이 실제로 투명해야 합니다. color type 6이어도 알파가 모두 255면 네모 상자로 보입니다.
  it.each(files)("%s/%s.png 는 8비트·비인터레이스이고 투명 픽셀(alpha<255)이 있다", (_id, _state, file) => {
    const bytes = fs.readFileSync(file);
    expect(bytes[24]).toBe(8);
    expect(bytes[28]).toBe(0);
    const { width, height, pixels } = decodeRgba(bytes);
    let transparent = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) transparent++;
    expect(transparent).toBeGreaterThan(0);
    // 전부 투명하면 그림이 없는 것이므로 불투명 픽셀도 있어야 합니다.
    expect(transparent).toBeLessThan(width * height);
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

  // evenodd로 겹친 안쪽 하위 경로가 비운 띠로 어두운 배경이 비쳐, 활성 카드에서 검은 줄로 보였습니다.
  it("이중 테 없이 바깥 판 한 겹만 칠한다", () => {
    const text = fs.readFileSync(path.join(repo, "mods", "factory-agents", "card-plate.svg"), "utf8");
    expect(text.match(/<path\b/g) ?? []).toHaveLength(1);
    const ds = [...text.matchAll(/\bd="([^"]*)"/g)].map((m) => m[1]);
    expect(ds).toHaveLength(1);
    expect(ds[0].match(/M/gi) ?? []).toHaveLength(1);
    expect(ds[0]).toBe("M0 5L100 0L97 100L2 95Z");
    expect(text).not.toMatch(/fill-rule/);
    expect(text).not.toMatch(/clip-rule/);
    expect(text).not.toMatch(/stroke/);
    expect(text).toContain('preserveAspectRatio="none"');
    expect(text).toContain('viewBox="0 0 100 100"');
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

describe("main.js 초상 참조", () => {
  // 캐릭터 × 상태마다 리터럴 경로 하나. 오타·누락·여분이 있으면 그 카드만 빈칸으로 그려집니다.
  it("main.js 초상 리터럴 집합 = PORTRAIT_IDS × 네 상태", () => {
    const source = fs.readFileSync(path.join(repo, "mods", "factory-agents", "main.js"), "utf8");
    const found = [...source.matchAll(/"(mods\/factory-agents\/portraits\/[^"]*)"/g)].map((m) => m[1]);
    const expected = PORTRAIT_IDS.flatMap((id) => STATES.map((state) => `mods/factory-agents/portraits/${id}/${state}.png`));
    expect(found).toHaveLength(expected.length);
    expect([...new Set(found)].sort()).toEqual([...expected].sort());
  });

  // 집합이 같아도 상태 키 오타·상태 교환(working↔done)·캐릭터 교환(m01 줄에 m02 경로)은 잡히지 않습니다.
  // PORTRAITS 맵의 줄마다 맵 키 = 경로의 id, 상태 키 = 경로의 상태 이름이어야 합니다.
  it("PORTRAITS 맵: 줄의 캐릭터 키 = 경로 id, 상태 키 = 경로 상태", () => {
    const source = fs.readFileSync(path.join(repo, "mods", "factory-agents", "main.js"), "utf8").replace(/\r\n/g, "\n");
    const start = source.indexOf("const PORTRAITS = {\n");
    expect(start).toBeGreaterThanOrEqual(0);
    const end = source.indexOf("\n};\n", start);
    expect(end).toBeGreaterThan(start);
    const rows = source.slice(start, end).split("\n").slice(1);
    expect(rows).toHaveLength(IDS.length);
    /** @type {string[]} */
    const keys = [];
    let pairs = 0;
    for (const row of rows) {
      const head = /^\s*(\w+): \{(.*)\},?$/.exec(row);
      expect(head, row).not.toBeNull();
      const [, key, body] = /** @type {RegExpExecArray} */ (head);
      keys.push(key);
      const entries = [...body.matchAll(/(\w+): "mods\/factory-agents\/portraits\/([^/"]+)\/([^/"]+)\.png"/g)];
      expect(entries.map((m) => m[1]).sort(), key).toEqual([...STATES].sort());
      for (const [, stateKey, id, state] of entries) {
        expect(id, `${key}.${stateKey}`).toBe(key);
        expect(state, `${key}.${stateKey}`).toBe(stateKey);
        pairs++;
      }
    }
    expect(keys.sort()).toEqual([...IDS].sort());
    expect(pairs).toBe(IDS.length * STATES.length);
  });
});

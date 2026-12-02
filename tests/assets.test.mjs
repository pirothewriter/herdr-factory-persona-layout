// mod 코드가 참조하는 에셋(svg·png)이 실제로 있는지 검사합니다. 앱은 없는 에셋을 오류 없이 빈칸으로 그리므로
// 파일 이름이 어긋나도 `herdr-app check`로는 드러나지 않습니다. mods/ 아래 모든 mod의 .js를 훑습니다.
//
// 규칙: 에셋 경로는 `"mods/<name>/파일.svg"` 형태의 리터럴 하나로 씁니다(설정 폴더 기준).
// `${…}`나 문자열 이어 붙이기로 조립하면 이 검사가 따라갈 수 없으므로 실패시킵니다.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "..");
const EXTENSION = /\.(svg|png)$/i;
const FULL_PATH = /^mods\/[^/]+\/.+\.(svg|png)$/i;

/**
 * 소스의 문자열 리터럴. 보간이 있는 템플릿은 원문(`${…}` 포함)을 돌려준다. 주석은 세지 않는다.
 *
 * @param {string} source
 */
function literals(source) {
  /** @type {{ text: string, call: string | null }[]} */
  const found = [];
  const file = ts.createSourceFile("mod.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @param {ts.Node} node */
  const visit = (node) => {
    const template = ts.isTemplateExpression(node);
    if (template || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      const call = ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) ? parent.expression.text : null;
      found.push({ text: template ? node.getText(file).slice(1, -1) : node.text, call });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/**
 * 에셋 참조와 규칙 위반을 찾는다.
 *
 * @param {string} source
 * @param {(relative: string) => boolean} exists
 */
function scanAssets(source, exists) {
  /** @type {string[]} */
  const references = [];
  /** @type {string[]} */
  const problems = [];
  for (const { text, call } of literals(source)) {
    const inMods = text.startsWith("mods/");
    const asset = EXTENSION.test(text);
    const drawn = call === "svg" || call === "image";
    if (text.includes("${") && (asset || inMods)) problems.push(`조립한 경로: ${text}`);
    else if (inMods && text.endsWith("/")) problems.push(`조립한 경로: ${text}`);
    else if (asset && FULL_PATH.test(text)) {
      references.push(text);
      if (!exists(text)) problems.push(`없는 파일: ${text}`);
    } else if (asset && (text.includes("mods/") || (drawn && !text.startsWith("icons/")))) {
      problems.push(`mods/<name>/ 형태가 아닌 경로: ${text}`);
    }
  }
  return { references, problems };
}

/** @param {string} dir @returns {string[]} */
const jsFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : jsFiles(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });

// 검출 자체를 합성 입력으로 고정한다. 실제 참조가 0개여도 검사가 비어 있지 않음을 보장한다.
describe("scanAssets", () => {
  const exists = (/** @type {string} */ p) => p === "mods/a/ok.svg";

  it("있는 파일 참조는 통과하고 참조로 센다", () => {
    const source = `const A = { x: "mods/a/ok.svg" }; svg('mods/a/ok.svg'); image(\`mods/a/ok.svg\`);`;
    expect(scanAssets(source, exists)).toEqual({
      references: ["mods/a/ok.svg", "mods/a/ok.svg", "mods/a/ok.svg"],
      problems: [],
    });
  });

  it("없는 파일을 가리키면 실패한다(svg·png, 상수와 직접 호출 모두)", () => {
    const source = `const A = "mods/a/no.svg"; image("mods/b/no.PNG");`;
    expect(scanAssets(source, exists).problems).toEqual(["없는 파일: mods/a/no.svg", "없는 파일: mods/b/no.PNG"]);
  });

  it.each([
    "svg(`mods/a/${name}.svg`)",
    "svg(`mods/${mod}/ok.svg`)",
    "svg(`mods/a/${name}`)",
    "image(`${base}/ok.png`)",
    'svg("mods/a/" + name + ".svg")',
  ])("조립한 경로는 실패한다: %s", (source) => {
    expect(scanAssets(source, () => true).problems.length).toBeGreaterThan(0);
  });

  it.each(['svg("ok.svg")', 'image("./a/ok.png")', 'const A = "a/mods/a/ok.svg";'])(
    "설정 폴더 기준이 아닌 경로는 실패한다: %s",
    (source) => {
      expect(scanAssets(source, () => true).problems).toHaveLength(1);
    },
  );

  it("주석, 앱 기본 아이콘, 확장자 비교 문자열은 건드리지 않는다", () => {
    const source = `// "mods/a/no.svg"\n/* svg("no.svg") */\nsvg("icons/shell.svg"); name.endsWith(".svg"); const u = \`\${home}/.config/\${p}\`;`;
    expect(scanAssets(source, exists)).toEqual({ references: [], problems: [] });
  });
});

describe("mods의 에셋 참조", () => {
  it("참조하는 에셋 파일이 모두 있고 경로를 조립하지 않는다", () => {
    const files = jsFiles(path.join(repo, "mods"));
    expect(files.length).toBeGreaterThan(0);
    const problems = files.flatMap((file) =>
      scanAssets(fs.readFileSync(file, "utf8"), (relative) => fs.existsSync(path.join(repo, relative))).problems.map(
        (problem) => `${path.relative(repo, file)}: ${problem}`,
      ),
    );
    expect(problems).toEqual([]);
  });
});

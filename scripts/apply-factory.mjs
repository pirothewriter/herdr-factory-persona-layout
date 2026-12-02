// factory 항목을 설정 폴더에 적용하기 전에 복사 대상을 보여주고 확인(y/N)한 뒤 sync를 실행합니다.
// 옵션: --dry(출력만), --yes(확인 생략). 충돌 판정은 sync.mjs가 그대로 합니다.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { appHome } from "./lib.mjs";

const repo = path.resolve(import.meta.dirname, "..");
const home = appHome();
if (!fs.existsSync(home)) {
  console.error(`herdr-app 설정 폴더가 없습니다: ${home} (앱을 한 번 실행하거나 HERDR_APP_HOME을 지정하세요)`);
  process.exit(1);
}

/** @param {string} dir */
const factoryItems = (dir) =>
  fs.existsSync(path.join(repo, dir))
    ? fs
        .readdirSync(path.join(repo, dir), { withFileTypes: true })
        .filter((d) => d.name.startsWith("factory") && (dir !== "mods" || d.isDirectory()))
        .map((d) => `${dir}/${d.name}`)
    : [];

const targets = [...factoryItems("layouts"), ...factoryItems("mods")];
console.log(`대상 설정 폴더: ${home}`);
console.log("복사 대상:");
for (const t of targets) console.log(`  ${t}`);
console.log("안내: sync는 factory 외의 layouts/·mods/ 항목도 함께 복사합니다(기존 동작).");

const args = process.argv.slice(2);
if (args.includes("--dry")) process.exit(0);

if (!args.includes("--yes")) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // 입력이 닫히면(EOF) 답이 없는 것으로 보고 취소합니다.
  const answer = await Promise.race([
    rl.question("설정 폴더에 적용할까요? (y/N) "),
    new Promise((resolve) => rl.once("close", () => resolve(""))),
  ]);
  rl.close();
  if (answer.trim().toLowerCase() !== "y") {
    console.error("취소했습니다. 아무것도 쓰지 않았습니다.");
    process.exit(1);
  }
}

const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "sync.mjs")], { stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);

console.log("keys/factory.keys.json: layout:factory 섹션을 keys.json에 직접 합치세요.");

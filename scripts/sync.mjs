// 저장소의 layouts/·mods/를 herdr-app 설정 폴더로 복사합니다.
// 충돌(Herdr 기본 이름 또는 사람이 만든 이름)이 하나라도 있으면 아무것도 쓰지 않고 실패합니다.
import fs from "node:fs";
import path from "node:path";
import { MANIFEST, appHome, planSync } from "./lib.mjs";

const repo = path.resolve(import.meta.dirname, "..");
const home = appHome();
if (!fs.existsSync(home)) {
  console.error(`herdr-app 설정 폴더가 없습니다: ${home} (앱을 한 번 실행하거나 HERDR_APP_HOME을 지정하세요)`);
  process.exit(1);
}

// layouts/는 파일(json·svg), mods/는 폴더만 (mods/tsconfig.json은 저장소 전용).
/** @param {string} root @param {string} dir */
const list = (root, dir) =>
  fs.existsSync(path.join(root, dir))
    ? fs
        .readdirSync(path.join(root, dir), { withFileTypes: true })
        .filter((d) => !d.name.startsWith(".") && (dir !== "mods" || d.isDirectory()))
        .map((d) => `${dir}/${d.name}`)
    : [];

const names = [...list(repo, "layouts"), ...list(repo, "mods")];
const existing = new Set([...list(home, "layouts"), ...list(home, "mods")]);
const manifestPath = path.join(home, MANIFEST);
const owned = new Set(fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : []);

const { copy, conflicts } = planSync(names, existing, owned);
if (conflicts.length) {
  console.error(`설정 폴더에 같은 이름이 이미 있습니다(이 저장소가 쓴 것이 아님): ${conflicts.join(", ")}`);
  console.error("이름을 바꾸세요. Herdr 기본 항목은 매 시작마다 덮어써집니다.");
  process.exit(1);
}
for (const n of copy) {
  fs.cpSync(path.join(repo, n), path.join(home, n), { recursive: true, force: true });
  console.log(`복사: ${n}`);
}
fs.writeFileSync(manifestPath, JSON.stringify([...new Set([...owned, ...copy])].sort(), null, 2) + "\n");

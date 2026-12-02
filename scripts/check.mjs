// layouts/*.json이 JSON으로 읽히는지, mods/*마다 `herdr-app check`가 통과하는지 확인합니다.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repo = path.resolve(import.meta.dirname, "..");
let failed = 0;

for (const f of fs.readdirSync(path.join(repo, "layouts")).filter((n) => n.endsWith(".json"))) {
  try {
    JSON.parse(fs.readFileSync(path.join(repo, "layouts", f), "utf8"));
  } catch (e) {
    console.error(`layouts/${f}: ${/** @type {Error} */ (e).message}`);
    failed++;
  }
}

const mods = fs
  .readdirSync(path.join(repo, "mods"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
for (const m of mods) {
  const r = spawnSync("herdr-app", ["check", path.join(repo, "mods", m)], { encoding: "utf8" });
  if (r.error || r.status !== 0) {
    console.error(`mods/${m}: ${r.error?.message ?? (r.stderr || r.stdout).trim()}`);
    failed++;
  }
}

if (failed) process.exit(1);
console.log(`ok: layouts ${fs.readdirSync(path.join(repo, "layouts")).filter((n) => n.endsWith(".json")).length}, mods ${mods.length}`);

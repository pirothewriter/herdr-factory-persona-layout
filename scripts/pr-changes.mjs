// PR 변경 모델 CLI: git diff 결과를 buildChangeModel 에 넘겨 ChangeModel JSON 한 개를 표준 출력에 낸다.
// 사용: node scripts/pr-changes.mjs --repo <경로> [--base <ref>] [--flow <04-flow.json>]
// 종료 코드: 0 성공 / 2 사용 오류 / 4 git 실패. 모델 계산은 전부 buildChangeModel 에 맡긴다.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildChangeModel, parseNameStatus, validateFlow } from "../mods/factory-review/changes.js";

const MAX_SOURCE = 1024 * 1024;

/** @param {string} msg @param {number} code @returns {never} */
const die = (msg, code) => {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
};

/** @param {string} b */
const safeBase = (b) => /^[\w./-]+$/.test(b) && !b.startsWith("-") && !b.includes("..");

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ repo?: string, base?: string, flow?: string }} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k !== "--repo" && k !== "--base" && k !== "--flow") return die(`알 수 없는 옵션: ${k}`, 2);
    const v = argv[++i];
    if (v === undefined || v === "") return die(`${k}: 값이 없습니다`, 2);
    out[/** @type {"repo" | "base" | "flow"} */ (k.slice(2))] = v;
  }
  return out;
}

/** @param {string} repo @param {string[]} args */
function git(repo, args) {
  return spawnSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.repo) die("--repo 가 필요합니다", 2);
const repo = opts.repo;
if (opts.base !== undefined && !safeBase(opts.base)) die("--base: 허용되지 않는 값입니다", 2);

/** @type {string[]} */
const flowErrors = [];
/** @type {ReturnType<typeof validateFlow> | null} */
let flowResult = null;
if (opts.flow) {
  try {
    const v = validateFlow(JSON.parse(readFileSync(opts.flow, "utf8")));
    flowErrors.push(...v.errors);
    if (v.ok) flowResult = v;
  } catch (e) {
    flowErrors.push(`flow: ${opts.flow} 를 읽지 못했습니다(${e instanceof Error ? e.message : String(e)})`);
  }
}

const base = opts.base ?? flowResult?.base ?? "main";

const common = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "diff"];
const range = `${base}...HEAD`;
const num = git(repo, [...common, "--numstat", "-M", range]);
const ns = git(repo, [...common, "--name-status", "-M", range]);
for (const r of [num, ns]) {
  if (r.error || r.status !== 0) {
    const text = r.error ? r.error.message : r.stderr;
    die(text.split(/\r?\n/).find((l) => l.trim()) ?? "git 실행에 실패했습니다", 4);
  }
}
const headRes = git(repo, ["rev-parse", "--short", "HEAD"]);
const head = headRes.status === 0 && headRes.stdout.trim() ? headRes.stdout.trim() : "HEAD";

// 삭제된 파일은 디스크에 없으므로 빈 소스로 취급해 errors 를 오염시키지 않는다.
const deleted = new Set(parseNameStatus(ns.stdout).filter((x) => x.status === "D").map((x) => x.path));

/** @param {string} p @returns {string | null} */
const readFile = (p) => {
  if (deleted.has(p)) return "";
  try {
    const text = readFileSync(join(repo, p), "utf8");
    return text.length > MAX_SOURCE ? null : text;
  } catch {
    return null;
  }
};

const model = buildChangeModel({
  base,
  head,
  numstat: num.stdout,
  nameStatus: ns.stdout,
  readFile,
  flow: flowResult ? { flow: flowResult.flow, states: flowResult.states, unverified: flowResult.unverified } : null,
});
model.errors.push(...flowErrors);
process.stdout.write(`${JSON.stringify(model)}\n`);

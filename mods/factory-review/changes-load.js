// factory-review의 PR 변경 로더: 앱의 exec·readTextFile 을 함수로 주입받아 ChangeModel 을 만든다.
// 순수 모듈(herdr import 없음), 상태 없음, 예외를 던지지 않는다. 모든 실패는 noRepo 또는 model.errors 로 간다.
import { buildChangeModel, parseNameStatus, parseNumstat, validateFlow } from "./changes.js";
import { isSafeSlug } from "./tasks.js";

/** exec 가 stdout 을 8 MiB 에서 잘라 낸다(잘렸다는 표시 없음, Task 1.1 실측). */
const STDOUT_LIMIT = 8 * 1024 * 1024;
const READ_BATCH = 8;

/**
 * git ref(브랜치) 이름으로 안전한가. 옵션·범위 주입을 막는다.
 * @param {unknown} value
 * @returns {value is string}
 */
export function isSafeRef(value) {
  return typeof value === "string" && value.length >= 1 && value.length <= 200 && /^[\w./-]+$/.test(value) && !value.startsWith("-") && !value.includes("..");
}

/**
 * cwd 로 쓸 저장소 경로로 안전한가(비어 있지 않음, 제어 문자·`..` 구간 없음, 500자 이하).
 * @param {unknown} value
 * @returns {value is string}
 */
export function isSafeRepoPath(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 500) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  return !value.split(/[\\/]/).includes("..");
}

/**
 * 변경을 읽을 저장소(worktree) 경로. repoProp 이 안전하면 그것, 아니면 `<factory>/.worktrees/<unit>/<slug>`. unit·slug 가 위험하면 null.
 * @param {{ factory: string, unit?: string, slug: string, repoProp?: string }} p
 * @returns {string | null}
 */
export function repoPathFor({ factory, unit, slug, repoProp }) {
  const u = unit ?? "herdr-custom-ui";
  if (typeof u !== "string" || !/^[\w-]+$/.test(u) || !isPlainSlug(slug)) return null;
  if (isSafeRepoPath(repoProp)) return repoProp;
  if (typeof factory !== "string" || factory === "") return null;
  return `${factory.replace(/[\\/]+$/, "")}/.worktrees/${u}/${slug}`;
}

/** isSafeSlug(경로 안전)에 더해 셸 메타 문자(`;` `$` `(` 등)를 거른다. slug 는 한글 가능: 글자·숫자·`_`·`.`·`-` 만. @param {unknown} slug */
const isPlainSlug = (slug) => isSafeSlug(slug) && /^[\p{L}\p{N}_.-]+$/u.test(slug);

/** @param {unknown} e */
const msgOf = (e) => (e instanceof Error ? e.message : String(e));

/** @param {string} path */
const isJs = (path) => /\.m?js$/.test(path);

/**
 * @param {{
 *   exec: (cmd: string, args: string[], opts: { cwd: string, timeout?: number }) => Promise<{ code: number, stdout: string, stderr: string }>,
 *   readTextFile: (path: string) => Promise<string | null>,
 *   factory: string, unit?: string, slug: string, repoProp?: string, baseProp?: string, timeout?: number,
 *   readFlow?: () => Promise<string | null>,
 * }} p readFlow 를 주면 04-flow.json 을 readTextFile 대신 그것으로 읽는다.
 * @returns {Promise<{ phase: "ready" | "noRepo", model?: import("./changes.js").ChangeModel, reason?: string }>}
 */
export async function loadChanges(p) {
  try {
    return await load(p);
  } catch (e) {
    return { phase: "noRepo", reason: `변경을 읽지 못했습니다(${msgOf(e)})` };
  }
}

/** @param {Parameters<typeof loadChanges>[0]} p @returns {ReturnType<typeof loadChanges>} */
async function load(p) {
  const { exec, readTextFile, factory, unit, slug, repoProp, baseProp, timeout, readFlow } = p;
  const repo = repoPathFor({ factory, unit, slug, repoProp });
  // repoPathFor 는 repoProp 이 있어도 unit·slug 를 먼저 검사한다(slug 는 flow 경로에도 쓰인다).
  if (repo === null) return { phase: "noRepo", reason: "저장소 경로가 안전하지 않습니다" };

  /** @type {string[]} */
  const errors = [];
  /** @type {{ flow: import("./changes.js").FlowStep[], states: import("./changes.js").FlowState[], unverified: string[] } | null} */
  let flow = null;
  /** @type {string | null} */
  let flowBase = null;
  const flowName = "04-flow.json";
  try {
    const text = typeof readFlow === "function" ? await readFlow() : await readTextFile(`${factory.replace(/[\\/]+$/, "")}/doc/specs/${slug}/${flowName}`);
    if (typeof text === "string") {
      /** @type {unknown} */
      let json;
      let parsedOk = true;
      try {
        json = JSON.parse(text);
      } catch (e) {
        parsedOk = false;
        errors.push(`${flowName}: JSON 을 읽지 못했습니다(${msgOf(e)})`);
      }
      if (parsedOk) {
        const v = validateFlow(json);
        errors.push(...v.errors.map((m) => `${flowName}: ${m}`));
        if (v.ok) {
          flow = { flow: v.flow, states: v.states, unverified: v.unverified };
          flowBase = v.base;
        }
      }
    }
  } catch (e) {
    errors.push(`${flowName}: 읽지 못했습니다(${msgOf(e)})`);
  }

  // flow 의 base 는 validateFlow 가 이미 걸렀다(안전하지 않으면 없는 것). baseProp 은 지정됐는데 위험하면 main 으로 폴백하지 않고 중단한다.
  if (flowBase === null && baseProp !== undefined && baseProp !== "" && !isSafeRef(baseProp)) return { phase: "noRepo", reason: "기준 브랜치 이름이 안전하지 않습니다" };
  const base = flowBase ?? (baseProp ? baseProp : "main");

  /** @param {string} mode */
  const git = (mode) =>
    exec("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "diff", mode, "-M", `${base}...HEAD`], { cwd: repo, ...(timeout !== undefined ? { timeout } : {}) });
  /** @type {string[]} */
  const out = [];
  for (const mode of ["--numstat", "--name-status"]) {
    /** @type {{ code: number, stdout: string, stderr: string }} */
    let r;
    try {
      r = await git(mode);
    } catch (e) {
      return { phase: "noRepo", reason: /took longer|timeout/i.test(msgOf(e)) ? "git 실행 시간이 초과되었습니다" : "worktree가 없습니다" };
    }
    if (typeof r !== "object" || r === null) return { phase: "noRepo", reason: "변경을 읽지 못했습니다" };
    if (r.code !== 0) {
      const first = typeof r.stderr === "string" ? r.stderr.split(/\r?\n/).find((l) => l.trim() !== "") : undefined;
      return { phase: "noRepo", reason: first ? first.trim() : "변경을 읽지 못했습니다" };
    }
    const stdout = typeof r.stdout === "string" ? r.stdout : "";
    if (stdout.length >= STDOUT_LIMIT) return { phase: "noRepo", reason: "변경 목록이 너무 큽니다" };
    out.push(stdout);
  }
  const [numstat, nameStatus] = out;

  // buildChangeModel 의 readFile 은 동기이므로 본문을 먼저 모두 읽어 Map 에 담는다. 삭제(D)된 파일은 디스크에 없으므로 읽지 않고 ""로 둔다.
  const deleted = new Set(parseNameStatus(nameStatus).filter((x) => x.status === "D").map((x) => x.path));
  const paths = [...new Set([...parseNumstat(numstat).map((x) => x.path), ...parseNameStatus(nameStatus).map((x) => x.path)])].filter(isJs);
  /** @type {Map<string, string>} */
  const bodies = new Map();
  const toRead = paths.filter((x) => {
    if (deleted.has(x)) {
      bodies.set(x, "");
      return false;
    }
    return true;
  });
  for (let i = 0; i < toRead.length; i += READ_BATCH) {
    await Promise.all(
      toRead.slice(i, i + READ_BATCH).map(async (x) => {
        try {
          const text = await readTextFile(`${repo}/${x}`);
          if (typeof text === "string") bodies.set(x, text);
        } catch {
          // 읽지 못한 파일은 Map 에 없음 → buildChangeModel 이 errors 에 기록한다.
        }
      }),
    );
  }

  const model = buildChangeModel({ base, numstat, nameStatus, readFile: (x) => bodies.get(x) ?? null, flow });
  model.errors.unshift(...errors);
  return { phase: "ready", model };
}

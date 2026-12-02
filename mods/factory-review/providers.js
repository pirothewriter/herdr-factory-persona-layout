// factory-review의 provider: 증거 파일(local-evidence)과 github 자리표시자. 파일 읽기는 ctx.read로 주입받는다.
// 같은 mod 폴더의 tasks.js·evidence.js 외에는 import하지 않고, 어떤 입력에도 예외를 던지지 않는다.
import { buildModel, projectEvidence } from "./evidence.js";
import { isSafeSlug, parseRuns, parseTasksMd } from "./tasks.js";

/** @typedef {import("./evidence.js").ReviewModel} ReviewModel */
/** @typedef {import("./evidence.js").TaskReview} TaskReview */
/**
 * `read`는 파일이 없으면 null, 읽을 수 없으면 reject(1 MiB 초과는 메시지에 `exceeds 1 MiB`).
 * `today`는 호출자가 주는 현지 날짜 `YYYYMMDD`(없거나 형식이 틀리면 런 로그를 읽지 않는다).
 * @typedef {{ factory: string, slug: string, today?: string, read: (path: string) => Promise<string|null> }} ProviderContext
 */
/** @typedef {{ id: "local-evidence"|"github", load: (ctx: ProviderContext) => Promise<ReviewModel> }} Provider */

/** 한 번에 읽는 증거 파일 수(동시 읽기는 이 레포에서 시험된 적 없어 묶음 단위로 순차) */
const BATCH = 4;

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * @param {"local-evidence"|"github"} source
 * @param {string} slug
 * @param {string[]} notes
 * @returns {ReviewModel}
 */
const emptyModel = (source, slug, notes) => buildModel({ source, slug, title: slug, tasks: [], escalations: 0, notes });

/**
 * read를 부르되 동기 throw·reject를 값으로 바꾼다.
 * @param {ProviderContext} ctx
 * @param {string} path
 * @returns {Promise<{ text: string|null } | { error: string }>}
 */
async function safeRead(ctx, path) {
  try {
    return { text: await ctx.read(path) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** @type {Provider} */
export const localEvidence = {
  id: "local-evidence",
  async load(ctx) {
    const slug = isRecord(ctx) && typeof ctx.slug === "string" ? ctx.slug : "";
    if (!isRecord(ctx) || typeof ctx.factory !== "string" || typeof ctx.read !== "function" || !isSafeSlug(slug)) {
      return emptyModel("local-evidence", slug, ["안전하지 않은 slug"]);
    }
    const root = ctx.factory.replace(/[\\/]+$/, "");

    const tasksRead = await safeRead(ctx, `${root}/doc/specs/${slug}/03-tasks.md`);
    if ("error" in tasksRead) return emptyModel("local-evidence", slug, ["03-tasks.md 읽지 못함"]);
    if (tasksRead.text === null) return emptyModel("local-evidence", slug, ["03-tasks.md 없음"]);
    const metas = parseTasksMd(tasksRead.text);

    /** @type {string[]} */
    const notes = [];
    /** @type {TaskReview[]} */
    const tasks = [];
    for (let i = 0; i < metas.length; i += BATCH) {
      const batch = metas.slice(i, i + BATCH);
      const results = await Promise.all(batch.map((m) => safeRead(ctx, `${root}/logs/evidence/${slug}/${m.id}.json`)));
      batch.forEach((meta, k) => {
        const r = results[k];
        /** @type {unknown} */
        let json = null;
        if ("error" in r) {
          notes.push(r.error.includes("exceeds 1 MiB") ? `${meta.id}: 너무 큼` : `${meta.id}: 읽지 못함`);
        } else if (r.text !== null) {
          try {
            json = JSON.parse(r.text);
          } catch {
            notes.push(`${meta.id}: 읽지 못함`);
          }
        }
        tasks.push(projectEvidence(json, meta));
      });
    }

    let escalations = 0;
    if (typeof ctx.today === "string" && /^\d{8}$/.test(ctx.today)) {
      const runs = await safeRead(ctx, `${root}/logs/runs/${ctx.today}.jsonl`);
      if ("error" in runs) notes.push("escalation 읽지 못함");
      else if (runs.text !== null) {
        const counts = parseRuns(runs.text).escalations;
        escalations = Object.prototype.hasOwnProperty.call(counts, slug) ? counts[slug] : 0;
      }
    }

    // 무시한 지적 건수 문구는 buildModel이 이미 덧붙이므로 여기서 쓰지 않는다.
    return buildModel({ source: "local-evidence", slug, title: slug, tasks, escalations, notes });
  },
};

/** @type {Provider} */
export const github = {
  id: "github",
  async load() {
    return emptyModel("github", "", ["github provider 미설정"]);
  },
};

/** @type {Record<string, "READY"|"BLOCKED">} */
const DECISION_LABELS = { APPROVED: "READY", CHANGES_REQUESTED: "BLOCKED" };

/**
 * 합성(gh 실제 형식 미확인): 합성 입력 `{number, title, reviewDecision, files: [{path}], reviews: [{state, body}]}`을
 * 모델로 바꾼다. `gh`의 실제 출력 필드는 확인하지 못했으므로 실제 형식을 지난다고 주장하지 않는다.
 * reviews는 읽지 않고 task는 비운다. 알 수 없는 입력은 EMPTY 안내 모델.
 * @param {unknown} pr
 * @returns {ReviewModel}
 */
export function fromGithubPr(pr) {
  if (!isRecord(pr)) return emptyModel("github", "", ["PR 정보 없음"]);
  const slug = typeof pr.number === "number" && Number.isFinite(pr.number) ? String(pr.number) : "";
  const decision = typeof pr.reviewDecision === "string" ? pr.reviewDecision : null;
  const label = decision !== null && Object.prototype.hasOwnProperty.call(DECISION_LABELS, decision) ? DECISION_LABELS[decision] : "IN_PROGRESS";
  const files = Array.isArray(pr.files)
    ? pr.files.flatMap((f) => (isRecord(f) && typeof f.path === "string" && f.path !== "" ? [f.path] : []))
    : [];
  const base = buildModel({ source: "github", slug, title: typeof pr.title === "string" ? pr.title : slug, tasks: [], escalations: 0, notes: [] });
  return { ...base, verdict: { label, reason: `reviewDecision ${decision ?? "없음"}` }, files: [...new Set(files)].sort() };
}

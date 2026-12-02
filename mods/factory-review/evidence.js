// factory-review의 순수 로직: 증거 JSON 정규화, 지적 추출, slug 전체 판정.
// import가 없고 어떤 입력에도 예외를 던지지 않는다(잘못된 타입은 안전한 기본값). 타입은 이 파일이 소유한다.

/** @typedef {"P0"|"P1"|"P2"} Severity */
/** @typedef {"open"|"fixed"|"deferred"} FindingStatus */
/**
 * @typedef {{ sev: Severity, text: string, file?: string, line?: number,
 *             status: FindingStatus, task: string, level: string,
 *             origin: "structured"|"note", at?: string }} Finding
 */
/** @typedef {"pending"|"in_progress"|"completed"|"blocked"} TaskStatus */
/** @typedef {"L0'"|"L1"|"L2"|"L3"|"human"} Stage */
/**
 * `changedFiles`(마지막 green 시도의 changed_files)와 `dropped`(무시한 지적 수)는 명세 타입에 더한 필드다.
 * `files`는 `changedFiles`의 개수, `answer`는 마지막 리뷰 판정의 원래 답이다.
 * @typedef {{ id: string, title: string, status: TaskStatus, failures: number,
 *             stage: Stage|null, answer: string|null, review: "pass"|"fix"|"none",
 *             strength: { required: string|null, achieved: string|null },
 *             redGreen: "red→green"|"green"|"n/a"|"none", files: number,
 *             findings: Finding[], rounds: number,
 *             changedFiles?: string[], dropped?: number }} TaskReview
 */
/** @typedef {"BLOCKED"|"IN_PROGRESS"|"READY"|"EMPTY"} VerdictLabel */
/**
 * @typedef {{ source: "local-evidence"|"github", slug: string, title: string,
 *             verdict: { label: VerdictLabel, reason: string },
 *             tasks: TaskReview[], files: string[],
 *             stats: { done: number, total: number, open: Record<Severity, number>,
 *                      failures: number, escalations: number },
 *             notes: string[] }} ReviewModel
 */

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** 상속 속성(`constructor` 등)을 읽지 않는 own 속성 읽기 @param {Record<string, unknown>} o @param {string} k */
const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/** @param {unknown} v @returns {string|null} */
const strOrNull = (v) => (typeof v === "string" ? v : null);

/** @type {Map<string, number>} */
const STAGE_RANK = new Map([["L0'", 0], ["L1", 1], ["L2", 2], ["L3", 3], ["human", 4]]);
/** 리뷰 성격의 판정 레벨 */
const REVIEW_LEVELS = new Set(["L2", "L3", "human"]);
const PASS_ANSWERS = new Set(["mergeable", "approve"]);
const FIX_ANSWERS = new Set(["fix-then-merge", "rework"]);
const SEVERITIES = new Set(["P0", "P1", "P2"]);
const STATUSES = new Set(["open", "fixed", "deferred"]);
const TASK_STATUSES = new Set(["pending", "in_progress", "completed", "blocked"]);

/**
 * judgments[]를 읽는 순서로 돌려준다. 모든 항목에 문자열 `at`이 있으면 오름차순(안정 정렬), 아니면 배열 순서.
 * @param {unknown} json
 * @returns {Record<string, unknown>[]}
 */
function orderedJudgments(json) {
  const raw = isRecord(json) ? own(json, "judgments") : undefined;
  const list = Array.isArray(raw) ? raw.filter(isRecord) : [];
  if (list.length > 0 && list.every((x) => typeof x.at === "string")) {
    return [...list].sort((a, b) => {
      const x = /** @type {string} */ (a.at);
      const y = /** @type {string} */ (b.at);
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }
  return list;
}

/** @param {unknown} v */
const attemptsOf = (v) => (isRecord(v) && Array.isArray(own(v, "attempts")) ? /** @type {unknown[]} */ (own(v, "attempts")).filter(isRecord) : []);

/** @param {Record<string, unknown>} a */
const allPass = (a) => {
  const c = a.commands;
  return Array.isArray(c) && c.every((x) => isRecord(x) && x.status === "pass");
};

/**
 * @param {unknown} json
 * @param {Record<string, unknown>[]} attempts
 * @returns {TaskReview["redGreen"]}
 */
function redGreenOf(json, attempts) {
  const check = isRecord(json) ? own(json, "check") : undefined;
  if (isRecord(check) && check.kind === "n/a") return "n/a";
  const firstRed = attempts.findIndex((a) => a.expect === "red");
  if (firstRed >= 0 && attempts.some((a, i) => i > firstRed && a.expect === "green" && allPass(a))) return "red→green";
  if (firstRed < 0 && attempts.some((a) => a.expect === "green")) return "green";
  return "none";
}

/**
 * 판정 한 개에서 지적을 뽑는다. `findings`가 배열이면 구조화(잘못된 항목은 버리고 dropped로 센다),
 * 배열이 아니고 `note`가 문자열이면 note 전체를 한 건으로(심각도 단어가 없으면 지적 없음).
 * @param {unknown} judgment
 * @param {string} task
 * @returns {{ findings: Finding[], dropped: number }}
 */
export function extractFindings(judgment, task) {
  /** @type {Finding[]} */
  const findings = [];
  if (!isRecord(judgment)) return { findings, dropped: 0 };
  const level = strOrNull(judgment.level) ?? "";
  const at = strOrNull(judgment.at);
  const raw = judgment.findings;
  if (Array.isArray(raw)) {
    let dropped = 0;
    for (const item of raw) {
      if (
        !isRecord(item) ||
        typeof item.sev !== "string" || !SEVERITIES.has(item.sev) ||
        typeof item.text !== "string" || item.text.trim() === "" ||
        typeof item.status !== "string" || !STATUSES.has(item.status) ||
        (item.file !== undefined && typeof item.file !== "string") ||
        (item.line !== undefined && !(typeof item.line === "number" && Number.isInteger(item.line) && item.line > 0))
      ) {
        dropped++;
        continue;
      }
      /** @type {Finding} */
      const f = {
        sev: /** @type {Severity} */ (item.sev),
        text: item.text,
        status: /** @type {FindingStatus} */ (item.status),
        task,
        level,
        origin: "structured",
      };
      if (typeof item.file === "string") f.file = item.file;
      if (typeof item.line === "number") f.line = item.line;
      if (at !== null) f.at = at;
      findings.push(f);
    }
    return { findings, dropped };
  }
  const note = judgment.note;
  if (typeof note === "string") {
    // "P0 없음"·"P0 해소"·"P0 0건"·"P1 보류"처럼 부정·해소·보류가 바로 뒤따르는 단어는 건너뛴다
    const m = /\bP[012]\b(?!\s*(?:없음|해소|0건|보류))/.exec(note);
    if (m) {
      /** @type {Finding} */
      const f = { sev: /** @type {Severity} */ (m[0]), text: note, status: "open", task, level, origin: "note" };
      if (at !== null) f.at = at;
      findings.push(f);
    }
  }
  return { findings, dropped: 0 };
}

/**
 * 한 task의 지적을 팩토리 review_findings와 같은 규칙으로 정규화한다: 같은 text의 구조화 지적은
 * 마지막 판정의 상태·내용 한 건으로 합치고(처음 위치 유지), note 지적은 그대로 둔다. 입력 순서를 지킨다.
 * @param {Finding[]} findings
 * @returns {Finding[]}
 */
export function normalizeFindings(findings) {
  /** @type {Finding[]} */
  const out = [];
  /** @type {Map<string, number>} */
  const index = new Map();
  for (const f of Array.isArray(findings) ? findings : []) {
    if (!isRecord(f)) continue;
    if (f.origin !== "structured") {
      out.push(f);
      continue;
    }
    const at = index.get(f.text);
    if (at === undefined) {
      index.set(f.text, out.length);
      out.push(f);
    } else {
      out[at] = f;
    }
  }
  return out;
}

/**
 * 증거 JSON 한 개를 TaskReview로 정규화한다.
 * @param {unknown} json
 * @param {{ id: string, title: string, status: TaskStatus, failures: number }} meta
 * @returns {TaskReview}
 */
export function projectEvidence(json, meta) {
  /** @type {Record<string, unknown>} */
  const m = isRecord(meta) ? meta : {};
  const id = typeof m.id === "string" ? m.id : "";
  const judgments = orderedJudgments(json);

  let rank = -1;
  /** @type {Stage|null} */
  let stage = null;
  /** @type {Record<string, unknown>|null} */
  let lastReview = null;
  let rounds = 0;
  /** @type {Finding[]} */
  const findings = [];
  let dropped = 0;
  for (const jd of judgments) {
    const level = typeof jd.level === "string" ? jd.level : "";
    const r = STAGE_RANK.get(level);
    if (r !== undefined && r > rank) {
      rank = r;
      stage = /** @type {Stage} */ (level);
    }
    if (REVIEW_LEVELS.has(level)) lastReview = jd;
    if (level === "L2" || level === "L3") rounds++;
    const ex = extractFindings(jd, id);
    findings.push(...ex.findings);
    dropped += ex.dropped;
  }
  const answer = lastReview ? strOrNull(lastReview.answer) : null;
  /** @type {TaskReview["review"]} */
  const review = answer !== null && PASS_ANSWERS.has(answer) ? "pass" : answer !== null && FIX_ANSWERS.has(answer) ? "fix" : "none";

  const root = isRecord(json) ? json : {};
  const strength = isRecord(root.strength) ? root.strength : {};
  const attempts = attemptsOf(json);
  const greens = attempts.filter((a) => a.expect === "green");
  const lastGreen = greens.length > 0 ? greens[greens.length - 1] : null;
  const changedFiles = lastGreen && Array.isArray(lastGreen.changed_files) ? lastGreen.changed_files.filter((f) => typeof f === "string") : [];

  const failures = typeof m.failures === "number" && Number.isFinite(m.failures) && m.failures >= 0 ? Math.floor(m.failures) : 0;
  return {
    id,
    title: typeof m.title === "string" ? m.title : "",
    status: typeof m.status === "string" && TASK_STATUSES.has(m.status) ? /** @type {TaskStatus} */ (m.status) : "pending",
    failures,
    stage,
    answer,
    review,
    strength: { required: strOrNull(root.required_strength), achieved: strOrNull(strength.achieved) },
    redGreen: redGreenOf(json, attempts),
    files: changedFiles.length,
    findings: normalizeFindings(findings),
    rounds,
    changedFiles,
    dropped,
  };
}

/** 숫자 구간별 비교(`2.4` < `2.10`)로 task id를 정렬하는 비교 함수 @param {string} a @param {string} b */
const compareIds = (a, b) => {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
};

/**
 * 정규화(마지막 판정이 상태를 정한다) 뒤에도 구조화 open인 지적만 센다.
 * @param {Finding[]} findings
 * @returns {Finding[]}
 */
function openFindings(findings) {
  return normalizeFindings(findings).filter((f) => f.origin === "structured" && f.status === "open");
}

/**
 * task들로 ReviewModel을 만든다. 건수·판정은 구조화 지적만 쓰고 note 지적과 fixed·deferred는 막지 않는다.
 * @param {{ source: "local-evidence"|"github", slug: string, title: string, tasks: TaskReview[], escalations: number, notes: string[] }} input
 * @returns {ReviewModel}
 */
export function buildModel(input) {
  /** @type {Record<string, unknown>} */
  const inp = isRecord(input) ? input : {};
  const rawTasks = /** @type {unknown} */ (inp.tasks);
  const tasks = /** @type {TaskReview[]} */ (Array.isArray(rawTasks) ? rawTasks.filter(isRecord) : []);
  const notes = Array.isArray(inp.notes) ? inp.notes.filter((n) => typeof n === "string") : [];

  /** @type {Record<Severity, number>} */
  const open = { P0: 0, P1: 0, P2: 0 };
  let failures = 0;
  let done = 0;
  let dropped = 0;
  /** @type {Set<string>} */
  const files = new Set();
  /** @type {TaskReview[]} */
  const fixTasks = [];
  for (const t of tasks) {
    const list = Array.isArray(t.findings) ? t.findings.filter(isRecord) : [];
    for (const f of openFindings(list)) if (SEVERITIES.has(f.sev)) open[f.sev]++;
    if (typeof t.failures === "number" && Number.isFinite(t.failures) && t.failures > 0) failures += t.failures;
    if (t.status === "completed") done++;
    if (typeof t.dropped === "number" && t.dropped > 0) dropped += t.dropped;
    if (Array.isArray(t.changedFiles)) for (const f of t.changedFiles) if (typeof f === "string") files.add(f);
    if (t.review === "fix") fixTasks.push(t);
  }
  if (dropped > 0) notes.push(`무시한 지적 ${dropped}건`);

  const total = tasks.length;
  /** @type {{ label: VerdictLabel, reason: string }} */
  let verdict;
  if (open.P0 > 0 || fixTasks.length > 0) {
    /** @type {string[]} */
    const parts = [];
    if (open.P0 > 0) parts.push(`열린 P0 ${open.P0}건`);
    if (fixTasks.length > 0) {
      const first = [...fixTasks].sort((a, b) => compareIds(String(a.id), String(b.id)))[0];
      parts.push(`${String(first.id)} 최신 판정 ${typeof first.answer === "string" ? first.answer : "fix"}`);
    }
    verdict = { label: "BLOCKED", reason: parts.join(" · ") };
  } else if (total === 0) {
    verdict = { label: "EMPTY", reason: "task가 없습니다" };
  } else if (done < total) {
    verdict = { label: "IN_PROGRESS", reason: `진행 중 ${done}/${total}` };
  } else {
    verdict = { label: "READY", reason: "모두 완료 — 사람 검토 대기" };
  }

  const esc = inp.escalations;
  return {
    source: inp.source === "github" ? "github" : "local-evidence",
    slug: typeof inp.slug === "string" ? inp.slug : "",
    title: typeof inp.title === "string" ? inp.title : "",
    verdict,
    tasks,
    files: [...files].sort(),
    stats: { done, total, open, failures, escalations: typeof esc === "number" && Number.isFinite(esc) && esc > 0 ? Math.floor(esc) : 0 },
    notes,
  };
}

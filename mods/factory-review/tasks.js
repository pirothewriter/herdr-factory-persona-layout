// factory-review의 순수 파싱: 03-tasks.md·런 로그(JSONL)·slug 검사. import 없음, 어떤 입력에도 예외를 던지지 않는다.

/** @typedef {"pending" | "in_progress" | "completed" | "blocked"} TaskStatus */

/** @type {[string, TaskStatus][]} */
const MARKS = [
  ["⏳", "pending"],
  ["🔄", "in_progress"],
  ["✅", "completed"],
  ["⛔", "blocked"],
];

/**
 * `### Task X.Y: 제목` 블록에서 상태·실패 횟수를 읽는다. 줄 첫머리의 첫 `**Status:**`만 인정한다.
 * @param {unknown} md
 * @returns {{ id: string, title: string, status: TaskStatus, failures: number }[]}
 */
export function parseTasksMd(md) {
  if (typeof md !== "string") return [];
  /** @type {{ id: string, title: string, status: TaskStatus, failures: number }[]} */
  const tasks = [];
  /** @type {{ id: string, title: string, status: TaskStatus, failures: number } | null} */
  let cur = null;
  let seenStatus = false;
  let seenFailures = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^#{1,3} /.test(line)) {
      const m = /^### Task (\S+?):[ \t]*(.*)$/.exec(line);
      if (m && /^\d+\.\d+$/.test(m[1]) && !tasks.some((t) => t.id === m[1])) {
        cur = { id: m[1], title: m[2].trim(), status: "pending", failures: 0 };
        tasks.push(cur);
      } else {
        cur = null;
      }
      seenStatus = false;
      seenFailures = false;
      continue;
    }
    if (!cur) continue;
    if (!seenStatus && line.startsWith("**Status:**")) {
      seenStatus = true;
      const rest = line.slice("**Status:**".length).trim();
      const hit = MARKS.find(([mark]) => rest.startsWith(mark));
      if (hit) cur.status = hit[1];
    } else if (!seenFailures && line.startsWith("**Verify Failures:**")) {
      seenFailures = true;
      const m = /^\s*(\d+)(?!\S)/.exec(line.slice("**Verify Failures:**".length));
      if (m) cur.failures = Number(m[1]);
    }
  }
  return tasks;
}

/**
 * 런 로그를 읽어 slug별 마지막 이벤트 시각(줄 순서 기준, 최신순)과 escalation 수를 낸다.
 * @param {unknown} text
 * @returns {{ slugs: { slug: string, lastTs: string }[], escalations: Record<string, number> }}
 */
export function parseRuns(text) {
  /** @type {Map<string, string>} */
  const last = new Map();
  /** @type {Map<string, number>} */
  const counts = new Map();
  if (typeof text === "string") {
    for (const line of text.split("\n")) {
      /** @type {unknown} */
      let v;
      try {
        v = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof v !== "object" || v === null) continue;
      const o = /** @type {Record<string, unknown>} */ (v);
      if (typeof o.ts !== "string" || typeof o.event !== "string" || typeof o.slug !== "string") continue;
      last.set(o.slug, o.ts);
      if (o.event === "escalation") counts.set(o.slug, (counts.get(o.slug) ?? 0) + 1);
    }
  }
  const slugs = [...last].map(([slug, lastTs]) => ({ slug, lastTs }));
  slugs.sort((a, b) => (a.lastTs < b.lastTs ? 1 : a.lastTs > b.lastTs ? -1 : 0));
  /** @type {Record<string, number>} */
  const escalations = {};
  for (const [slug, n] of counts) Object.defineProperty(escalations, slug, { value: n, enumerable: true, writable: true, configurable: true });
  return { slugs, escalations };
}

/**
 * 파일 경로에 쓸 수 있는 안전한 slug인가(factory-status의 isSafeSlug보다 엄격).
 * @param {unknown} slug
 * @returns {slug is string}
 */
export function isSafeSlug(slug) {
  return (
    typeof slug === "string" &&
    slug.length >= 1 &&
    slug.length <= 120 &&
    slug !== "." &&
    !slug.endsWith(".") &&
    !/[\s/\\:*?"<>|\x00-\x1f\x7f]|\.\./.test(slug) &&
    !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(slug) &&
    !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(slug)
  );
}

/**
 * props.slug가 안전하면 그것, 아니면 최신 slug, 없으면 null.
 * @param {unknown} slugs `parseRuns().slugs`(최신순)
 * @param {unknown} props
 * @returns {string | null}
 */
export function pickSlug(slugs, props) {
  const fixed = typeof props === "object" && props !== null ? /** @type {Record<string, unknown>} */ (props).slug : undefined;
  if (isSafeSlug(fixed)) return fixed;
  if (Array.isArray(slugs)) {
    for (const s of slugs) {
      const slug = typeof s === "object" && s !== null ? /** @type {Record<string, unknown>} */ (s).slug : undefined;
      if (isSafeSlug(slug)) return slug;
    }
  }
  return null;
}

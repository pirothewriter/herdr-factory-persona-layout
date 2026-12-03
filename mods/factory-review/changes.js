// factory-review의 PR 변경 시각화용 순수 로직: git numstat/name-status 파싱, 분류·요약·그룹, flow JSON 검증.
// import 없음, 어떤 입력에도 예외를 던지지 않는다. 모든 텍스트는 평문으로 다룬다(마크다운·HTML·링크 해석 없음).
// 이 파일이 ChangeFile·ChangeModel 타입을 소유한다(후속 task가 같은 파일에 함수를 추가).

/** @typedef {"A" | "M" | "D" | "R"} ChangeStatus */
/** @typedef {"data" | "test" | "modified" | "feature" | "added"} ChangeKind */

/**
 * 변경 파일 한 건. classify 가 kind·featureDir 를 채운다.
 * @typedef {object} ChangeFile
 * @property {string} path 새 경로
 * @property {string} [oldPath] 이름 변경 전 경로
 * @property {ChangeStatus} status
 * @property {number} add
 * @property {number} del
 * @property {boolean} [binary]
 * @property {ChangeKind} [kind]
 * @property {string} [featureDir] kind 가 feature 일 때 앞 두 디렉터리
 */

/**
 * @typedef {object} ChangeGroup
 * @property {"feature" | "added" | "modified" | "test"} id
 * @property {string} label
 * @property {string} [featureDir]
 * @property {string[]} files 변경 줄 수(add+del) 큰 순
 * @property {number} add
 * @property {number} del
 */

/**
 * @typedef {object} ChangeTotals
 * @property {number} files
 * @property {number} add
 * @property {number} del
 * @property {number} featureDirs
 * @property {number} modified
 * @property {number} tests test+data 파일 수
 */

/**
 * @typedef {object} FlowStep
 * @property {string} text
 * @property {string[]} [files]
 * @property {boolean} [loop]
 */

/** @typedef {{ from: string, to: string, label?: string }} FlowState */

/**
 * 읽는 순서 한 항목. role 은 이 모듈에서 채우지 않는다(화면이 파일명 규칙 사전으로 채운다).
 * untested 는 "이 PR에서 바뀐 테스트가 없다"는 사실만 뜻한다. 기존 테스트가 덮고 있을 수 있어 "테스트가 없다"는 뜻이 아니다.
 * @typedef {object} ReadingItem
 * @property {string} path
 * @property {string} [role]
 * @property {string | null} test 짝이 된 변경 테스트 경로
 * @property {boolean} untested 변경된 JS 소스인데 이 PR에서 바뀐 짝 테스트가 없음
 * @property {boolean} [cycle] 의존 순환에 걸려 경로순으로 붙은 항목
 */

/**
 * 화면·PR 본문이 공유하는 변경 모델.
 * @typedef {object} ChangeModel
 * @property {string} base
 * @property {string} head
 * @property {ChangeTotals} totals
 * @property {string} summary
 * @property {(ChangeFile & { kind: ChangeKind })[]} files
 * @property {ChangeGroup[]} groups
 * @property {{ nodes: { path: string, kind: string }[], edges: { from: string, to: string }[], externals: string[] }} modules
 * @property {ReadingItem[]} reading
 * @property {FlowStep[] | null} flow
 * @property {FlowState[] | null} states
 * @property {string[]} unverified
 * @property {string[]} errors 일부 입력을 못 읽은 이유
 */

/**
 * `git diff --numstat -M` 출력을 읽는다. 이름 변경은 `a => b`·`{old => new}` 를 풀어 새 경로 path 와 oldPath 로 낸다.
 * @param {unknown} text
 * @returns {{ path: string, oldPath?: string, add: number, del: number, binary: boolean }[]}
 */
export function parseNumstat(text) {
  if (typeof text !== "string") return [];
  /** @type {{ path: string, oldPath?: string, add: number, del: number, binary: boolean }[]} */
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const binary = parts[0] === "-" && parts[1] === "-";
    const add = binary ? 0 : Number(parts[0]);
    const del = binary ? 0 : Number(parts[1]);
    if (!Number.isInteger(add) || !Number.isInteger(del) || add < 0 || del < 0) continue;
    const raw = parts.slice(2).join("\t");
    const { path, oldPath } = splitRename(raw);
    out.push(oldPath === undefined ? { path, add, del, binary } : { path, oldPath, add, del, binary });
  }
  return out;
}

/** @param {string} p */
function collapse(p) {
  return p.replace(/\/{2,}/g, "/");
}

/** @param {string} raw @returns {{ path: string, oldPath?: string }} */
function splitRename(raw) {
  const brace = /^(.*)\{(.*?) => (.*?)\}(.*)$/.exec(raw);
  if (brace) return { oldPath: collapse(brace[1] + brace[2] + brace[4]), path: collapse(brace[1] + brace[3] + brace[4]) };
  const i = raw.indexOf(" => ");
  if (i >= 0) return { oldPath: raw.slice(0, i), path: raw.slice(i + 4) };
  return { path: raw };
}

/**
 * `git diff --name-status -M` 출력을 읽는다. R 뒤 숫자는 무시하고, 알 수 없는 상태는 M 으로 본다.
 * @param {unknown} text
 * @returns {{ status: ChangeStatus, path: string, oldPath?: string }[]}
 */
export function parseNameStatus(text) {
  if (typeof text !== "string") return [];
  /** @type {{ status: ChangeStatus, path: string, oldPath?: string }[]} */
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 2 || !parts[0]) continue;
    const code = parts[0][0];
    if (code === "R" && parts.length >= 3) {
      out.push({ status: "R", path: parts[2], oldPath: parts[1] });
    } else {
      const status = code === "A" || code === "D" ? code : "M";
      out.push({ status, path: parts[parts.length - 1] });
    }
  }
  return out;
}

/** @param {string} path */
const isData = (path) => path.includes("/fixtures/");
/** @param {string} path */
const isTest = (path) => /(^|\/)tests?\//.test(path) || path.includes(".test.") || path.includes(".spec.");

/**
 * 파일 경로의 "앞 두 디렉터리"(파일명 제외). 디렉터리가 2개 미만이면 null.
 * @param {string} path
 */
function sectionOf(path) {
  const dirs = path.split("/").slice(0, -1);
  return dirs.length >= 2 ? `${dirs[0]}/${dirs[1]}` : null;
}

/**
 * 각 파일에 kind(와 feature 면 featureDir)를 붙인다. 규칙은 위에서부터 처음 맞는 것.
 * @param {ChangeFile[]} files
 * @returns {(ChangeFile & { kind: ChangeKind })[]}
 */
export function classify(files) {
  /** @type {Map<string, { count: number, allAdded: boolean }>} */
  const sections = new Map();
  for (const x of files) {
    if (isData(x.path) || isTest(x.path)) continue;
    const key = sectionOf(x.path);
    if (key === null) continue;
    const s = sections.get(key) ?? { count: 0, allAdded: true };
    s.count++;
    if (x.status !== "A") s.allAdded = false;
    sections.set(key, s);
  }
  return files.map((x) => {
    if (isData(x.path)) return { ...x, kind: /** @type {const} */ ("data") };
    if (isTest(x.path)) return { ...x, kind: /** @type {const} */ ("test") };
    if (x.status !== "A") return { ...x, kind: /** @type {const} */ ("modified") };
    const key = sectionOf(x.path);
    const s = key === null ? undefined : sections.get(key);
    if (key !== null && s && s.allAdded && s.count >= 3) return { ...x, kind: /** @type {const} */ ("feature"), featureDir: key };
    return { ...x, kind: /** @type {const} */ ("added") };
  });
}

/**
 * 분류된 파일 목록의 합계와 한 줄 요약.
 * @param {(ChangeFile & { kind: ChangeKind })[]} files
 * @returns {{ totals: ChangeTotals, summary: string }}
 */
export function summarize(files) {
  const dirs = new Set();
  let add = 0;
  let del = 0;
  let modified = 0;
  let tests = 0;
  for (const x of files) {
    add += x.add;
    del += x.del;
    if (x.kind === "feature" && x.featureDir) dirs.add(x.featureDir);
    if (x.kind === "modified") modified++;
    if (x.kind === "test" || x.kind === "data") tests++;
  }
  const featureDirs = dirs.size;
  let summary = `파일 ${files.length}개 변경`;
  if (featureDirs > 0) summary += ` · 새 기능 ${featureDirs}개 추가`;
  if (modified > 0) summary += `${featureDirs > 0 ? "," : " ·"} 기존 코드 ${modified}곳 수정`;
  return { totals: { files: files.length, add, del, featureDirs, modified, tests }, summary };
}

const LABELS = { feature: "추가 · 새 기능 본체", modified: "수정 · 기존 코드", added: "추가 · 기타", test: "테스트" };

/**
 * 분류된 파일을 feature(디렉터리별) → modified → added → test 순 그룹으로 묶는다. 빈 그룹은 만들지 않는다.
 * @param {(ChangeFile & { kind: ChangeKind })[]} files
 * @returns {ChangeGroup[]}
 */
export function groupFiles(files) {
  /** @type {Map<string, ChangeGroup & { items: (ChangeFile & { kind: ChangeKind })[] }>} */
  const map = new Map();
  /** @param {string} key @param {ChangeGroup["id"]} id @param {string} [featureDir] */
  const bucket = (key, id, featureDir) => {
    let g = map.get(key);
    if (!g) {
      g = { id, label: LABELS[id], files: [], add: 0, del: 0, items: [] };
      if (featureDir !== undefined) g.featureDir = featureDir;
      map.set(key, g);
    }
    return g;
  };
  for (const x of files) {
    const g =
      x.kind === "feature" ? bucket(`feature:${x.featureDir ?? ""}`, "feature", x.featureDir)
      : x.kind === "modified" ? bucket("modified", "modified")
      : x.kind === "added" ? bucket("added", "added")
      : bucket("test", "test");
    g.items.push(x);
    g.add += x.add;
    g.del += x.del;
  }
  const order = ["feature", "modified", "added", "test"];
  return [...map.values()]
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map(({ items, ...g }) => ({ ...g, files: items.sort((a, b) => b.add + b.del - (a.add + a.del)).map((x) => x.path) }));
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** @param {unknown} v 1~200자 평문(앞뒤 공백 제거, 줄바꿈은 공백). 부적합하면 null. */
function cleanText(v) {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\r\n|\r|\n/g, " ");
  return s.length >= 1 && s.length <= 200 ? s : null;
}

const MAX_FLOW = 20;
const MAX_FILES = 5;
const MAX_STATES = 30;
const MAX_UNVERIFIED = 10;

/**
 * LLM 등이 만든 flow JSON 을 검증·정리한다. 잘못된 항목은 버리고 errors 에 기록한다. 예외를 던지지 않는다.
 * @param {unknown} json
 * @returns {{ ok: boolean, flow: FlowStep[], states: FlowState[], unverified: string[], base: string | null, errors: string[] }}
 */
export function validateFlow(json) {
  /** @type {string[]} */
  const errors = [];
  /** @type {FlowStep[]} */
  const flow = [];
  /** @type {FlowState[]} */
  const states = [];
  /** @type {string[]} */
  const unverified = [];
  /** @type {string | null} */
  let base = null;
  if (!isObj(json)) return { ok: false, flow, states, unverified, base, errors: ["input: 객체가 아닙니다"] };
  if (json.version !== 1) return { ok: false, flow, states, unverified, base, errors: ["version: 1 이어야 합니다"] };

  if (json.base !== undefined) {
    const b = json.base;
    if (typeof b === "string" && b.length <= 200 && /^[\w./-]+$/.test(b) && !b.startsWith("-") && !b.includes("..")) base = b;
    else errors.push("base: 허용되지 않는 값입니다");
  }

  if (json.flow !== undefined) {
    if (!Array.isArray(json.flow)) errors.push("flow: 배열이 아닙니다");
    else {
      if (json.flow.length > MAX_FLOW) errors.push(`flow: 최대 ${MAX_FLOW}단계입니다(초과분 버림)`);
      json.flow.slice(0, MAX_FLOW).forEach((/** @type {unknown} */ item, /** @type {number} */ i) => {
        if (!isObj(item)) return void errors.push(`flow[${i}]: 객체가 아닙니다`);
        const text = cleanText(item.text);
        if (text === null) return void errors.push(`flow[${i}].text: 1~200자 문자열이어야 합니다`);
        /** @type {FlowStep} */
        const step = { text };
        if (item.files !== undefined) {
          if (!Array.isArray(item.files)) errors.push(`flow[${i}].files: 배열이 아닙니다`);
          else {
            const strs = item.files.filter((/** @type {unknown} */ s) => typeof s === "string");
            if (strs.length !== item.files.length) errors.push(`flow[${i}].files: 문자열만 허용됩니다`);
            if (strs.length > MAX_FILES) errors.push(`flow[${i}].files: 최대 ${MAX_FILES}개입니다`);
            step.files = strs.slice(0, MAX_FILES);
          }
        }
        if (item.loop !== undefined) {
          if (typeof item.loop === "boolean") step.loop = item.loop;
          else errors.push(`flow[${i}].loop: boolean 이어야 합니다`);
        }
        flow.push(step);
      });
    }
  }

  if (json.states !== undefined) {
    if (!Array.isArray(json.states)) errors.push("states: 배열이 아닙니다");
    else {
      if (json.states.length > MAX_STATES) errors.push(`states: 최대 ${MAX_STATES}개입니다(초과분 버림)`);
      json.states.slice(0, MAX_STATES).forEach((/** @type {unknown} */ item, /** @type {number} */ i) => {
        if (!isObj(item)) return void errors.push(`states[${i}]: 객체가 아닙니다`);
        const from = typeof item.from === "string" ? item.from.trim() : "";
        const to = typeof item.to === "string" ? item.to.trim() : "";
        if (!from) return void errors.push(`states[${i}].from: 비어 있지 않은 문자열이어야 합니다`);
        if (!to) return void errors.push(`states[${i}].to: 비어 있지 않은 문자열이어야 합니다`);
        /** @type {FlowState} */
        const st = { from, to };
        if (item.label !== undefined) {
          if (typeof item.label === "string") st.label = item.label;
          else errors.push(`states[${i}].label: 문자열이어야 합니다`);
        }
        states.push(st);
      });
    }
  }

  if (json.unverified !== undefined) {
    if (!Array.isArray(json.unverified)) errors.push("unverified: 배열이 아닙니다");
    else {
      if (json.unverified.length > MAX_UNVERIFIED) errors.push(`unverified: 최대 ${MAX_UNVERIFIED}개입니다(초과분 버림)`);
      json.unverified.slice(0, MAX_UNVERIFIED).forEach((/** @type {unknown} */ item, /** @type {number} */ i) => {
        const text = cleanText(item);
        if (text === null) errors.push(`unverified[${i}]: 1~200자 문자열이어야 합니다`);
        else unverified.push(text);
      });
    }
  }

  return { ok: true, flow, states, unverified, base, errors };
}

const MAX_SOURCE = 1024 * 1024;

/** @param {string} path */
const isJs = (path) => /\.m?js$/.test(path);
/** 그래프·짝의 소스 후보: 변경된 .js/.mjs 중 test·data 가 아닌 것. @param {{ path: string, kind?: string }} x */
const isSource = (x) => isJs(x.path) && x.kind !== "test" && x.kind !== "data";
/** @param {{ path: string }} a @param {{ path: string }} b */
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * 소스에서 import·export-from 의 모듈 지정자를 뽑는다(`import … from`, `import "x"`, `export … from`, 여러 줄 포함).
 * 한계: 완전한 파서가 아니다. 줄 맨 앞(공백 제외) `//`·`/*`·`*` 줄만 주석으로 건너뛰고, 줄 중간의 블록 주석·템플릿 문자열
 * 안의 import 문구는 가려내지 못한다. 동적 `import()` 는 읽지 않는다.
 * @param {unknown} source
 * @returns {string[]}
 */
export function parseImports(source) {
  if (typeof source !== "string") return [];
  const text = source
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trimStart();
      return !(t.startsWith("//") || t.startsWith("/*") || t.startsWith("*"));
    })
    .join("\n");
  const re = /(?:^|[\n;])[ \t]*(?:(?:import|export)\b[^'"`;=(]*?\bfrom\s*|import\s*)(["'])([^"'\n]+)\1/g;
  return [...text.matchAll(re)].map((m) => m[2]);
}

/**
 * `./`·`../` 로 시작하는 지정자만 fromPath 의 폴더 기준으로 정규화한다(구분자 `/`). 그 밖·저장소 루트 밖은 null. 확장자는 보충하지 않는다.
 * @param {string} fromPath
 * @param {unknown} spec
 * @returns {string | null}
 */
export function resolveRelative(fromPath, spec) {
  if (typeof fromPath !== "string" || typeof spec !== "string") return null;
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const stack = fromPath.split("/").slice(0, -1).filter(Boolean);
  for (const seg of spec.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else stack.push(seg);
  }
  return stack.join("/");
}

/**
 * readFile 을 안전하게 부른다. 못 읽으면 null 과 사유.
 * @param {(path: string) => string | null} readFile
 * @param {string} path
 * @returns {{ text: string } | { error: string }}
 */
function safeRead(readFile, path) {
  /** @type {unknown} */
  let body;
  try {
    body = readFile(path);
  } catch (e) {
    return { error: `${path}: 읽지 못했습니다(${e instanceof Error ? e.message : String(e)})` };
  }
  if (typeof body !== "string") return { error: `${path}: 읽지 못했습니다` };
  if (body.length > MAX_SOURCE) return { error: `${path}: 1 MiB 를 넘어 읽지 않았습니다` };
  return { text: body };
}

/**
 * 변경된 JS 소스(test·data 제외) 사이의 import 그래프. 간선은 변경 파일끼리만, 그 밖의 지정자는 externals.
 * @param {(ChangeFile & { kind?: ChangeKind })[]} files
 * @param {(path: string) => string | null} readFile
 * @returns {{ nodes: { path: string, kind: string }[], edges: { from: string, to: string }[], externals: string[], errors: string[] }}
 */
export function buildGraph(files, readFile) {
  const targets = files.filter(isSource);
  const nodes = targets.map((x) => ({ path: x.path, kind: x.kind ?? "modified" }));
  const known = new Set(nodes.map((n) => n.path));
  /** @type {{ from: string, to: string }[]} */
  const edges = [];
  const seen = new Set();
  const externals = new Set();
  /** @type {string[]} */
  const errors = [];
  if (typeof readFile !== "function") return { nodes, edges, externals: [], errors: ["readFile: 함수가 아니어서 import 를 읽지 못했습니다"] };
  for (const x of targets) {
    const r = safeRead(readFile, x.path);
    if ("error" in r) {
      errors.push(r.error);
      continue;
    }
    for (const spec of parseImports(r.text)) {
      const to = resolveRelative(x.path, spec);
      if (to !== null && known.has(to)) {
        if (to === x.path || seen.has(`${x.path}\n${to}`)) continue;
        seen.add(`${x.path}\n${to}`);
        edges.push({ from: x.path, to });
      } else externals.add(to ?? spec);
    }
  }
  return { nodes, edges, externals: [...externals].sort(), errors };
}

/**
 * 변경된 테스트(kind test, JS)의 상대 import 가 가리키는 변경 소스가 그 테스트의 짝이다.
 * 같은 소스를 여러 테스트가 가리키면 변경 줄 수(add+del)가 가장 큰 하나(동점이면 경로순). 짝이 없다는 것은
 * "이 PR에서 바뀐 테스트가 없다"는 사실일 뿐 테스트가 없다는 뜻이 아니다.
 * @param {(ChangeFile & { kind?: ChangeKind })[]} files
 * @param {(path: string) => string | null} readFile
 * @param {string[]} [errors] 읽기 실패 사유를 모을 배열(선택)
 * @returns {Map<string, string>} 소스 경로 → 테스트 경로
 */
export function pairTests(files, readFile, errors) {
  /** @type {Map<string, string>} */
  const pairs = new Map();
  if (typeof readFile !== "function") return pairs;
  const sources = new Set(files.filter(isSource).map((x) => x.path));
  const tests = files.filter((x) => x.kind === "test" && isJs(x.path)).sort(byPath);
  /** @type {Map<string, number>} */
  const weight = new Map();
  for (const t of tests) {
    const r = safeRead(readFile, t.path);
    if ("error" in r) {
      errors?.push(r.error);
      continue;
    }
    const lines = t.add + t.del;
    for (const spec of parseImports(r.text)) {
      const to = resolveRelative(t.path, spec);
      if (to === null || !sources.has(to)) continue;
      const cur = weight.get(to);
      if (cur === undefined || lines > cur) {
        weight.set(to, lines);
        pairs.set(to, t.path);
      }
    }
  }
  return pairs;
}

/**
 * 읽는 순서: 간선 from→to 에서 to(의존되는 쪽)가 from 보다 앞에 오게 위상 정렬한다. 준비된 노드 중 경로가 가장 앞선 것을 먼저 낸다.
 * 순환에 막힌 나머지는 경로순으로 잇고 cycle:true. 그 뒤에 그래프에 없는 modified 파일(설정·문서)을 경로순으로 붙인다. data·test 는 항목이 아니다.
 * @param {(ChangeFile & { kind?: ChangeKind })[]} files
 * @param {{ nodes: { path: string }[], edges: { from: string, to: string }[] }} graph
 * @param {Map<string, string>} testPairs
 * @returns {ReadingItem[]}
 */
export function readingOrder(files, graph, testPairs) {
  const paths = graph.nodes.map((n) => n.path).sort();
  const inGraph = new Set(paths);
  /** @type {Map<string, Set<string>>} */
  const waiting = new Map(paths.map((p) => [p, new Set()]));
  /** @type {Map<string, string[]>} */
  const dependents = new Map(paths.map((p) => [p, []]));
  for (const e of graph.edges) {
    if (!inGraph.has(e.from) || !inGraph.has(e.to)) continue;
    waiting.get(e.from)?.add(e.to);
    dependents.get(e.to)?.push(e.from);
  }
  /** @type {ReadingItem[]} */
  const out = [];
  /** @param {string} path @param {boolean} [cycle] @returns {ReadingItem} */
  const item = (path, cycle) => {
    const test = testPairs.get(path) ?? null;
    /** @type {ReadingItem} */
    const it = { path, test, untested: inGraph.has(path) && test === null };
    if (cycle) it.cycle = true;
    return it;
  };
  const done = new Set();
  const ready = paths.filter((p) => waiting.get(p)?.size === 0);
  while (ready.length > 0) {
    ready.sort();
    const p = /** @type {string} */ (ready.shift());
    done.add(p);
    out.push(item(p));
    for (const d of dependents.get(p) ?? []) {
      const w = waiting.get(d);
      w?.delete(p);
      if (w?.size === 0 && !done.has(d) && !ready.includes(d)) ready.push(d);
    }
  }
  for (const p of paths) if (!done.has(p)) out.push(item(p, true));
  const rest = files.filter((x) => x.kind === "modified" && !inGraph.has(x.path)).sort(byPath);
  for (const x of rest) out.push(item(x.path));
  return out;
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * numstat·name-status 텍스트와 readFile 로 ChangeModel 을 만든다. 입력이 깨져도 예외를 던지지 않고 errors 에 남긴다.
 * name-status 에 없는 numstat 경로는 M, numstat 에 없는 name-status 경로는 줄 수 0 으로 넣는다.
 * @param {{ base?: string, head?: string, numstat?: string, nameStatus?: string, readFile?: (path: string) => string | null, flow?: { flow?: FlowStep[], states?: FlowState[], unverified?: string[] } | null }} input
 * @returns {ChangeModel}
 */
export function buildChangeModel(input) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Record<string, unknown>} */
  const inp = isRecord(input) ? input : {};
  if (!isRecord(input)) errors.push("input: 객체가 아닙니다");
  const base = typeof inp.base === "string" ? inp.base : "main";
  const head = typeof inp.head === "string" ? inp.head : "HEAD";

  /** @param {string} name @param {unknown} text @param {(t: string) => unknown[]} parse */
  const parsed = (name, text, parse) => {
    if (typeof text !== "string") {
      if (text !== undefined || isRecord(input)) errors.push(`${name}: 문자열이 아닙니다`);
      return [];
    }
    const rows = parse(text);
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0).length;
    if (rows.length < lines) errors.push(`${name}: ${lines - rows.length}줄을 읽지 못했습니다`);
    return rows;
  };
  const nums = /** @type {ReturnType<typeof parseNumstat>} */ (parsed("numstat", inp.numstat, parseNumstat));
  const names = /** @type {ReturnType<typeof parseNameStatus>} */ (parsed("nameStatus", inp.nameStatus, parseNameStatus));

  const statusOf = new Map(names.map((n) => [n.path, n]));
  /** @type {Map<string, ChangeFile>} */
  const merged = new Map();
  for (const n of nums) {
    if (merged.has(n.path)) continue;
    const s = statusOf.get(n.path);
    /** @type {ChangeFile} */
    const file = { path: n.path, status: s?.status ?? "M", add: n.add, del: n.del };
    const oldPath = s?.oldPath ?? n.oldPath;
    if (oldPath !== undefined) file.oldPath = oldPath;
    if (n.binary) file.binary = true;
    merged.set(n.path, file);
  }
  for (const s of names) {
    if (merged.has(s.path)) continue;
    /** @type {ChangeFile} */
    const file = { path: s.path, status: s.status, add: 0, del: 0 };
    if (s.oldPath !== undefined) file.oldPath = s.oldPath;
    merged.set(s.path, file);
  }

  const files = classify([...merged.values()]);
  const { totals, summary } = summarize(files);
  const groups = groupFiles(files);
  const readFile = /** @type {(path: string) => string | null} */ (inp.readFile);
  const graph = buildGraph(files, readFile);
  errors.push(...graph.errors);
  /** @type {string[]} */
  const pairErrors = [];
  const pairs = pairTests(files, readFile, pairErrors);
  errors.push(...pairErrors);
  const reading = readingOrder(files, graph, pairs);

  const fl = isRecord(inp.flow) ? inp.flow : null;
  const flow = fl && Array.isArray(fl.flow) && fl.flow.length > 0 ? /** @type {FlowStep[]} */ (fl.flow) : null;
  const states = fl && Array.isArray(fl.states) && fl.states.length > 0 ? /** @type {FlowState[]} */ (fl.states) : null;
  const unverified = fl && Array.isArray(fl.unverified) ? fl.unverified.filter((/** @type {unknown} */ s) => typeof s === "string") : [];

  return {
    base,
    head,
    totals,
    summary,
    files,
    groups,
    modules: { nodes: graph.nodes, edges: graph.edges, externals: graph.externals },
    reading,
    flow,
    states,
    unverified,
    errors,
  };
}

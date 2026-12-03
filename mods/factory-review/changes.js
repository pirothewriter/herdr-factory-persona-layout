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
 * 화면이 그리는 변경 모델(부분: 후속 task가 확장한다).
 * @typedef {object} ChangeModel
 * @property {ChangeTotals} totals
 * @property {string} summary
 * @property {ChangeGroup[]} groups
 * @property {FlowStep[]} flow
 * @property {FlowState[]} states
 * @property {string[]} unverified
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

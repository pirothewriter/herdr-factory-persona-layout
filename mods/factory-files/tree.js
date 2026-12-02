// 파일 탐색기의 순수 로직. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.

/**
 * @typedef {object} Node
 * @property {"dir" | "file" | "more"} type
 * @property {string} name
 * @property {string} path 저장소 기준 상대 경로. more 노드는 생략이 일어난 폴더의 경로(루트는 "")
 * @property {Node[]} [children] dir만
 * @property {number} [count] more만. 그 폴더에서 생략한 직계 항목 수
 */

/** @typedef {{ dirs: Map<string, Trie>, files: Set<string> }} Trie */

const DEFAULT_LIMITS = { perFolder: 500, total: 5000, depth: 40 };

/** @returns {Trie} */
const emptyTrie = () => ({ dirs: new Map(), files: new Set() });

/** @param {string} a @param {string} b 대소문자를 무시하고, 같으면 코드 순(로캘에 의존하지 않음) */
function byName(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @param {string[]} paths `/`로 끝나는 항목은 빈 폴더로 본다(추적되지 않는 중첩 저장소) */
function toTrie(paths) {
  const root = emptyTrie();
  for (const p of paths) {
    const parts = p.split("/").filter(Boolean);
    const file = p.endsWith("/") ? undefined : parts.pop();
    let at = root;
    for (const part of parts) {
      let next = at.dirs.get(part);
      if (!next) at.dirs.set(part, (next = emptyTrie()));
      at = next;
    }
    if (file !== undefined) at.files.add(file);
  }
  return root;
}

/**
 * 상대 경로 목록을 폴더 트리로 바꾼다. 상한을 넘은 폴더 끝에는 more 노드를 붙인다.
 * 전체 상한은 얕은 항목부터 채우며 more 노드는 세지 않는다.
 * @param {string[]} paths
 * @param {{ perFolder: number, total: number, depth: number }} [limits]
 * @returns {Node[]}
 */
export function buildTree(paths, limits = DEFAULT_LIMITS) {
  /** @type {Node[]} */
  const tree = [];
  const queue = [{ trie: toTrie(paths), out: tree, path: "", depth: 1 }];
  let remaining = limits.total;
  // 순회 중에 queue에 덧붙인다(너비 우선).
  for (const { trie, out, path, depth } of queue) {
    const dirs = [...trie.dirs.keys()].sort(byName);
    const files = [...trie.files].sort(byName);
    const size = dirs.length + files.length;
    const shown = depth > limits.depth ? 0 : Math.min(size, limits.perFolder, remaining);
    remaining -= shown;
    for (let i = 0; i < shown; i++) {
      const isDir = i < dirs.length;
      const name = isDir ? dirs[i] : files[i - dirs.length];
      const childPath = path ? `${path}/${name}` : name;
      const sub = isDir ? trie.dirs.get(name) : undefined;
      if (sub) {
        /** @type {Node[]} */
        const children = [];
        out.push({ type: "dir", name, path: childPath, children });
        queue.push({ trie: sub, out: children, path: childPath, depth: depth + 1 });
      } else {
        out.push({ type: "file", name, path: childPath });
      }
    }
    const count = size - shown;
    if (count > 0) out.push({ type: "more", name: `${count}개 더 있음`, path, count });
  }
  return tree;
}

/**
 * 마지막 확장자로 파일 종류를 정한다. 점으로 시작하고 확장자만 있는 이름은 확장자가 없는 것으로 본다.
 * @param {string} path
 * @returns {"md" | "html" | "other"}
 */
export function kindOf(path) {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "html" || ext === "htm") return "html";
  return "other";
}

/**
 * NUL로 구분한 출력(`git ls-files -z`)을 나눈다. 빈 요소는 버린다.
 * @param {string} stdout
 * @returns {string[]}
 */
export function splitNul(stdout) {
  return stdout.split("\0").filter(Boolean);
}

/**
 * 경로 비교용 표기: `/` 구분자, 소문자 드라이브 문자, `\\?\` 접두와 끝 `/` 제거(루트는 유지).
 * 드라이브 문자가 뒤따르지 않는 `\\?\` 접두(UNC 등)는 구분자만 바꾼다.
 * @param {string} p
 * @returns {string}
 */
export function normalizePath(p) {
  let s = p.replaceAll("\\", "/");
  if (s.startsWith("//?/")) {
    if (!/^[A-Za-z]:/.test(s.slice(4))) return s;
    s = s.slice(4);
  }
  s = s.replace(/^[A-Za-z]:/, (drive) => drive.toLowerCase());
  const trimmed = s.replace(/\/+$/, "");
  if (trimmed === s) return s;
  // 슬래시를 모두 떼면 루트가 사라지는 경우(`/`, `c:/`)는 하나를 남긴다.
  return trimmed === "" || /^[a-z]:$/.test(trimmed) ? `${trimmed}/` : trimmed;
}

/**
 * watch 이벤트를 버릴지 정한다. 경로 세그먼트 중에 `.git`이나 `node_modules`가 있으면(그 폴더 자체 포함) true.
 * 정규화하지 않은 경로(`\\?\C:\…`)도 받는다.
 * @param {string} path
 * @returns {boolean}
 */
export function isIgnoredEvent(path) {
  return normalizePath(path)
    .split("/")
    .some((segment) => segment === ".git" || segment === "node_modules");
}

// 탐색기 화면의 판정 로직. 앱 API에 의존하지 않아 vitest에서 바로 검사한다.
import { isIgnoredEvent, kindOf, normalizePath } from "./tree.js";

/** @typedef {import("./tree.js").Node} TreeNode */

/**
 * 보여줄 폴더: 고정 root > 포커스 cwd > 직전 폴더 > fallback.
 *
 * @param {unknown} fixed props().root
 * @param {string | null | undefined} focusedCwd
 * @param {string | null | undefined} previous
 * @param {string} fallback
 * @returns {string}
 */
export function followRoot(fixed, focusedCwd, previous, fallback) {
  if (typeof fixed === "string" && fixed) return fixed;
  return focusedCwd || previous || fallback;
}

/**
 * space가 다른 machine에 있는지. id로 찾지 못하면 활성 space로 판정한다.
 *
 * @param {{ id: string, active?: boolean, machine?: string | null }[]} spaces
 * @param {string | undefined} spaceId
 * @returns {boolean}
 */
export function isRemoteSpace(spaces, spaceId) {
  const space = spaces.find((s) => s.id === spaceId) ?? spaces.find((s) => s.active);
  return typeof space?.machine === "string";
}

/**
 * 저장소 root와 트리의 상대 경로를 잇는다.
 *
 * @param {string} root
 * @param {string} relative
 * @returns {string}
 */
export function absolutePath(root, relative) {
  const base = normalizePath(root);
  return `${base}${base.endsWith("/") ? "" : "/"}${relative}`;
}

/**
 * root 기준 상대 경로. `\\?\` 접두·구분자·대소문자 차이는 무시한다(Windows 경로).
 *
 * @param {string} root
 * @param {string} path
 * @returns {string | null} root 자체면 "", root 밖이면 null
 */
export function relativePath(root, path) {
  const base = normalizePath(root).replace(/\/+$/, "");
  const target = normalizePath(path);
  if (target.slice(0, base.length).toLowerCase() !== base.toLowerCase()) return null;
  const rest = target.slice(base.length);
  if (rest === "") return "";
  return rest.startsWith("/") ? rest.slice(1) : null;
}

/** git 저장소가 아닌 폴더의 안내. 오류 상태의 재시도 조건을 가르는 데도 쓴다. */
export const NOT_REPO = "git 저장소가 아닙니다";

/**
 * watch 배치를 받고 목록을 다시 읽을지 정한다. root가 들어 있으면 전체 새로고침 신호다.
 * root 밖으로 보이는 경로(링크 폴더 등)는 버리지 않는다.
 * 저장소가 아닌 상태(notRepo)에서는 root 바로 아래 `.git`과 root 자체만 본다. 하위 저장소의 변경마다
 * rev-parse를 반복하지 않기 위해서다. root 밖 경로는 위치를 알 수 없어 `.git`이 들어 있으면 본다.
 *
 * @param {string[]} batch watchFolder가 돌려준 절대 경로
 * @param {string} root 감시 중인 폴더
 * @param {boolean} [failed] 오류 상태. `git init`을 알아채도록 `.git`도 본다
 * @param {boolean} [notRepo] 오류가 "저장소 아님"인 상태
 * @returns {boolean}
 */
export function needsReload(batch, root, failed = false, notRepo = false) {
  return batch.some((path) => {
    const relative = relativePath(root, path);
    if (relative === "") return true;
    if (notRepo) {
      return relative === null ? normalizePath(path).split("/").includes(".git") : relative.split("/")[0] === ".git";
    }
    if (relative === null) return true;
    return failed ? !relative.split("/").includes("node_modules") : !isIgnoredEvent(relative);
  });
}

/**
 * 대상 폴더가 바뀌어도 보이는 트리를 남긴 채 읽을지(같은 저장소 안의 이동).
 *
 * @param {string} phase
 * @param {string | null} root 보이는 트리의 저장소
 * @param {string | null} cwd 새 대상
 * @returns {boolean}
 */
export function keepsTree(phase, root, cwd) {
  return phase === "ready" && root !== null && cwd !== null && relativePath(root, cwd) !== null;
}

/**
 * 오류 상태에서 복구를 기다리며 감시할 폴더. 홈·홈의 상위·드라이브 루트는 이벤트가 많아 감시하지 않는다.
 *
 * @param {string | null} dir
 * @param {string} home
 * @returns {string | null}
 */
export function errorWatchDir(dir, home) {
  if (!dir || /^(?:[a-z]:)?\/$/.test(normalizePath(dir))) return null;
  return relativePath(dir, home) === null ? dir : null;
}

// cmd는 인용 없는 경로를 `;` `,` `=`뿐 아니라 비ASCII 공백에서도 자르고 앞부분의 다른 파일을 실행할 수 있다.
// 거부 목록은 새기 쉬우므로 허용하는 문자만 적는다. 드라이브 경로만 받고 UNC·상대 경로는 거부한다.
const OPENABLE_PATH = /^[A-Za-z]:\\[\p{L}\p{M}\p{N} _\-.\\]*$/u;

/** 허용 목록에 맞지 않아 열지 않을 때의 안내. OPENABLE_PATH를 바꾸면 함께 고친다. */
export const BROWSER_REJECTED =
  "드라이브 경로이고 글자·숫자·공백·_ - . 만 있는 파일만 브라우저로 열 수 있습니다";

/** 디스크에 없는 파일. cmd는 없는 y.html 대신 y.html.cmd를 실행할 수 있다. */
export const BROWSER_MISSING = "파일이 디스크에 없어 열지 않았습니다";

/**
 * `cmd /c start ""`에 넘길 경로. html이 아니거나 허용 목록에 맞지 않으면 null.
 *
 * @param {string} path 절대 경로
 * @returns {string | null}
 */
export function browserPath(path) {
  const target = path.replaceAll("/", "\\");
  return kindOf(path) === "html" && OPENABLE_PATH.test(target) ? target : null;
}

/**
 * `cmd`에 넘길 인자. start는 첫 따옴표 인자를 창 제목으로 읽으므로 빈 제목을 앞에 둔다.
 *
 * @param {string} target browserPath의 결과
 * @returns {string[]}
 */
export function startArgs(target) {
  return ["/c", "start", "", target];
}

/**
 * readTextFile로 존재를 확인한다. 1 MiB 초과 reject는 있는 파일이고, 그 밖의 reject는 그대로 던진다.
 *
 * @param {string} path
 * @param {(path: string) => Promise<string | null>} read
 * @returns {Promise<boolean>}
 */
async function fileExists(path, read) {
  try {
    return (await read(path)) !== null;
  } catch (error) {
    if (String(error).includes("exceeds 1 MiB")) return true;
    throw error;
  }
}

/**
 * html 파일을 검사한 뒤 브라우저로 연다. 앱 API는 인자로 받는다.
 *
 * @param {string} path 절대 경로
 * @param {object} deps
 * @param {(path: string) => Promise<string | null>} deps.read readTextFile
 * @param {(target: string) => Promise<{ code: number }>} deps.start 역슬래시 경로를 연다
 * @param {() => boolean} deps.current 이 요청이 아직 최신인지
 * @returns {Promise<string | null>} 보여줄 안내. 없으면 null
 */
export async function openHtml(path, { read, start, current }) {
  const target = browserPath(path);
  if (target === null) return BROWSER_REJECTED;
  try {
    const exists = await fileExists(path, read);
    if (!current()) return null;
    if (!exists) return BROWSER_MISSING;
    const { code } = await start(target);
    return code === 0 ? null : `브라우저를 열지 못했습니다 (종료 코드 ${code})`;
  } catch (error) {
    return `브라우저를 열지 못했습니다: ${error}`;
  }
}

/**
 * 0이 아닌 종료 코드로 끝난 git의 안내 문장.
 *
 * @param {string} stderr
 * @param {number} code
 * @returns {string}
 */
export function listError(stderr, code) {
  if (stderr.includes("not a git repository")) return NOT_REPO;
  return stderr.trim().split(/\r?\n/)[0] || `git 실행 실패 (종료 코드 ${code})`;
}

/**
 * 행 element id. more 노드는 폴더와 path가 같고 같은 이름의 파일과 폴더도 있을 수 있어 type을 넣는다.
 *
 * @param {Pick<TreeNode, "type" | "path">} node
 * @returns {string}
 */
export function rowId(node) {
  return `row-${node.type}-${node.path}`;
}

/**
 * 에셋이 설정 폴더에 모두 있는지. 앱은 없는 에셋을 오류 없이 빈칸으로 그리므로, 확인되기 전에는 글리프를 쓴다.
 *
 * @param {string} home
 * @param {string[]} paths 설정 폴더 기준 경로
 * @param {(path: string) => Promise<string | null>} read readTextFile
 * @returns {Promise<boolean>}
 */
export async function assetsAvailable(home, paths, read) {
  try {
    const texts = await Promise.all(paths.map((path) => read(absolutePath(home, `.config/herdr-app/${path}`))));
    return texts.every((text) => text !== null);
  } catch {
    return false;
  }
}

// 제목 글자 크기. 목업 v4의 불규칙한 비율을 13px 기준으로 옮긴 값.
const TITLE_SIZES = [13, 16, 12, 15, 13, 15, 12, 14];

/**
 * 제목 장식: 글자마다 크기가 다르고 가운데 한 글자를 반전한다.
 *
 * @param {string} title
 * @returns {{ char: string, size: number, inverted: boolean }[]}
 */
export function titleLetters(title) {
  const middle = Math.floor(title.length / 2);
  return [...title].map((char, i) => ({ char, size: TITLE_SIZES[i % TITLE_SIZES.length], inverted: i === middle }));
}

/**
 * 화면에 그릴 행. 접힌 폴더의 자식은 만들지 않는다.
 *
 * @param {TreeNode[]} nodes
 * @param {Set<string>} expanded 펼친 폴더의 path
 * @param {number} [depth]
 * @param {{ node: TreeNode, depth: number }[]} [out]
 * @returns {{ node: TreeNode, depth: number }[]}
 */
export function visibleRows(nodes, expanded, depth = 0, out = []) {
  for (const node of nodes) {
    out.push({ node, depth });
    if (node.type === "dir" && expanded.has(node.path)) visibleRows(node.children ?? [], expanded, depth + 1, out);
  }
  return out;
}

/**
 * gpui의 색 타입(`#…`)으로 좁힌다.
 *
 * @param {string | undefined} value
 * @param {`#${string}`} fallback
 * @returns {`#${string}`}
 */
export function hexColor(value, fallback) {
  return value !== undefined && isHex(value) ? value : fallback;
}

/**
 * @param {string} value
 * @returns {value is `#${string}`}
 */
function isHex(value) {
  return value.startsWith("#");
}

/**
 * layout props의 calm. true일 때만 장식·모션을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

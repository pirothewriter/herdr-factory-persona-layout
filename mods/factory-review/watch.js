// factory-review의 watch 보조 순수 로직: 현지 날짜·경로 정규화·감시 폴더·이벤트 판정. import 없음, 예외 없음.

/**
 * 런 로그 파일 이름용 현지 날짜 `YYYYMMDD`(toISOString은 UTC라 쓰지 않는다).
 * @param {Date} now
 */
export function localDate(now) {
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
}

/**
 * watchFolder가 주는 경로(`\\?\C:\…`)와 prop 경로를 같은 표기로: `/` 구분자, 소문자 드라이브, `\\?\` 접두·끝 `/` 제거.
 * (factory-viewer/doc.js의 normalizePath와 같은 규칙 — mod끼리는 import할 수 없어 복제한다.)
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
  return trimmed === "" || /^[a-z]:$/.test(trimmed) ? `${trimmed}/` : trimmed;
}

/**
 * 감시할 폴더: slug가 있으면 증거·명세·런 로그 순, 없으면 런 로그만.
 * @param {string} factory
 * @param {string | null} slug 안전성은 호출자가 확인한다
 * @returns {string[]}
 */
export function watchDirs(factory, slug) {
  const root = normalizePath(factory);
  const runs = `${root}/logs/runs`;
  return slug === null ? [runs] : [`${root}/logs/evidence/${slug}`, `${root}/doc/specs/${slug}`, runs];
}

/**
 * 감시 폴더의 배치에 다시 읽을 만한 경로가 있는가. 폴더 자체이거나(전체를 다시 읽으라는 뜻) 그 아래 경로.
 * `only`가 있으면 폴더 아래에서는 그 파일 이름만 인정한다. 비교는 대소문자를 구분하지 않는다.
 * @param {string[]} paths
 * @param {string} dir 정규화된 감시 폴더
 * @param {string} [only] 파일 이름(예: 오늘 런 로그)
 * @returns {boolean}
 */
export function isRelevantEvent(paths, dir, only) {
  const base = dir.toLowerCase();
  const file = only === undefined ? null : `${base}/${only.toLowerCase()}`;
  return paths.some((p) => {
    const changed = normalizePath(p).toLowerCase();
    if (changed === base) return true;
    if (!changed.startsWith(`${base}/`)) return false;
    return file === null || changed === file;
  });
}

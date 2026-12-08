// 공통 탭 바의 순수 로직. mod끼리는 import할 수 없어 factory-viewer/doc.js·factory-files/selection.js와 같은 정의를 복제한다(tests/panel-tabs.test.mjs가 동일성을 검사).

/** 오른쪽 패널의 활성 탭을 기록하는 shared 키. factory-viewer/doc.js·factory-files/selection.js와 같아야 한다. */
export const PANEL_KEY = "factory-panel.active";
/** layouts/factory.json panel-body stack의 child id, 탭 바 순서 */
export const PANEL_CHILDREN = /** @type {const} */ (["viewer", "changes", "review"]);

/**
 * layout props의 calm. true일 때만 장식을 끈다(오타·문자열은 기본 화면 유지).
 *
 * @param {Record<string, unknown> | null | undefined} given
 */
export function isCalm(given) {
  return given?.calm === true;
}

/**
 * 공통 3탭 바. current와 같은 child만 active. current가 세 값이 아니면 모두 false.
 *
 * @param {unknown} current
 * @returns {{label: string, id: string, child: string, active: boolean, args: {stack: string, child: string}}[]}
 */
export function panelTabs(current) {
  return PANEL_CHILDREN.map((child) => ({
    label: child, id: `factory-panel-tab-${child}`, child,
    active: child === current, args: { stack: "panel-body", child },
  }));
}

/**
 * 키 명령("panel-viewer" 등)을 child로. 정확히 일치할 때만, 그 밖은 null.
 *
 * @param {unknown} command
 * @returns {"viewer" | "changes" | "review" | null}
 */
export function panelCommand(command) {
  return PANEL_CHILDREN.find((child) => command === `panel-${child}`) ?? null;
}

/**
 * shared에 기록된 활성 탭. 세 값 중 하나면 그 값, 아니면 layout 기본 활성 자식인 "viewer".
 * stack의 활성 자식을 읽는 API가 없어 기록값을 쓴다.
 *
 * @param {unknown} saved
 * @returns {"viewer" | "changes" | "review"}
 */
export function activeChild(saved) {
  return PANEL_CHILDREN.find((child) => saved === child) ?? "viewer";
}

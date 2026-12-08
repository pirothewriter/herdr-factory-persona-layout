// 오른쪽 패널 공통 탭 바(factory-panel-tabs)의 순수 로직: 탭 목록·활성 판정·키 명령 해석.
// mod끼리는 import할 수 없어 factory-viewer/doc.js·factory-files/selection.js에 같은 정의를 복제했으므로 동일성도 검사합니다.
import { describe, expect, it } from "vitest";
import { PANEL_CHILDREN, PANEL_KEY, activeChild, isCalm, panelCommand, panelTabs } from "../mods/factory-panel-tabs/tabs.js";
import * as viewerDoc from "../mods/factory-viewer/doc.js";
import * as filesSelection from "../mods/factory-files/selection.js";

/** @param {string} child @param {boolean} active */
const tab = (child, active) => ({
  label: child, id: `factory-panel-tab-${child}`, child, active, args: { stack: "panel-body", child },
});

// 세 값 밖의 입력: 빈 값·다른 글자·비문자열·접두접미·대소문자·공백 변형
const OUTSIDE = [
  "x", "", null, undefined, 0, 1, NaN, true, false, {}, [], { child: "viewer" }, ["viewer"],
  "panel-viewer", "panel-viewerx", "viewerx", "xviewer",
  "VIEWER", "Viewer", "CHANGES", "Review",
  " viewer", "viewer ", "changes\n", "\treview", " ", "viewer,changes",
];

describe("상수", () => {
  // factory-viewer/doc.js·factory-files/selection.js와 같은 키여야 같은 shared 값을 읽고 쓴다.
  it("shared 키와 panel-body child 순서", () => {
    expect(PANEL_KEY).toBe("factory-panel.active");
    expect(PANEL_CHILDREN).toEqual(["viewer", "changes", "review"]);
  });
});

describe("panelTabs", () => {
  it.each(["viewer", "changes", "review"])("세 탭을 viewer·changes·review 순서로, current(%s)만 active", (current) => {
    expect(panelTabs(current)).toEqual([
      tab("viewer", current === "viewer"),
      tab("changes", current === "changes"),
      tab("review", current === "review"),
    ]);
  });

  it.each(OUTSIDE.map((v) => [v]))("알 수 없는 current(%j)면 모두 비활성", (current) => {
    expect(panelTabs(current)).toEqual([tab("viewer", false), tab("changes", false), tab("review", false)]);
  });

  it("호출마다 새 배열·객체(호출자가 고쳐도 다음 결과에 남지 않음)", () => {
    const first = panelTabs("viewer");
    first[0].active = false;
    first[1].args.child = "review";
    expect(panelTabs("viewer")).toEqual([tab("viewer", true), tab("changes", false), tab("review", false)]);
  });
});

describe("activeChild", () => {
  // stack의 활성 자식을 읽는 API가 없어 기록값을 쓴다. 기록이 없거나 이상하면 layout 기본 활성 자식(viewer).
  it.each(["viewer", "changes", "review"])("저장값 %s는 그대로", (saved) => {
    expect(activeChild(saved)).toBe(saved);
  });

  it.each(OUTSIDE.map((v) => [v]))("저장값 %j는 viewer", (saved) => {
    expect(activeChild(saved)).toBe("viewer");
  });

  // 탭 바에 넘기면 정확히 한 탭만 활성이다.
  it.each([...PANEL_CHILDREN, ...OUTSIDE].map((v) => [v]))("panelTabs(activeChild(%j))는 활성 탭이 정확히 하나", (saved) => {
    expect(panelTabs(activeChild(saved)).filter((t) => t.active)).toHaveLength(1);
  });
});

describe("panelCommand", () => {
  it.each([
    ["panel-viewer", "viewer"],
    ["panel-changes", "changes"],
    ["panel-review", "review"],
  ])("%s → %s", (command, child) => {
    expect(panelCommand(command)).toBe(child);
  });

  // 정확히 일치할 때만. 접두·접미·대소문자·공백이 다르면 null.
  it.each([
    ["panel-viewerx"], ["xpanel-viewer"], ["panel-"], ["panel"], [""], ["x"], ["viewer"], ["changes"], ["review"],
    ["PANEL-VIEWER"], ["panel-Viewer"], ["Panel-review"], [" panel-viewer"], ["panel-viewer "], ["panel-viewer\n"],
    ["panel-panel-viewer"], ["panel-viewer-changes"], ["focus"], [null], [undefined], [0], [1], [{}], [["panel-viewer"]],
  ])("%j → null", (command) => {
    expect(panelCommand(command)).toBeNull();
  });
});

describe("isCalm", () => {
  it("props.calm이 true일 때만 켜진다", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [undefined, null, {}, { calm: false }, { calm: "true" }, { calm: 1 }]) expect(isCalm(given)).toBe(false);
  });
});

describe("동일성", () => {
  // 세 mod가 같은 shared 키를 써야 파일 클릭(files)·탭 바(panel-tabs)·viewer가 같은 활성 탭을 본다.
  it("PANEL_KEY가 factory-viewer/doc.js·factory-files/selection.js와 같다", () => {
    expect(viewerDoc.PANEL_KEY).toBe(PANEL_KEY);
    expect(filesSelection.PANEL_KEY).toBe(PANEL_KEY);
  });

  it("PANEL_CHILDREN이 factory-viewer/doc.js와 같다", () => {
    expect(viewerDoc.PANEL_CHILDREN).toEqual(PANEL_CHILDREN);
  });

  it.each([...PANEL_CHILDREN, ...OUTSIDE].map((v) => [v]))("panelTabs(%j)가 factory-viewer/doc.js와 같다", (current) => {
    expect(panelTabs(current)).toEqual(viewerDoc.panelTabs(current));
  });

  it.each([
    ...PANEL_CHILDREN.map((c) => `panel-${c}`), ...PANEL_CHILDREN, ...OUTSIDE, "panel-viewerx", "PANEL-REVIEW", " panel-changes",
  ].map((v) => [v]))("panelCommand(%j)가 factory-viewer/doc.js와 같다", (command) => {
    expect(panelCommand(command)).toBe(viewerDoc.panelCommand(command));
  });

  it.each([undefined, null, {}, { calm: true }, { calm: false }, { calm: "true" }].map((v) => [v]))("isCalm(%j)가 factory-viewer/doc.js와 같다", (given) => {
    expect(isCalm(given)).toBe(viewerDoc.isCalm(given));
  });
});

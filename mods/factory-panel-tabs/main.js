// 오른쪽 패널(panel-body) 바로 위에 늘 보이는 공통 탭 바. 어느 패널을 보든 viewer·changes·review로 오갈 수 있다.
// stack의 활성 자식을 읽는 API가 없어 활성 탭은 shared에 PANEL_KEY로 기록한 값으로 정한다.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, nextCommand, props, run, setShared, shared } from "herdr";
import { PANEL_KEY, activeChild, isCalm, panelCommand, panelTabs } from "./tabs.js";

// factory-viewer 헤더 탭과 같은 색. 띠와 글자를 짝으로 고정해 theme가 바뀌어도 대비가 유지된다.
const BAND = "#15171b";
const BAND_TEXT = "#e8e4da";
const AMBER = "#d8b85a";

export default class FactoryPanelTabs extends View {
  /**
   * @param {import("gpui-shell").Props | undefined} _props
   * @param {import("gpui-kit").AsyncContext} cx
   */
  init(_props, cx) {
    // 시작할 때 한 번, 저장된 활성 탭으로 되돌렸는지(render 첫머리).
    this.restored = false;
    cx.spawn(async (cx) => {
      for (;;) {
        const child = panelCommand(await nextCommand());
        if (child) {
          this.selectPanel(child);
          cx.notify();
        }
      }
    });
  }

  /**
   * 오른쪽 패널 탭을 바꾸고 활성 탭을 shared에 기록한다. 탭 클릭과 키 명령(keys.json "factory-panel-tabs.panel-<child>")이 부른다.
   *
   * @param {string} child layouts/factory.json panel-body의 child id
   */
  selectPanel(child) {
    setShared(PANEL_KEY, child);
    try {
      run("layout.select", { stack: "panel-body", child });
    } catch {
      // factory layout이 아니면 panel-body가 없다. 기록만 남긴다.
    }
  }

  render() {
    if (!checking() && !this.restored) {
      this.restored = true;
      const saved = shared(PANEL_KEY);
      if (saved === "changes" || saved === "review") {
        try {
          run("layout.select", { stack: "panel-body", child: saved });
        } catch {
          // factory layout이 아니면 panel-body가 없다.
        }
      }
    }
    // layout 기본 활성 자식이 viewer라 기록이 없으면 viewer가 활성이다. 기록이 바뀌면 setShared가 모든 mod를 다시 그린다.
    const calm = isCalm(props());
    return h_flex().id("factory-panel-tabs").size_full().px(12).gap(6).items_end().bg(BAND)
      .when(!calm, (el) => el.border_b_3().border_color(AMBER))
      .children(panelTabs(activeChild(shared(PANEL_KEY))).map((tab) => div().id(tab.id).flex_none().mb(5).px(10).py(2).text_size(11).font_bold()
        .when(tab.active, (el) => el.cursor_default().bg(AMBER).text_color(BAND))
        .when(!tab.active, (el) => el.cursor_pointer().bg(BAND_TEXT).text_color(BAND)
          .when(!calm, (el) => el.hover((s) => s.bg(AMBER)))
          .on_click(() => { this.selectPanel(tab.child); }))
        .child(tab.label)));
  }
}

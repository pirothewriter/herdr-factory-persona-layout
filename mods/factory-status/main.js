// 상태바에 팩토리의 loop·task·대기·gate·증거와 agents·worktree를 보여주는 mod (읽기 전용)
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, exec, props, readTextFile, theme, watchFolder } from "herdr";
import { barItems, isCalm, loadStatus, loadWorktrees, pulseFor, shouldRefreshWorktrees } from "./view.js";

const DEBOUNCE_MS = 500;
// 팩토리 폴더 아래에서 감시할 곳: 런 로그와 task 문서
const WATCHED = ["logs/runs", "doc/specs"];

/**
 * theme() 값은 string이지만 색 메서드는 `#...`만 받는다.
 *
 * @param {string} value
 * @returns {value is `#${string}`}
 */
const isHex = (value) => value.startsWith("#");
/** @param {string} value */
const color = (value) => (isHex(value) ? value : "#808080");

// 장식 에셋은 svg() 틴트로 그려 theme 색을 따른다. 에셋이 없어도 이름표 면·글자·문구는 남는다.

/**
 * @param {Record<string, string>} t
 * @param {boolean} calm
 */
const nameplate = (t, calm) =>
  h_flex().flex_none().h_full().mr(3).items_center()
    .child(div().h_full().flex().items_center().pl(6).pr(calm ? 6 : 2).bg(color(t.solid)).text_color(color(t.solid_foreground))
      .text_size(10).font_bold().child("FACTORY"))
    .when(!calm, (el) => el.child(svg("mods/factory-status/plate.svg").flex_none().w(8).h(27).text_color(color(t.solid))));

/**
 * calm이면 기울어진 SVG 대신 가는 세로선.
 *
 * @param {Record<string, string>} t
 * @param {boolean} calm
 */
const separator = (t, calm) => calm
  ? div().flex_none().w(1).h(14).bg(color(t.border))
  : svg("mods/factory-status/sep.svg").flex_none().w(6).h(14).text_color(color(t.border));

/**
 * working은 채운 산호, blocked는 빈 마름모, 그 밖은 흰 마름모.
 *
 * @param {Record<string, string>} t
 * @param {NonNullable<import("./view.js").BarItem["mark"]>} mark
 */
const diamond = (t, mark) =>
  (mark === "blocked" ? svg("mods/factory-status/diamond-empty.svg") : svg("mods/factory-status/diamond.svg"))
    .flex_none().size(8)
    .text_color(color(mark === "blocked" ? t.blocked : mark === "working" ? t.accent : t.foreground));

/**
 * 마지막 항목만 줄어들어 말줄임되고, 더 좁으면 오른쪽 항목부터 가려진다.
 *
 * @param {Record<string, string>} t
 * @param {import("./view.js").BarItem} item
 * @param {boolean} last
 * @param {boolean} calm
 */
const cell = (t, item, last, calm) => {
  const { text, alert, pill, mark } = item;
  const label = (last ? div().min_w(0).truncate() : div().flex_none().whitespace_nowrap()).child(text);
  let box = h_flex().items_center().gap(4);
  box = last ? box.min_w(0) : box.flex_none();
  if (pill === "hot") box = box.h(18).px(4).border_1().border_color(color(t.solid)).bg(color(t.solid)).text_color(color(t.solid_foreground));
  else if (pill === "ok") box = box.h(18).px(4).border_1().border_color(color(t.dim));
  else if (alert) box = box.text_color(color(t.blocked));
  // 점멸은 스타일 분기와 별개다. calm이면 pulse가 null이라 분기 결과가 그대로 남는다.
  const pulse = pulseFor(item, calm);
  if (pulse) box = box.loop("opacity", pulse);
  if (mark) box = box.child(diamond(t, mark));
  return box.child(label);
};

export default class FactoryStatus extends View {
  init() {
    /** @type {string | null | undefined} 지금 보여주는 factory prop. undefined는 아직 시작 전 */
    this.factory = undefined;
    /** @type {string | null} worktree를 셀 대상 레포 */
    this.target = null;
    /** @type {import("./view.js").StatusResult | null} */
    this.status = null;
    /** @type {import("./view.js").Live["worktrees"]} */
    this.worktrees = null;
    this.worktreeSeq = 0;
    /** @type {number | null} */
    this.worktreeAt = null;
    this.seq = 0;
    this.watchToken = 0;
    /** @type {Map<string, import("herdr").FolderWatch>} */
    this.watches = new Map();
    this.watchFailed = false;
    this.debouncing = false;
  }

  /**
   * 대상 폴더가 바뀌면 이전 watch를 끝내고 새로 시작한다.
   *
   * @param {string | null} factory
   * @param {string | null} target
   * @param {import("gpui-kit").Context} cx
   */
  start(factory, target, cx) {
    for (const pending of this.watches.values()) pending.cancel();
    this.watches.clear();
    this.factory = factory;
    this.target = target;
    this.status = null;
    this.worktrees = null;
    this.worktreeAt = null;
    this.worktreeSeq++;
    this.watchFailed = false;
    this.debouncing = false;
    this.watchToken++;
    this.seq++;
    if (factory === null || checking()) return;
    for (const dir of WATCHED) this.watch(`${factory}/${dir}`, cx);
    this.reload(cx);
  }

  /**
   * @param {string} dir
   * @param {import("gpui-kit").Context} cx
   */
  watch(dir, cx) {
    const token = this.watchToken;
    cx.spawn(async (cx) => {
      try {
        while (token === this.watchToken) {
          const pending = watchFolder(dir);
          this.watches.set(dir, pending);
          const paths = await pending;
          if (token === this.watchToken && paths.length > 0) this.schedule(cx);
        }
      } catch {
        if (token !== this.watchToken) return;
        this.watchFailed = true;
        cx.notify();
      }
    });
  }

  /**
   * 잇따른 이벤트를 한 번의 다시 읽기로 합친다. 기다리는 동안에도 watch는 계속 걸려 있다.
   *
   * @param {import("gpui-kit").Context} cx
   */
  schedule(cx) {
    if (this.debouncing) return;
    this.debouncing = true;
    const token = this.watchToken;
    cx.spawn(async (cx) => {
      await cx.sleep(DEBOUNCE_MS);
      if (token !== this.watchToken) return;
      this.debouncing = false;
      this.reload(cx);
    });
  }

  /**
   * 로그부터 다시 읽으므로 활성 slug가 바뀌면 tasks도 새 slug의 것을 읽는다.
   *
   * @param {import("gpui-kit").Context} cx
   */
  reload(cx) {
    const factory = this.factory;
    if (!factory) return;
    this.refreshWorktrees(cx);
    const seq = ++this.seq;
    cx.spawn(async (cx) => {
      try {
        const result = await loadStatus((path) => readTextFile(path), factory, new Date());
        if (seq !== this.seq) return;
        this.status = result;
      } finally {
        cx.notify();
      }
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  refreshWorktrees(cx) {
    const target = this.target;
    const now = Date.now();
    if (!target || checking() || !shouldRefreshWorktrees(this.worktreeAt, now)) return;
    this.worktreeAt = now;
    const seq = ++this.worktreeSeq;
    cx.spawn(async (cx) => {
      try {
        const list = await loadWorktrees((command, args, options) => exec(command, args, options), target);
        if (seq !== this.worktreeSeq) return;
        this.worktrees = list;
      } finally {
        cx.notify();
      }
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    const given = props();
    const path = (/** @type {unknown} */ value) => (typeof value === "string" && value !== "" ? value : null);
    const factory = path(given?.factory);
    const target = path(given?.target);
    if (factory !== this.factory || target !== this.target) this.start(factory, target, cx);

    /** @type {import("./view.js").BarItem[]} */
    let items;
    if (factory === null) items = [{ text: "factory prop 누락", alert: false }];
    else if (this.status === null) items = [{ text: "불러오는 중…", alert: false }];
    else {
      items = barItems(this.status, {
        agents: agents(),
        worktrees: this.worktrees,
        showBlocked: given?.showBlocked === true,
        watchFailed: this.watchFailed,
      });
    }

    const t = theme();
    const calm = isCalm(given);
    return h_flex().size_full().min_w(0).overflow_hidden().pr(8).gap(3).items_center()
      .bg(color(t.chrome)).border_t_1().border_color(color(t.border)).text_size(11.8).text_color(color(t.muted))
      .child(nameplate(t, calm))
      .children(items.flatMap((item, index) => {
        const content = cell(t, item, index === items.length - 1, calm);
        return index === 0 ? [content] : [separator(t, calm), content];
      }));
  }
}

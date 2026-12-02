// 상태바에 팩토리의 loop·task·대기·gate·증거와 agents·worktree를 보여주는 mod (읽기 전용)
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, exec, props, readTextFile, theme, watchFolder } from "herdr";
import { barItems, loadStatus, loadWorktrees, shouldRefreshWorktrees } from "./view.js";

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
    return h_flex().size_full().min_w(0).overflow_hidden().px(14).gap(16).items_center()
      .bg(color(t.chrome)).border_t_1().border_color(color(t.border)).text_size(11.8).text_color(color(t.muted))
      .children(items.map(({ text, alert }, index) => {
        // 마지막 항목만 줄어들어 말줄임되고, 더 좁으면 오른쪽 항목부터 가려진다.
        const cell = index === items.length - 1 ? div().min_w(0).truncate() : div().flex_none().whitespace_nowrap();
        return (alert ? cell.text_color(color(t.blocked)) : cell).child(text);
      }));
  }
}

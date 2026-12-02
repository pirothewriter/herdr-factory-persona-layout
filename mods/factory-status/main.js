// 상태바에 팩토리의 활성 loop와 task 진행을 보여주는 mod (읽기 전용)
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, props, readTextFile, theme, watchFolder } from "herdr";
import { loadStatus, statusParts } from "./view.js";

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
    /** @type {import("./view.js").StatusResult["summary"] | null} */
    this.summary = null;
    /** @type {import("./view.js").StatusResult["sourceErrors"]} */
    this.sourceErrors = { log: null, tasks: null };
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
   * @param {import("gpui-kit").Context} cx
   */
  start(factory, cx) {
    for (const pending of this.watches.values()) pending.cancel();
    this.watches.clear();
    this.factory = factory;
    this.summary = null;
    this.sourceErrors = { log: null, tasks: null };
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
    const seq = ++this.seq;
    cx.spawn(async (cx) => {
      try {
        const result = await loadStatus((path) => readTextFile(path), factory, new Date());
        if (seq !== this.seq) return;
        this.summary = result.summary;
        this.sourceErrors = result.sourceErrors;
      } finally {
        cx.notify();
      }
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    const prop = props()?.factory;
    const factory = typeof prop === "string" && prop !== "" ? prop : null;
    if (factory !== this.factory) this.start(factory, cx);

    let parts;
    if (factory === null) parts = ["factory prop 누락"];
    else if (this.summary === null) parts = ["불러오는 중…"];
    else parts = statusParts({ summary: this.summary, sourceErrors: this.sourceErrors });
    if (this.watchFailed) parts = [...parts, "자동 갱신 중단"];

    const t = theme();
    return h_flex().size_full().min_w(0).overflow_hidden().px(14).gap(16).items_center()
      .bg(color(t.chrome)).border_t_1().border_color(color(t.border)).text_size(11.8).text_color(color(t.muted))
      .children(parts.map((part) => div().min_w(0).truncate().child(part)));
  }
}

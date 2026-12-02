// 포커스한 터미널의 저장소를 트리로 보여준다. md는 뷰어에 넘기고 html은 브라우저로 연다.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, focused, home, props, readTextFile, run, setShared, shared, spaces, theme } from "herdr";
import {
  absolutePath,
  followRoot,
  hexColor,
  isRemoteSpace,
  listError,
  openHtml,
  rowId,
  startArgs,
  visibleRows,
} from "./browse.js";
import { SELECTED_KEY, mergeSelected } from "./selection.js";
import { buildTree, kindOf, splitNul } from "./tree.js";

const TIMEOUT = 10000;
// 저장소 설정의 fsmonitor 훅이 실행되지 않게 한다(기본 files mod와 같음).
const GIT = ["-c", "core.fsmonitor=false"];

export default class FactoryFiles extends View {
  init(_props, cx) {
    this.fixed = props()?.root;
    this.key = null;
    this.cwd = null;
    this.root = null;
    this.tree = [];
    this.expanded = new Set();
    this.phase = "loading"; // loading | ready | error | unsupported
    this.error = null;
    this.notice = null;
    this.seq = 0;
    this.openSeq = 0;
    this.sync(cx);
  }

  // 보여줄 대상이 바뀐 경우에만 다시 읽는다. render에서도 부른다.
  sync(cx) {
    const space = focused()?.space;
    const remote = isRemoteSpace(spaces(), space);
    // 원격 space의 cwd는 이 machine의 경로가 아니므로 직전 폴더를 남겨 둔다.
    if (!remote) this.cwd = followRoot(this.fixed, focused()?.cwd, this.cwd, home());
    const key = remote ? "remote" : `local:${this.cwd}`;
    if (key === this.key) return;
    this.key = key;
    this.seq++;
    this.openSeq++;
    this.notice = null;
    this.phase = remote ? "unsupported" : "loading";
    if (!remote && !checking()) this.load(this.cwd, this.seq, cx);
  }

  load(cwd, seq, cx) {
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", [...GIT, "rev-parse", "--show-toplevel"], { cwd, timeout: TIMEOUT });
        if (seq !== this.seq) return;
        if (top.code !== 0) return this.fail(listError(top.stderr, top.code));
        const root = top.stdout.replace(/\r?\n$/, "");
        const list = await exec("git", [...GIT, "ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, timeout: TIMEOUT });
        if (seq !== this.seq) return;
        if (list.code !== 0) return this.fail(listError(list.stderr, list.code));
        if (root !== this.root) this.expanded = new Set();
        this.root = root;
        this.tree = buildTree(splitNul(list.stdout));
        this.phase = "ready";
      } catch (error) {
        if (seq === this.seq) this.fail(String(error));
      } finally {
        cx.notify();
      }
    });
  }

  fail(message) {
    this.phase = "error";
    this.error = message;
  }

  toggle(path, cx) {
    if (!this.expanded.delete(path)) this.expanded.add(path);
    cx.notify();
  }

  // setShared는 이 클릭 핸들러 경로에서만 부른다.
  select(path, cx) {
    const space = focused()?.space;
    this.openSeq++;
    this.notice = space ? null : "현재 space를 알 수 없습니다. 터미널을 한 번 클릭해 주세요";
    cx.notify();
    if (!space) return;
    const live = spaces().map((s) => s.id);
    setShared(SELECTED_KEY, mergeSelected(shared(SELECTED_KEY), space, path, Date.now(), live));
    run("layout.select", { stack: "panel-body", child: "viewer" });
    run("layout.show", { id: "panel" });
  }

  openInBrowser(path, cx) {
    const seq = ++this.openSeq;
    const current = () => seq === this.openSeq;
    this.notice = null;
    cx.notify();
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const notice = await openHtml(path, {
          read: (file) => readTextFile(file),
          start: (target) => exec("cmd", startArgs(target), { timeout: TIMEOUT }),
          current,
        });
        if (current()) this.notice = notice;
      } finally {
        cx.notify();
      }
    });
  }

  row({ node, depth }, colors) {
    const dir = node.type === "dir";
    const kind = node.type === "file" ? kindOf(node.name) : "other";
    const clickable = dir || kind !== "other";
    return h_flex()
      .id(rowId(node))
      .h(26)
      .flex_none()
      .items_center()
      .gap(6)
      .pl(8 + depth * 14)
      .pr(8)
      .when(clickable, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(colors.hover))
          .on_click((_e, cx) => {
            if (dir) return this.toggle(node.path, cx);
            const path = absolutePath(this.root, node.path);
            if (kind === "md") this.select(path, cx);
            else this.openInBrowser(path, cx);
          }),
      )
      .when(!clickable, (el) => el.text_color(colors.dim))
      .child(div().w(12).flex_none().text_size(9).child(dir ? (this.expanded.has(node.path) ? "▼" : "▶") : ""))
      .child(div().flex_1().min_w(0).truncate().child(node.name));
  }

  message() {
    if (this.phase === "unsupported") return "원격 space는 지원하지 않습니다";
    if (this.phase === "loading") return "파일 목록을 읽는 중…";
    if (this.phase === "error") return this.error;
    return this.tree.length ? null : "파일이 없습니다";
  }

  render(cx) {
    this.sync(cx);
    const t = theme();
    const colors = {
      foreground: hexColor(t.foreground, "#e8e4da"),
      dim: hexColor(t.dim, "#9aa1aa"),
      hover: hexColor(t.hover, "#23272d"),
      border: hexColor(t.border, "#23272d"),
    };
    const message = this.message();
    const rows = this.phase === "ready" ? visibleRows(this.tree, this.expanded) : [];
    const title = this.phase === "ready" ? this.root.split("/").filter(Boolean).pop() ?? this.root : "";
    return v_flex()
      .id("factory-files")
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .text_color(colors.foreground)
      .text_size(13)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .items_center()
          .gap(8)
          .px(10)
          .border_b(1)
          .border_color(colors.border)
          .child(div().flex_none().font_semibold().child("FILES"))
          .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(colors.dim).child(title)),
      )
      .when(Boolean(this.notice), (el) =>
        el.child(div().flex_none().px(10).py(4).text_size(12).text_color(colors.dim).child(this.notice)),
      )
      .child(
        v_flex()
          .id("factory-files-tree")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .py(4)
          .children(rows.map((r) => this.row(r, colors)))
          .when(Boolean(message), (el) =>
            el.child(div().px(10).py(6).text_size(12).text_color(colors.dim).child(message)),
          ),
      );
  }
}

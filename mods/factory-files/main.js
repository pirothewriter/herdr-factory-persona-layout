// 포커스한 터미널의 저장소를 트리로 보여준다. md는 뷰어에 넘기고 html은 브라우저로 연다.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, focused, home, props, readTextFile, run, setShared, shared, spaces, theme, watchFolder } from "herdr";
import {
  NOT_REPO,
  absolutePath,
  assetsAvailable,
  errorWatchDir,
  followRoot,
  hexColor,
  isCalm,
  isRemoteSpace,
  keepsTree,
  listError,
  needsReload,
  openHtml,
  relativePath,
  rowId,
  startArgs,
  titleLetters,
  visibleRows,
} from "./browse.js";
import { PANEL_KEY, SELECTED_KEY, isSelectedRow, mergeSelected, selectedKey } from "./selection.js";
import { buildTree, kindOf, splitNul } from "./tree.js";

const TIMEOUT = 10000;
const DEBOUNCE = 500;
// 저장소 설정의 fsmonitor 훅이 실행되지 않게 한다(기본 files mod와 같음).
const GIT = ["-c", "core.fsmonitor=false"];
// svg()는 글자색으로 칠하므로 색은 파일이 아니라 theme()에서 온다. 경로는 리터럴로 쓴다(tests/assets.test.mjs).
const ASSETS = {
  tip: "mods/factory-files/row-tip.svg",
  closed: "mods/factory-files/caret-closed.svg",
  open: "mods/factory-files/caret-open.svg",
};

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
    this.watching = null; // 현재 감시. 객체 자체가 토큰이라 바뀌면 낡은 루프가 끝난다
    this.loadingSeq = null; // 진행 중인 조회의 seq
    this.stale = false; // 조회 중에 감시 이벤트가 와서 한 번 더 읽어야 함
    this.assets = false; // 에셋이 확인되기 전에는 텍스트 글리프로 그린다
    this.sync(cx);
    // check는 읽기가 끝나기 전에 mod를 내려 경고가 나므로 건너뛴다.
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.assets = await assetsAvailable(home(), Object.values(ASSETS), (path) => readTextFile(path));
      cx.notify();
    });
  }

  // 보여줄 대상이 바뀐 경우에만 다시 읽는다. render에서도 부른다.
  sync(cx) {
    const space = focused()?.space;
    const remote = isRemoteSpace(spaces(), space);
    // 원격 space의 cwd는 이 machine의 경로가 아니므로 직전 폴더를 남겨 둔다.
    if (!remote) this.cwd = followRoot(this.fixed, focused()?.cwd, this.cwd, home());
    const key = remote ? "remote" : `local:${this.cwd}`;
    if (key === this.key) return;
    const keep = !remote && keepsTree(this.phase, this.root, this.cwd);
    this.key = key;
    this.seq++;
    this.openSeq++;
    this.notice = null;
    this.stale = false;
    // 같은 저장소 안의 이동은 트리(와 스크롤 위치)를 남긴 채 다시 읽는다.
    if (!keep) this.phase = remote ? "unsupported" : "loading";
    if (remote || (this.watching && relativePath(this.watching.dir, this.cwd) === null)) this.stopWatch();
    if (!remote && !checking()) this.load(this.cwd, this.seq, cx);
  }

  load(cwd, seq, cx) {
    this.loadingSeq = seq;
    cx.spawn(async (cx) => {
      let root = null;
      try {
        const top = await exec("git", [...GIT, "rev-parse", "--show-toplevel"], { cwd, timeout: TIMEOUT });
        if (seq !== this.seq) return;
        if (top.code !== 0) return this.fail(listError(top.stderr, top.code), cwd, cx);
        root = top.stdout.replace(/\r?\n$/, "");
        // 목록을 읽는 동안의 변경을 놓치지 않도록 먼저 감시한다.
        this.watch(root, cx);
        const list = await exec("git", [...GIT, "ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, timeout: TIMEOUT });
        if (seq !== this.seq) return;
        if (list.code !== 0) return this.fail(listError(list.stderr, list.code), root, cx);
        if (root !== this.root) this.expanded = new Set();
        this.root = root;
        this.tree = buildTree(splitNul(list.stdout));
        this.phase = "ready";
      } catch (error) {
        if (seq === this.seq) this.fail(String(error), root ?? cwd, cx);
      } finally {
        if (this.loadingSeq === seq) {
          this.loadingSeq = null;
          if (this.stale) {
            this.stale = false;
            this.schedule(cx);
          }
        }
        cx.notify();
      }
    });
  }

  // 오류 상태에서도 폴더가 바뀌면 다시 읽도록 감시를 남긴다.
  fail(message, dir, cx) {
    this.phase = "error";
    this.error = message;
    const target = errorWatchDir(dir, home());
    if (target) this.watch(target, cx);
    else this.stopWatch();
  }

  // 감시는 한 번에 폴더 하나만 건다.
  watch(dir, cx) {
    if (checking()) return;
    if (this.watching && !this.watching.failed && relativePath(this.watching.dir, dir) === "") return;
    this.stopWatch();
    const watching = { dir, pending: null, queued: false, failed: false };
    this.watching = watching;
    cx.spawn(async (cx) => {
      try {
        while (this.watching === watching) {
          watching.pending = watchFolder(dir);
          const batch = await watching.pending;
          const failed = this.phase === "error";
          if (this.watching === watching && needsReload(batch, dir, failed, failed && this.error === NOT_REPO)) {
            this.schedule(cx);
          }
        }
      } catch {
        // 감시할 수 없는 폴더(삭제 등). 대기 중인 재조회는 살리고, 다음 조회에서 다시 건다.
        watching.failed = true;
        if (this.watching === watching) cx.notify();
      }
    });
  }

  stopWatch() {
    this.watching?.pending?.cancel();
    this.watching = null;
  }

  // DEBOUNCE 동안의 이벤트를 한 번의 조회로 합친다. 진행 중인 조회는 버리지 않고 끝난 뒤 다시 읽는다.
  schedule(cx) {
    const watching = this.watching;
    if (!watching || watching.queued) return;
    watching.queued = true;
    cx.spawn(async (cx) => {
      await cx.sleep(DEBOUNCE);
      watching.queued = false;
      if (this.watching !== watching) return;
      if (this.loadingSeq === this.seq) this.stale = true;
      else this.load(this.cwd, ++this.seq, cx);
    });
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
    setShared(PANEL_KEY, "viewer");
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

  row({ node, depth }, colors, selected) {
    const dir = node.type === "dir";
    const kind = node.type === "file" ? kindOf(node.name) : "other";
    const clickable = dir || kind !== "other";
    const opened = isSelectedRow(selected, this.root, node);
    // 화살표 모양 행: 네이티브 사각형 + 오른쪽 끝 삼각형. 삼각형이 안 그려져도 사각형 강조는 남는다.
    const body = h_flex()
      .flex_1()
      .min_w(0)
      .h_full()
      .items_center()
      .gap(6)
      .pl(8 + depth * 14)
      .pr(2)
      // 지금 연 파일: 산호 면과 왼쪽 막대. 막대 폭만큼 안쪽 여백을 줄여 글자 위치는 그대로 둔다.
      .when(opened, (el) =>
        el
          .bg(colors.face)
          .text_color(colors.ink)
          .border_l(3)
          .border_color(colors.foreground)
          .pl(5 + depth * 14)
          .font_semibold(),
      )
      .child(h_flex().w(22).flex_none().justify_center().child(this.marker(node, kind, colors)))
      .child(div().flex_1().min_w(0).truncate().child(node.name));
    return h_flex()
      .id(rowId(node))
      .h(26)
      .flex_none()
      .items_center()
      .pr(2)
      .when(clickable, (el) =>
        el
          .cursor_pointer()
          // 선택 행은 hover에도 화살표 모양을 유지한다.
          .when(!opened, (row) => row.hover((s) => s.bg(colors.hover)))
          .on_click((_e, cx) => {
            if (dir) return this.toggle(node.path, cx);
            const path = absolutePath(this.root, node.path);
            if (kind === "md") this.select(path, cx);
            else this.openInBrowser(path, cx);
          }),
      )
      .when(!clickable, (el) => el.text_color(colors.dim))
      .child(body)
      .child(
        div()
          .w(10)
          .h_full()
          .flex_none()
          .when(opened && this.assets && !isCalm(props()), (el) => el.child(svg(ASSETS.tip).w(10).h(26).text_color(colors.face))),
      );
  }

  // 이름 앞 칸: 폴더는 접힘 화살표, md·html은 종류 표지. 표지는 글자라서 네이티브로 그린다.
  marker(node, kind, colors) {
    if (node.type === "dir") {
      const open = this.expanded.has(node.path);
      return this.assets
        ? svg(open ? ASSETS.open : ASSETS.closed).size(10).flex_none().text_color(colors.sage)
        : div().text_size(9).text_color(colors.sage).child(open ? "▼" : "▶");
    }
    if (kind === "other") return div();
    const md = kind === "md";
    return div()
      .flex_none()
      .px(1)
      .border_1()
      .border_color(colors.foreground)
      .bg(md ? colors.background : colors.foreground)
      .text_color(md ? colors.foreground : colors.background)
      .text_size(9)
      .font_bold()
      .child(md ? "MD" : "WEB");
  }

  title(colors) {
    return h_flex()
      .flex_none()
      .items_center()
      .gap(1)
      .children(
        titleLetters("FILES").map(({ char, size, inverted }) =>
          div()
            .text_size(size)
            .font_bold()
            .when(inverted, (el) => el.px(2).bg(colors.sage).text_color(colors.ink))
            .child(char),
        ),
      );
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
      background: hexColor(t.background, "#0f1114"),
      // layout colors의 input(산호)·accent_foreground(먹)·done(세이지)
      face: hexColor(t.input, "#c8645c"),
      ink: hexColor(t.accent_foreground, "#15171b"),
      sage: hexColor(t.done, "#6dbb92"),
    };
    const message = this.message();
    const rows = this.phase === "ready" ? visibleRows(this.tree, this.expanded) : [];
    // 여기서는 읽기만 한다. 선택이 바뀌면 setShared가 모든 mod를 다시 그린다.
    const selected = selectedKey(shared(SELECTED_KEY), focused()?.space);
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
          .child(this.title(colors))
          .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(colors.dim).child(title)),
      )
      .when(Boolean(this.notice), (el) =>
        el.child(div().flex_none().px(10).py(4).text_size(12).text_color(colors.dim).child(this.notice)),
      )
      .when(Boolean(this.watching?.failed), (el) =>
        el.child(
          div().flex_none().px(10).py(4).text_size(11).text_color(colors.dim)
            .child("자동 갱신을 할 수 없습니다. 다른 폴더로 옮겼다가 돌아오면 새로 읽습니다"),
        ),
      )
      .child(
        v_flex()
          .id("factory-files-tree")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .py(4)
          .children(rows.map((r) => this.row(r, colors, selected)))
          .when(Boolean(message), (el) =>
            el.child(div().px(10).py(6).text_size(12).text_color(colors.dim).child(message)),
          ),
      );
  }
}

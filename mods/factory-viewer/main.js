// 탐색기(factory-files)에서 고른 마크다운 파일을 그리는 뷰어. 파일이 바뀌면 다시 읽는다.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { checking, focused, nextCommand, props, readTextFile, run, setShared, shared, theme, watchFolder } from "herdr";
import { PANEL_KEY, SELECTED_KEY, isCalm, isOpenableLink, needsReload, panelCommand, panelTabs, parentDir, pickLatest, truncate } from "./doc.js";

const TEXT_LIMIT = 400000;
const DEBOUNCE_MS = 500;

// 헤더 룩(목업 v4). 띠와 글자를 짝으로 고정해 theme가 바뀌어도 대비가 유지된다.
const BAND = "#15171b";
const BAND_TEXT = "#e8e4da";
const BAND_DIM = "#9aa1aa";
const AMBER = "#d8b85a";
// 에셋은 장식일 뿐이라 로드되지 않아도 글자는 띠 위에서 그대로 읽힌다.
const TAB_SHAPE = "mods/factory-viewer/tab.svg";
const SLASH_SHAPE = "mods/factory-viewer/slash.svg";

/** 영역 제목: 글자마다 크기가 다르고 가운데 글자는 반전 사각형. */
const TITLE = [
  { ch: "V", size: 15 },
  { ch: "I", size: 18 },
  { ch: "E", size: 14 },
  { ch: "W", size: 17, inverted: true },
  { ch: "E", size: 15 },
  { ch: "R", size: 18 },
];

/**
 * theme() 값은 string이지만 색 메서드는 `#...`만 받는다.
 *
 * @param {string} value
 * @returns {value is `#${string}`}
 */
const isHex = (value) => value.startsWith("#");
/** @param {string} value */
const color = (value) => (isHex(value) ? value : "#808080");

/**
 * 헤더에 보일 경로: 포커스된 폴더 아래면 상대 경로, 아니면 그대로.
 *
 * @param {string} path factory-files가 정규화한 `/` 구분 절대 경로
 * @param {string | null | undefined} cwd
 */
function shortPath(path, cwd) {
  if (!cwd) return path;
  const base = cwd
    .replaceAll("\\", "/")
    .replace(/^\/\/\?\//, "")
    .replace(/^[A-Za-z]:/, (drive) => drive.toLowerCase())
    .replace(/\/+$/, "") + "/";
  return path.startsWith(base) ? path.slice(base.length) : path;
}

/**
 * "VIEWER" 제목을 얹은 기울어진 탭. calm이면 탭 모양(이미지)만 뺀다.
 *
 * @param {boolean} calm
 */
function areaTitle(calm) {
  return div().relative().flex_none().w(112).h(30)
    .when(!calm, (el) => el.child(image(TAB_SHAPE).absolute().top(0).left(0).w(112).h(30)))
    .child(h_flex().absolute().top(0).left(0).w(112).h(30).justify_center().items_center().gap(1)
      .text_color(BAND_TEXT).font_bold()
      .children(TITLE.map((letter) => div().flex_none().text_size(letter.size)
        .when(letter.inverted === true, (el) => el.px(3).mx(1).bg(AMBER).text_color(BAND))
        .child(letter.ch))));
}

export default class FactoryViewer extends View {
  /**
   * @param {import("gpui-shell").Props | undefined} _props
   * @param {import("gpui-kit").AsyncContext} cx
   */
  init(_props, cx) {
    /** @type {string | null} */
    this.loadedPath = null;
    this.text = "";
    this.truncated = false;
    /** @type {"empty" | "loading" | "ready" | "error" | "tooBig"} */
    this.phase = "empty";
    this.error = "";
    this.seq = 0;
    this.watchToken = 0;
    /** @type {import("herdr").FolderWatch | null} */
    this.pendingWatch = null;
    this.watchFailed = false;
    this.debouncing = false;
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
   * 오른쪽 패널 탭을 바꾸고 활성 탭을 shared에 기록한다. 탭 바 클릭과 키 명령(keys.json "factory-viewer:panel-<child>")이 부른다.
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

  /**
   * 선택이 바뀌었을 때만 부른다. 이전 문서를 비우고 새 파일의 watch와 읽기를 시작한다.
   *
   * @param {string | null} path
   * @param {import("gpui-kit").Context} cx
   */
  load(path, cx) {
    this.loadedPath = path;
    this.text = "";
    this.truncated = false;
    this.error = "";
    this.watch(path, cx);
    if (path === null) {
      this.seq++;
      this.phase = "empty";
      return;
    }
    this.phase = "loading";
    this.read(path, cx);
  }

  /**
   * 파일을 읽어 반영한다. 응답이 올 때까지 지금 화면은 그대로 둔다.
   * 늦게 도착한 이전 요청의 응답은 seq로 버린다.
   *
   * @param {string} path
   * @param {import("gpui-kit").Context} cx
   */
  read(path, cx) {
    const seq = ++this.seq;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(path);
        if (seq !== this.seq) return;
        if (text === null) {
          this.phase = "error";
          this.error = "파일을 찾을 수 없습니다";
          return;
        }
        const shown = truncate(text, TEXT_LIMIT);
        this.text = shown.text;
        this.truncated = shown.truncated;
        this.error = "";
        this.phase = "ready";
      } catch (e) {
        if (seq !== this.seq) return;
        if (String(e).includes("exceeds 1 MiB")) {
          this.phase = "tooBig";
        } else {
          this.phase = "error";
          this.error = `파일을 읽을 수 없습니다: ${String(e)}`;
        }
      } finally {
        cx.notify();
      }
    });
  }

  /**
   * 이전 watch를 끝내고, 파일이 있으면 그 폴더를 감시한다.
   * 읽기에 실패해도 루프는 남아 있어 파일이 다시 바뀌면 복구된다.
   *
   * @param {string | null} path
   * @param {import("gpui-kit").Context} cx
   */
  watch(path, cx) {
    const token = ++this.watchToken;
    this.pendingWatch?.cancel();
    this.pendingWatch = null;
    this.watchFailed = false;
    this.debouncing = false;
    if (path === null || checking()) return;
    const dir = parentDir(path);
    cx.spawn(async (cx) => {
      try {
        while (token === this.watchToken) {
          const pending = watchFolder(dir);
          this.pendingWatch = pending;
          const paths = await pending;
          if (token === this.watchToken && needsReload(paths, path)) this.schedule(path, cx);
        }
      } catch {
        if (token !== this.watchToken) return;
        this.watchFailed = true;
        cx.notify();
      }
    });
  }

  /**
   * 잇따른 이벤트를 한 번의 다시 읽기로 합친다.
   *
   * @param {string} path
   * @param {import("gpui-kit").Context} cx
   */
  schedule(path, cx) {
    if (this.debouncing) return;
    this.debouncing = true;
    const token = this.watchToken;
    cx.spawn(async (cx) => {
      await cx.sleep(DEBOUNCE_MS);
      if (token !== this.watchToken) return;
      this.debouncing = false;
      this.read(path, cx);
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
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
    // layout 기본 활성 자식이 viewer라 viewer가 먼저 그려진다. 저장된 탭이 changes·review면 위에서 한 번 옮긴다.
    const focus = focused();
    // space와 무관하게 마지막으로 연 문서. 다른 space·탭에 다녀와도 비지 않는다. focus는 경로 표시에만 쓴다.
    const path = pickLatest(shared(SELECTED_KEY))?.path ?? null;
    if (path !== this.loadedPath) this.load(path, cx);

    const t = theme();
    const calm = isCalm(props());
    const dim = color(t.dim);
    const border = color(t.border);

    const tabs = h_flex().flex_none().h(36).px(12).gap(8).items_end().bg(BAND).border_b_3().border_color(AMBER)
      .child(areaTitle(calm))
      .child(div().flex_1().min_w(0))
      .child(h_flex().flex_none().gap(6).items_end()
        .children(panelTabs("viewer").map((tab) => div().id(tab.id).flex_none().mb(5).px(10).py(2).text_size(11).font_bold()
          .when(tab.active, (el) => el.cursor_default().bg(AMBER).text_color(BAND))
          .when(!tab.active, (el) => el.cursor_pointer().bg(BAND_TEXT).text_color(BAND)
            .hover((s) => s.bg(AMBER))
            .on_click(() => { this.selectPanel(tab.child); }))
          .child(tab.label))));

    // 탭 띠(VIEWER) 바로 아래에 붙어 보이지 않게 파일 띠를 키워 이름 위아래에 여백을 둔다.
    const file = path === null ? null : h_flex().flex_none().h(54).px(12).gap(8).items_center()
      .bg(BAND).text_color(BAND_TEXT).border_b_1().border_color(border)
      .when(!calm, (el) => el.child(image(SLASH_SHAPE).flex_none().w(10).h(32)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().min_w(0).truncate().font_semibold().child(path.split("/").pop() ?? path))
        .child(div().min_w(0).truncate().text_size(11).text_color(BAND_DIM).child(shortPath(path, focus?.cwd))));

    const root = v_flex().id("factory-viewer").size_full().min_h(0).overflow_hidden()
      .bg(color(t.background)).text_color(color(t.foreground)).text_size(13)
      .child(tabs)
      .children(file ? [file] : [])
      .when(this.watchFailed, (el) => el.child(
        div().flex_none().px(12).py(4).text_size(11).text_color(dim).border_b_1().border_color(border)
          .child("자동 갱신을 할 수 없습니다. 다른 파일을 골랐다가 다시 선택하면 새로 읽습니다"),
      ));

    if (this.phase !== "ready") {
      const message = {
        empty: "왼쪽 탐색기에서 .md 파일을 선택하세요",
        loading: "불러오는 중…",
        error: this.error,
        tooBig: "파일이 너무 큽니다(1 MiB 초과)",
      }[this.phase];
      return root.child(div().p(12).text_color(dim).child(message));
    }

    return root
      .when(this.truncated, (el) => el.child(
        div().flex_none().px(12).py(4).text_size(11).text_color(dim).border_b_1().border_color(border)
          .child("문서가 길어 잘렸습니다(앞 400,000자만 표시)"),
      ))
      .child(v_flex().id("factory-viewer-doc").flex_1().min_h(0).px(12).pt(8)
        .child(TextView.markdown("doc", this.text).selectable(true).scrollable(true).raw_html(false)
          .on_link_click((url, cx) => {
            // 문서는 신뢰할 수 없는 입력이라 http(s) 링크만 연다.
            if (!isOpenableLink(url)) return;
            try {
              cx.open_url(url);
            } catch {
              // isOpenableLink를 통과해도 앱이 거부하는 주소(잘못된 host·port)는 무시한다.
            }
          })));
  }
}

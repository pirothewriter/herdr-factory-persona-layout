// PR 변경 요약 패널: 작업 폴더의 git 변경과 04-flow.json 을 읽어 탭 없는 한 화면(요약·흐름 도표·읽는 순서)으로 보여 주는 mod (읽기 전용)
// 계산은 changes-load·changes-view·tasks·watch 가 하고, 이 파일은 읽기 연결·watch·render만 한다. 모든 글자는 평문이다.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, props, readTextFile, run, setShared, shared, theme, watchFolder } from "herdr";
import { loadChanges } from "./changes-load.js";
import { errorsNote, flowSteps, headline, readingRows, statusLine } from "./changes-view.js";
import { REVIEW_KEY, restoreSlug, taskRows, taskSummary } from "./panel.js";
import { isSafeSlug, parseRuns, parseTasksMd, pickSlug } from "./tasks.js";
import { isRelevantEvent, localDate, watchDirs } from "./watch.js";

const FONT = "PP Fraktion Mono";
const DEBOUNCE_MS = 500;
const GIT_TIMEOUT_MS = 20000;
const ACCENT = "#c8645c";
const PAPER = "#f2eee4";
const INK = "#15171b";

/**
 * gpui의 색 타입(`#…`)으로 좁힌다. 값이 `#...`이 아니면 대체색.
 *
 * @param {string | undefined} value
 * @param {`#${string}`} fallback
 * @returns {`#${string}`}
 */
const hexColor = (value, fallback) => (typeof value === "string" && value.startsWith("#") ? /** @type {`#${string}`} */ (value) : fallback);

/** calm prop이 true면 강조 색 변화를 줄인다. @param {any} given */
const isCalm = (given) => given?.calm === true;

/** @param {Record<string, string>} t */
const palette = (t) => ({
  frame: hexColor(t.chrome, "#1b1e23"),
  card: hexColor(t.background, "#0f1114"),
  pop: hexColor(t.popover, "#23272d"),
  raised: hexColor(t.raised, "#2b3037"),
  border: hexColor(t.border, "#373d45"),
  fg: hexColor(t.foreground, "#d9d6cd"),
  muted: hexColor(t.muted, "#b4bac2"),
  dim: hexColor(t.dim, "#9aa1aa"),
  warn: hexColor(t.working, "#d8b85a"),
});

/** @param {unknown} v */
const optString = (v) => (typeof v === "string" && v !== "" ? v : undefined);

export default class FactoryReview extends View {
  init() {
    /** @type {string | null | undefined} 지금 보여주는 factory prop. undefined는 아직 시작 전 */
    this.factory = undefined;
    /** @type {string | null | undefined} 지금 반영한 slug prop 원문 */
    this.fixedProp = undefined;
    /** @type {string | null} props.slug로 고정된 slug(안전할 때만) */
    this.fixed = null;
    this.slugUnsafe = false;
    /** @type {string | null} */
    this.slug = null;
    /** @type {string[]} 오늘 런 로그의 slug(최신순) */
    this.slugs = [];
    /** 목록에서 직접 고른 slug가 있으면 최근 활성 slug로 자동 갱신하지 않는다 */
    this.manual = false;
    /** 시작할 때 shared에서 복원한 slug를 아직 확인하지 않았는지. 명세 폴더나 worktree가 사라졌으면 버린다 */
    this.restored = false;
    /** @type {import("./changes.js").ChangeModel | null} */
    this.model = null;
    /** @type {"loading" | "empty" | "noRepo" | "ready" | "error"} */
    this.phase = "loading";
    /** noRepo·error 의 사유 */
    this.detail = "";
    this.runsFailed = false;
    this.picking = false;
    this.seq = 0;
    this.reloading = false;
    this.again = false;
    this.watchToken = 0;
    /** @type {Map<string, import("herdr").FolderWatch>} */
    this.watches = new Map();
    /** @type {string | null | undefined} watch를 걸어 둔 slug. undefined는 아직 안 걸었음 */
    this.watchedSlug = undefined;
    this.watchFailed = false;
    this.debouncing = false;
    /** @type {string} unit·repo·base prop 을 합친 키. 바뀌면 다시 읽는다 */
    this.readKey = "";
    /** @type {ReturnType<typeof parseTasksMd> | null} slug의 03-tasks.md 해석 결과. 파일이 없거나 slug가 없으면 null */
    this.tasks = null;
    /** 작업 절을 펼쳤는지. slug·factory가 바뀌어도 유지한다 */
    this.tasksOpen = true;
  }

  /**
   * factory·slug prop이 바뀌었을 때만 부른다. 이전 watch를 끝내고 처음부터 다시 읽는다.
   *
   * @param {string | null} factory
   * @param {string | null} fixed
   * @param {import("gpui-kit").Context} cx
   */
  start(factory, fixed, cx) {
    for (const pending of this.watches.values()) pending.cancel();
    this.watches.clear();
    this.watchToken++;
    this.seq++;
    this.reloading = false;
    this.again = false;
    this.factory = factory;
    this.fixedProp = fixed;
    this.slugUnsafe = fixed !== null && !isSafeSlug(fixed);
    this.fixed = fixed !== null && !this.slugUnsafe ? fixed : null;
    this.slug = this.fixed;
    this.slugs = [];
    this.manual = false;
    this.restored = false;
    if (this.fixed === null && !this.slugUnsafe) {
      const saved = restoreSlug(shared(REVIEW_KEY));
      if (saved !== null) { this.slug = saved; this.manual = true; this.restored = true; }
    }
    this.model = null;
    this.tasks = null;
    this.phase = "loading";
    this.detail = "";
    this.runsFailed = false;
    this.picking = false;
    this.watchedSlug = undefined;
    this.watchFailed = false;
    this.debouncing = false;
    if (factory === null) return;
    this.reload(cx);
  }

  /**
   * 오늘 런 로그로 slug를 정하고 그 slug의 변경을 읽는다. 읽는 동안 이전 화면은 그대로 둔다.
   * 한 번에 하나만 읽고(읽는 중 요청은 끝난 뒤 한 번 더), 늦게 도착한 이전 요청의 응답은 seq로 버린다.
   *
   * @param {import("gpui-kit").Context} cx
   */
  reload(cx) {
    const factory = this.factory;
    if (!factory || checking()) return;
    if (this.reloading) {
      this.again = true;
      return;
    }
    this.reloading = true;
    const seq = ++this.seq;
    /** @type {string | null} 이 요청이 읽는 slug. 읽는 중 다른 slug 로 바뀌면 결과를 버린다 */
    let target = null;
    cx.spawn(async (cx) => {
      try {
        const today = localDate(new Date());
        /** @type {string | null} */
        let runs = null;
        let runsFailed = false;
        try {
          runs = await readTextFile(`${factory}/logs/runs/${today}.jsonl`);
        } catch {
          runsFailed = true;
        }
        if (seq !== this.seq) return;
        const parsed = parseRuns(runs);
        this.slugs = parsed.slugs.map((s) => s.slug).filter((s) => isSafeSlug(s));
        this.runsFailed = runsFailed;
        const slug = this.slugUnsafe ? null : this.fixed ?? (this.manual ? this.slug : pickSlug(parsed.slugs, null));
        if (slug !== this.slug) this.switchTo(slug);
        if (this.watchedSlug !== slug) this.watchAll(factory, slug, cx);
        target = slug;
        if (slug === null) {
          this.model = null;
          this.tasks = null;
          this.phase = "empty";
          return;
        }
        // 시작할 때 복원한 slug는 명세 폴더가 남아 있는지 먼저 본다. 없으면 저장값을 버리고 자동 추적으로 돌아간다.
        if (this.restored) {
          /** @type {string | null} */
          let intake = null;
          try {
            intake = await readTextFile(`${factory}/doc/specs/${slug}/00-intake.md`);
          } catch {
            intake = null;
          }
          if (seq !== this.seq || slug !== this.slug) return;
          if (intake === null) {
            this.dropRestored();
            return;
          }
        }
        // 작업 절: 이 slug의 03-tasks.md. 늦게 온 응답·다른 slug의 응답은 버린다.
        try {
          const text = await readTextFile(`${factory}/doc/specs/${slug}/03-tasks.md`);
          if (seq !== this.seq || slug !== this.slug) return;
          this.tasks = parseTasksMd(text);
        } catch {
          if (seq !== this.seq || slug !== this.slug) return;
          this.tasks = null;
        }
        const given = props();
        const unit = optString(given?.unit);
        const repoProp = optString(given?.repo);
        const baseProp = optString(given?.base);
        const result = await loadChanges({
          exec: (c, a, o) => exec(c, a, o),
          readTextFile: (p) => readTextFile(p),
          factory,
          slug,
          timeout: GIT_TIMEOUT_MS,
          ...(unit !== undefined ? { unit } : {}),
          ...(repoProp !== undefined ? { repoProp } : {}),
          ...(baseProp !== undefined ? { baseProp } : {}),
        });
        if (seq !== this.seq || slug !== this.slug) return;
        if (result.phase === "ready" && result.model) {
          this.restored = false;
          this.model = result.model;
          this.phase = "ready";
          this.detail = "";
        } else if (this.restored && result.phase === "noRepo" && result.reason === "worktree가 없습니다") {
          this.dropRestored();
          return;
        } else {
          this.model = null;
          this.phase = "noRepo";
          this.detail = result.reason ?? "";
        }
      } catch (e) {
        if (seq !== this.seq || (target !== null && target !== this.slug)) return;
        this.detail = String(e);
        if (this.model === null) this.phase = "error";
      } finally {
        if (seq === this.seq) {
          this.reloading = false;
          if (this.again) {
            this.again = false;
            this.reload(cx);
          }
        }
        cx.notify();
      }
    });
  }

  /**
   * 복원한 slug를 버린다. 저장값을 지우고 자동 추적으로 돌아간 뒤, finally가 reload를 한 번 더 해서 pickSlug로 고른다.
   */
  dropRestored() {
    this.restored = false;
    this.manual = false;
    setShared(REVIEW_KEY, null);
    this.again = true;
  }

  /**
   * 다른 slug로 바꾼다. 이전 slug의 모델과 작업 목록은 버린다.
   *
   * @param {string | null} slug
   */
  switchTo(slug) {
    this.slug = slug;
    this.model = null;
    this.tasks = null;
    this.phase = "loading";
  }

  /**
   * 명세·런 로그 폴더를 각각 별도 spawn으로 감시한다(증거 폴더는 이 패널이 읽지 않으므로 제외). slug가 바뀌면 이전 감시는 취소한다.
   *
   * @param {string} factory
   * @param {string | null} slug
   * @param {import("gpui-kit").Context} cx
   */
  watchAll(factory, slug, cx) {
    for (const pending of this.watches.values()) pending.cancel();
    this.watches.clear();
    this.watchedSlug = slug;
    this.watchFailed = false;
    this.debouncing = false;
    const token = ++this.watchToken;
    if (checking()) return;
    for (const dir of watchDirs(factory, slug)) {
      if (dir.includes("/logs/evidence/")) continue;
      this.watch(dir, token, cx);
    }
  }

  /**
   * 폴더 하나를 계속 감시한다. 런 로그 폴더는 오늘 파일의 이벤트만 인정한다.
   *
   * @param {string} dir
   * @param {number} token
   * @param {import("gpui-kit").Context} cx
   */
  watch(dir, token, cx) {
    cx.spawn(async (cx) => {
      try {
        while (token === this.watchToken) {
          const pending = watchFolder(dir);
          this.watches.set(dir, pending);
          const paths = await pending;
          const only = dir.endsWith("/logs/runs") ? `${localDate(new Date())}.jsonl` : undefined;
          if (token === this.watchToken && isRelevantEvent(paths, dir, only)) this.schedule(cx);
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
   * 목록에서 slug를 고른다(mod 안의 상태만 바꾼다).
   *
   * @param {string} slug
   * @param {import("gpui-kit").Context} cx
   */
  choose(slug, cx) {
    this.picking = false;
    if (slug !== this.slug) {
      this.manual = true;
      this.restored = false;
      setShared(REVIEW_KEY, { slug });
      this.switchTo(slug);
      this.reload(cx);
    }
    cx.notify();
  }

  /**
   * 흐름 도표: 단계 카드를 위에서 아래로 쌓고 사이에 "↓", 반복 구간 끝에 "↺ 자동 반복" 한 줄.
   *
   * @param {ReturnType<typeof palette>} c
   * @param {import("./changes.js").ChangeModel} model
   */
  flowTab(c, model) {
    const steps = flowSteps(model);
    if (!Array.isArray(steps)) return [div().p(12).text_color(c.muted).child(steps.empty)];
    return steps.flatMap((s) => [
      h_flex().id(`step-${s.n}`).flex_none().items_start().gap(10).px(10).py(6).bg(c.card).border_1()
        .border_color(s.loop ? c.warn : c.border)
        .child(div().flex_none().w(22).h(22).rounded_full().flex().items_center().justify_center().text_size(12)
          .bg(s.loop ? c.warn : c.raised).text_color(s.loop ? INK : c.fg).child(String(s.n)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().items_baseline().gap(8)
            .child(div().min_w(0).text_color(s.loop ? c.warn : c.fg).child(s.text))
            .when(s.loopNote !== "", (el) => el.child(div().flex_none().px(6).border_1().border_color(c.warn).text_color(c.warn).text_size(11).child(s.loopNote))))
          .when(s.files !== "", (el) => el.child(div().text_size(11).text_color(c.dim).child(s.files)))),
      ...(s.loopEnd ? [div().id(`repeat-${s.n}`).flex_none().px(10).py(2).text_size(11).text_color(c.warn).child("↺ 자동 반복")] : []),
      ...(s.next ? [div().id(`down-${s.n}`).flex_none().px(10).py(2).text_size(11).text_color(c.muted).child("↓")] : []),
    ]);
  }

  /**
   * @param {ReturnType<typeof palette>} c
   * @param {import("./changes.js").ChangeModel} model
   */
  readingTab(c, model) {
    const rows = readingRows(model);
    if (rows.length === 0) return [div().p(12).text_color(c.muted).child("읽을 파일이 없습니다")];
    return rows.map((r) => h_flex().id(`read-${r.n}`).flex_none().items_start().gap(10).mb(6).px(10).py(6).bg(c.card).border_1().border_color(c.border)
      .child(div().flex_none().w(22).text_color(c.dim).child(String(r.n)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().items_baseline().gap(8)
          .child(div().min_w(0).truncate().text_color(c.fg).child(r.path))
          .when(r.role !== "", (el) => el.child(div().flex_none().text_size(11.5).text_color(c.muted).child(r.role))))
        .when(r.testNote !== "", (el) => el.child(div().text_size(11).text_color(r.test === null ? c.warn : c.dim).child(r.testNote)))));
  }

  /**
   * 스크롤 영역 안: 상태 안내, 또는 요약·오류 한 줄·흐름 도표·읽는 순서.
   *
   * @param {ReturnType<typeof palette>} c
   */
  body(c) {
    const note = (/** @type {string} */ text) => div().p(12).text_color(c.muted).child(text);
    if (this.slugUnsafe) return [note("slug prop이 안전하지 않아 읽지 않았습니다(경로 구분자·공백·.. 등 불가)")];
    const model = this.model;
    if (model === null) {
      if (this.phase === "empty") return [note(this.runsFailed ? "오늘 런 로그를 읽지 못했습니다" : statusLine("empty", ""))];
      if (this.phase === "noRepo") return [note(statusLine("noRepo", this.detail))];
      if (this.phase === "error") return [note(statusLine("error", this.detail))];
      return [note(statusLine("loading", ""))];
    }
    const errors = errorsNote(model);
    return [
      div().flex_none().mb(4).text_color(c.fg).text_size(14).child(headline(model)),
      ...(errors !== "" ? [div().flex_none().mb(6).text_size(12).text_color(c.warn).child(errors)] : []),
      v_flex().flex_none().mt(6).mb(10).children(this.flowTab(c, model)),
      div().flex_none().mb(4).text_size(11).text_color(c.muted).child("읽는 순서"),
      ...this.readingTab(c, model),
    ];
  }

  /**
   * slug 줄 아래의 접을 수 있는 작업 절: 헤더 한 줄(요약) + 펼쳤을 때 task 한 줄씩(자체 스크롤).
   *
   * @param {ReturnType<typeof palette>} c
   * @param {`#${string}`} accent calm이면 c.fg
   */
  tasksSection(c, accent) {
    if (this.slug === null) return [];
    const head = h_flex().id("factory-review-tasks-toggle").flex_none().items_center().gap(8).px(12).py(5).cursor_pointer()
      .bg(c.card).border_b_1().border_color(c.border).text_size(12)
      .hover((s) => s.bg(c.raised))
      .on_click((_e, cx) => { this.tasksOpen = !this.tasksOpen; cx.notify(); })
      .child(div().flex_1().min_w(0).truncate().text_color(c.muted)
        .child(this.tasks === null ? "작업 · 03-tasks.md 없음" : `작업 · ${taskSummary(this.tasks)}`))
      .when(this.tasks !== null, (el) => el.child(div().flex_none().text_color(c.dim).child(this.tasksOpen ? "▾" : "▸")));
    const rows = this.tasksOpen && this.tasks !== null && this.tasks.length > 0 ? taskRows(this.tasks) : [];
    if (rows.length === 0) return [head];
    const tone = (/** @type {string} */ status) =>
      status === "blocked" ? c.warn : status === "completed" ? c.dim : status === "in_progress" ? accent : c.muted;
    const list = v_flex().id("factory-review-tasks").flex_none().max_h(160).overflow_y_scrollbar().py(4)
      .bg(c.card).border_b_1().border_color(c.border)
      .children(rows.map((r) => h_flex().id(`task-${r.id}`).flex_none().items_center().gap(8).px(12).py(2).text_size(12)
        .text_color(tone(r.status))
        .child(div().flex_none().w(32).child(r.id))
        .child(div().flex_1().min_w(0).truncate().child(r.title))
        .child(div().flex_none().child(r.failures > 0 ? `${r.label} · 실패 ${r.failures}` : r.label))));
    return [head, list];
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    const given = props();
    const factory = typeof given?.factory === "string" && given.factory !== "" ? given.factory : null;
    const fixed = typeof given?.slug === "string" && given.slug !== "" ? given.slug : null;
    // 앱 검사(check) 중에는 읽기·watch를 시작하지 않고, 검사가 끝난 뒤 첫 render에서 시작한다.
    if (!checking() && (factory !== this.factory || fixed !== this.fixedProp)) this.start(factory, fixed, cx);
    // unit·repo·base 가 바뀌면 처음부터가 아니라 다시 읽기만 한다(진행 중이면 끝난 뒤 한 번 더).
    const readKey = JSON.stringify([optString(given?.unit), optString(given?.repo), optString(given?.base)]);
    if (readKey !== this.readKey) {
      const first = this.readKey === "";
      this.readKey = readKey;
      if (!first) this.reload(cx);
    }

    const t = theme();
    const c = palette(t);
    // calm이면 강조 색을 쓰지 않는다(현재 화면에 모션은 없고, 강조 색 대신 중립 테두리만 남긴다).
    const calm = isCalm(given);
    const accent = calm ? c.fg : ACCENT;
    const root = v_flex().id("factory-review").size_full().min_h(0).overflow_hidden()
      .bg(c.frame).text_color(c.fg).text_size(13).font_family(FONT);
    if (factory === null) return root.child(div().p(12).text_color(c.muted).child("factory prop 누락"));

    const header = h_flex().flex_none().h(36).px(10).gap(8).items_center().bg(c.frame)
      .child(div().flex_none().text_color(accent).font_bold().text_size(15).child("PR 변경 요약"))
      .child(div().flex_1().min_w(0))
      .child(div().id("factory-review-back").flex_none().px(9).py(3).cursor_pointer().bg(PAPER).text_color(INK).text_size(12)
        .on_click(() => { run("layout.select", { stack: "panel-body", child: "viewer" }); })
        .child("viewer"));

    const slugRow = h_flex().flex_none().items_center().gap(8).px(12).py(6).bg(c.card).border_t_1().border_b_1().border_color(c.border)
      .child(div().flex_none().w(4).h(22).bg(accent))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(10).text_color(c.dim).child("slug"))
        .child(div().min_w(0).truncate().text_color(c.fg).child(this.slug ?? "(없음)")))
      .when(this.fixed === null && this.slugs.length > 0, (el) => el.child(
        div().id("factory-review-pick").flex_none().px(10).py(3).cursor_pointer().border_1().border_color(c.border).text_color(c.fg).text_size(12)
          .hover((s) => s.border_color(accent))
          .on_click((_e, cx) => { this.picking = !this.picking; cx.notify(); })
          .child(this.picking ? "닫기" : "변경"),
      ));

    const list = !this.picking ? null : v_flex().flex_none().bg(c.pop).border_b_1().border_color(c.border)
      .children(this.slugs.map((slug) => div().id(`slug-${slug}`).px(12).pl(28).py(5).cursor_pointer().min_w(0).truncate()
        .text_color(slug === this.slug ? accent : c.muted)
        .hover((s) => s.bg(c.raised).text_color(c.fg))
        .on_click((_e, cx) => this.choose(slug, cx))
        .child(slug)));

    return root
      .child(header)
      .child(slugRow)
      .children(list ? [list] : [])
      .children(this.tasksSection(c, accent))
      .when(this.watchFailed, (el) => el.child(
        div().flex_none().mx(12).mt(8).px(10).py(6).border_1().border_dashed().border_color(c.warn).text_color(c.warn).text_size(12.5)
          .child("자동 갱신을 할 수 없습니다 — 파일 감시가 실패했습니다. 마지막으로 읽은 내용을 보여 줍니다."),
      ))
      .child(v_flex().id("factory-review-body").flex_1().min_h(0).overflow_y_scrollbar().px(12).pt(10).pb(12)
        .children(this.body(c)));
  }
}

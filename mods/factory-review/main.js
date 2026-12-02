// PR 리뷰 시각화: 팩토리의 task 증거를 읽어 전체 판정·task 카드·지적을 보여주는 mod (읽기 전용)
// 계산은 같은 폴더의 순수 모듈(tasks·evidence·providers·view·layout·watch)이 하고, 이 파일은 읽기 연결·watch·render만 한다.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, props, readTextFile, run, theme, watchFolder } from "herdr";
import { localEvidence } from "./providers.js";
import { isSafeSlug, parseRuns, pickSlug } from "./tasks.js";
import { REVIEW_ACCENT, REVIEW_INK, cardLines, hexColor, isCalm, pulseFor, reviewStamp, stageChips, stampFor, strengthLabel, summaryChips, titleLetters } from "./view.js";
import { legacyCount, taskErrors } from "./layout.js";
import { isRelevantEvent, localDate, watchDirs } from "./watch.js";

const FONT = "PP Fraktion Mono";
const DEBOUNCE_MS = 500;
// 목업(06-mockup-review-v1)의 팔레트(대비 4.5 이상). 중립색은 theme()에서 오고, 이 값들은 영역 고정색이다.
const PAL = /** @type {const} */ ({ coral: "#c8645c", face: "#a14139", soft: "#432725", blocked: "#eea59d", paper: "#f2eee4", ink: "#15171b", sage: "#6dbb92", amber: "#d8b85a" });
// 장식 에셋은 svg() 틴트로 그린다. 에셋이 없어도 글자·면·테두리로 동작한다.
const ASSETS = {
  stripe: "mods/factory-review/stripe.svg",
  tip: "mods/factory-review/tip.svg",
  slash: "mods/factory-review/slash.svg",
  tipBig: "mods/factory-review/tip-big.svg",
  slashBig: "mods/factory-review/slash-big.svg",
};

/**
 * theme() 중립색. 값이 `#...`이 아니면 목업 값으로 대신한다.
 *
 * @param {Record<string, string>} t
 */
const palette = (t) => ({
  frame: hexColor(t.chrome, "#1b1e23"),
  card: hexColor(t.background, "#0f1114"),
  pop: hexColor(t.popover, "#23272d"),
  raised: hexColor(t.raised, "#2b3037"),
  border: hexColor(t.border, "#373d45"),
  fg: hexColor(t.foreground, "#d9d6cd"),
  muted: hexColor(t.muted, "#b4bac2"),
  dim: hexColor(t.dim, "#9aa1aa"),
});

/**
 * 도장 색: 면(있으면 채움)·테두리·글자, 윤곽선이 점선인지, 끝을 삼각(tip)으로 마감하는지.
 *
 * @param {string} tone
 * @param {ReturnType<typeof palette>} c
 * @returns {{ face: `#${string}` | null, edge: `#${string}`, fg: `#${string}`, dashed: boolean, tip: boolean }}
 */
function stampLook(tone, c) {
  switch (tone) {
    case "blocked":
    case "fix":
    case "p0":
      return { face: PAL.face, edge: PAL.face, fg: PAL.paper, dashed: false, tip: true };
    case "ready":
      return { face: PAL.sage, edge: PAL.sage, fg: PAL.ink, dashed: false, tip: true };
    case "progress":
      return { face: null, edge: c.fg, fg: c.fg, dashed: false, tip: false };
    case "pass":
      return { face: null, edge: PAL.sage, fg: PAL.sage, dashed: false, tip: false };
    case "p1":
      return { face: null, edge: PAL.amber, fg: PAL.amber, dashed: false, tip: false };
    case "p2":
      return { face: null, edge: c.dim, fg: c.dim, dashed: false, tip: false };
    default:
      return { face: null, edge: c.dim, fg: c.dim, dashed: true, tip: false };
  }
}

/**
 * 도장. calm이면 기울기 에셋(끝 마감)과 점멸을 뺀 직사각형만 남는다.
 *
 * @param {ReturnType<typeof palette>} c
 * @param {string} label
 * @param {string} tone
 * @param {boolean} calm
 * @param {boolean} [big]
 */
function stamp(c, label, tone, calm, big = false) {
  const look = stampLook(tone, c);
  const height = big ? 28 : 20;
  let box = h_flex().flex_none().items_center().h(height).px(big ? 10 : 6).border_1().border_color(look.edge).text_color(look.fg)
    .text_size(big ? 13 : 10.5).font_bold().font_family(FONT).whitespace_nowrap();
  if (look.face) box = box.bg(look.face);
  if (look.dashed) box = box.border_dashed();
  let whole = h_flex().flex_none().items_center().child(box.child(label));
  if (!calm) {
    const asset = look.tip ? (big ? ASSETS.tipBig : ASSETS.tip) : big ? ASSETS.slashBig : ASSETS.slash;
    whole = whole.child(svg(asset).flex_none().w(big ? 8 : 6).h(height).text_color(look.edge));
  }
  const pulse = pulseFor({ tone }, calm);
  return pulse ? whole.loop("opacity", pulse) : whole;
}

/**
 * 테두리 있는 작은 글자 칸(요약 칩).
 *
 * @param {ReturnType<typeof palette>} c
 * @param {string} label
 * @param {"normal" | "p0" | "warn"} tone
 */
function chip(c, label, tone) {
  const edge = tone === "p0" ? PAL.face : tone === "warn" ? PAL.amber : c.border;
  const text = tone === "p0" ? PAL.blocked : tone === "warn" ? PAL.amber : c.fg;
  return div().flex_none().px(8).py(1).border_1().border_color(edge).bg(c.card).text_color(text).text_size(12).whitespace_nowrap().child(label);
}

/**
 * 단계 칩 5개. 도달한 단계까지 채우고 마지막 칸은 종이색 테두리로 표시한다(calm이면 테두리 없음).
 *
 * @param {ReturnType<typeof palette>} c
 * @param {import("./evidence.js").TaskReview["stage"]} stage
 * @param {boolean} calm
 */
function stages(c, stage, calm) {
  return h_flex().flex_none().gap(2)
    .children(stageChips(stage).map((s) => {
      const filled = s.tone === "filled";
      return div().flex_none().min_w(20).px(4).border_1().text_size(10.5).whitespace_nowrap()
        .border_color(filled ? (s.last && !calm ? PAL.paper : PAL.face) : c.border)
        .when(filled, (el) => el.bg(PAL.face).text_color(PAL.paper))
        .when(!filled, (el) => el.text_color(c.dim))
        .child(s.label);
    }));
}

/**
 * 지적 한 줄: 심각도 도장 + 일반 텍스트(마크다운·HTML·링크 해석 없음) + 해소/보류 표지.
 *
 * @param {ReturnType<typeof palette>} c
 * @param {string} id
 * @param {import("./view.js").FindingLine} line
 * @param {boolean} calm
 */
function findingRow(c, id, line, calm) {
  const body = v_flex().flex_1().min_w(0).text_size(12.5)
    .text_color(line.dim ? c.dim : line.status === "deferred" ? c.muted : c.fg)
    .when(line.legacyLabel !== null, (el) => el.child(
      h_flex().child(div().px(5).border_1().border_dashed().border_color(PAL.amber).text_color(PAL.amber).text_size(10.5).child(line.legacyLabel ?? "")),
    ))
    .child(div().when(line.strike, (el) => el.line_through()).child(line.text))
    .when(line.location !== undefined, (el) => el.child(div().text_size(11).text_color(c.dim).child(line.location ?? "")));
  return h_flex().id(id).items_start().gap(8).mt(6)
    .child(stamp(c, line.sev, line.sev.toLowerCase(), calm))
    .child(body)
    .when(line.badge !== null, (el) => el.child(
      div().flex_none().px(5).mt(2).border_1().border_color(c.border).text_color(c.dim).text_size(10.5).child(line.badge ?? ""),
    ));
}

/**
 * 파일 읽기·상태 오류를 전달하는 점선 안내 칸.
 *
 * @param {ReturnType<typeof palette>} c
 * @param {string[]} lines
 */
function notesBox(c, lines) {
  return v_flex().flex_none().mt(6).mb(8).px(10).py(6).bg(c.card).border_1().border_dashed().border_color(c.border).text_size(12).text_color(c.muted)
    .children(lines.map((line) => div().child(`· ${line}`)));
}

export default class FactoryReview extends View {
  init() {
    /** @type {string | null | undefined} 지금 보여주는 factory prop. undefined는 아직 시작 전 */
    this.factory = undefined;
    /** @type {string | null | undefined} 지금 반영한 slug prop 원문. undefined는 아직 시작 전 */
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
    /** @type {import("./evidence.js").ReviewModel | null} */
    this.model = null;
    /** @type {"loading" | "ready" | "empty" | "error"} */
    this.phase = "loading";
    this.error = "";
    this.runsFailed = false;
    /** @type {Set<string>} 펼친 task id */
    this.expanded = new Set();
    this.picking = false;
    this.seq = 0;
    this.watchToken = 0;
    /** @type {Map<string, import("herdr").FolderWatch>} */
    this.watches = new Map();
    /** @type {string | null | undefined} watch를 걸어 둔 slug. undefined는 아직 안 걸었음 */
    this.watchedSlug = undefined;
    this.watchFailed = false;
    this.debouncing = false;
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
    this.factory = factory;
    this.fixedProp = fixed;
    this.slugUnsafe = fixed !== null && !isSafeSlug(fixed);
    this.fixed = fixed !== null && !this.slugUnsafe ? fixed : null;
    this.slug = this.fixed;
    this.slugs = [];
    this.manual = false;
    this.model = null;
    this.phase = "loading";
    this.error = "";
    this.runsFailed = false;
    this.expanded.clear();
    this.picking = false;
    this.watchedSlug = undefined;
    this.watchFailed = false;
    this.debouncing = false;
    if (factory === null) return;
    this.reload(cx);
  }

  /**
   * 오늘 런 로그로 slug를 정하고 그 slug의 증거를 읽는다. 읽는 동안 이전 화면은 그대로 둔다.
   * 늦게 도착한 이전 요청의 응답은 seq로 버린다.
   *
   * @param {import("gpui-kit").Context} cx
   */
  reload(cx) {
    const factory = this.factory;
    if (!factory || checking()) return;
    const seq = ++this.seq;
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
        if (slug === null) {
          this.model = null;
          this.phase = "empty";
          return;
        }
        const model = await localEvidence.load({ factory, slug, today, read: (path) => readTextFile(path) });
        if (seq !== this.seq) return;
        this.model = model;
        this.phase = "ready";
        this.error = "";
      } catch (e) {
        if (seq !== this.seq) return;
        this.error = String(e);
        if (this.model === null) this.phase = "error";
      } finally {
        cx.notify();
      }
    });
  }

  /**
   * 다른 slug로 바꾼다. 이전 slug의 모델·펼침 상태는 버린다.
   *
   * @param {string | null} slug
   */
  switchTo(slug) {
    this.slug = slug;
    this.model = null;
    this.phase = "loading";
    this.expanded.clear();
  }

  /**
   * 증거·명세·런 로그 세 폴더를 각각 별도 spawn으로 감시한다. slug가 바뀌면 이전 감시는 취소한다.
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
    for (const dir of watchDirs(factory, slug)) this.watch(dir, token, cx);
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
      this.switchTo(slug);
      this.reload(cx);
    }
    cx.notify();
  }

  /**
   * 카드 한 장의 펼침을 토글한다.
   *
   * @param {string} id
   * @param {import("gpui-kit").Context} cx
   */
  toggle(id, cx) {
    if (!this.expanded.delete(id)) this.expanded.add(id);
    cx.notify();
  }

  /**
   * @param {ReturnType<typeof palette>} c
   * @param {boolean} calm
   * @param {import("./evidence.js").TaskReview} task
   * @param {Map<string, { label: string, detail: string }>} errors
   */
  card(c, calm, task, errors) {
    const open = this.expanded.has(task.id);
    const view = cardLines(task, open);
    const clickable = view.lines.length > 0;
    const error = errors.get(task.id);
    const strength = strengthLabel(task.strength.required, task.strength.achieved);
    const statusColor = { done: PAL.sage, run: PAL.amber, blk: PAL.blocked, wait: c.dim }[/** @type {"done" | "run" | "blk" | "wait"} */ (view.head.status.tone)] ?? c.dim;
    const review = reviewStamp(task.review);
    const blocked = task.status === "blocked";
    return v_flex().id(`card-${task.id}`).relative().flex_none().mt(7).pl(16).pr(10).py(7)
      .bg(open ? PAL.soft : c.card).border_1().border_color(open ? PAL.coral : blocked ? PAL.face : c.border)
      .when(error !== undefined, (el) => el.border_dashed())
      .when(clickable, (el) => el.cursor_pointer().on_click((_e, cx) => this.toggle(task.id, cx)))
      .child(div().absolute().left(0).top(0).bottom(0).w(6).overflow_hidden()
        .child(calm ? div().size_full().bg(PAL.coral) : svg(ASSETS.stripe).absolute().top(0).left(0).w(6).h(600).text_color(PAL.coral)))
      .child(h_flex().items_baseline().gap(8)
        .child(div().flex_none().text_size(11).text_color(open ? PAL.blocked : c.dim).child(view.head.id))
        .child(div().flex_1().min_w(0).truncate().text_color(c.fg).child(view.head.title))
        .child(div().flex_none().text_size(11).text_color(statusColor).child(view.head.status.label)))
      .child(h_flex().flex_wrap().items_center().gap(6).mt(6)
        .child(stages(c, task.stage, calm))
        .child(stamp(c, review.label, review.tone, calm))
        .child(div().flex_none().text_size(11.5).text_color(strength.short ? PAL.amber : c.muted).whitespace_nowrap().child(strength.text))
        .child(div().flex_none().text_size(11.5).text_color(task.failures > 0 ? PAL.blocked : c.muted).whitespace_nowrap().child(`실패 ${task.failures}`))
        .child(div().flex_none().text_size(11.5).text_color(c.muted).whitespace_nowrap().child(`파일 ${task.files}`)))
      .when(error !== undefined, (el) => el.child(
        div().mt(6).text_size(12.5).text_color(PAL.amber).child(`${error?.label ?? ""} — ${error?.detail ?? ""}`),
      ))
      .children(view.lines.map((line, i) => findingRow(c, `finding-${task.id}-${i}`, line, calm)))
      .when(view.more > 0, (el) => el.child(div().mt(5).text_size(11.5).text_color(c.dim).child(`${view.moreLabel} (클릭)`)))
      .when(open && view.lines.length > 0, (el) => el.child(
        div().mt(8).pt(5).border_t_1().border_color(c.border).text_size(11).text_color(c.dim)
          .child("지적 문장은 일반 텍스트입니다 — 마크다운·HTML·링크를 해석하지 않습니다."),
      ));
  }

  /**
   * 스크롤 영역 안: 판정·reason·요약 칩·notes·카드 목록, 또는 상태 안내.
   *
   * @param {ReturnType<typeof palette>} c
   * @param {boolean} calm
   */
  body(c, calm) {
    const note = (/** @type {string} */ text) => div().p(12).text_color(c.muted).child(text);
    if (this.slugUnsafe) return [note("slug prop이 안전하지 않아 읽지 않았습니다(경로 구분자·공백·.. 등 불가)")];
    if (this.phase === "empty") {
      return [note(this.runsFailed ? "오늘 런 로그를 읽지 못했습니다" : "오늘 활성 slug가 없습니다 — 런 로그에 이 팩토리의 활동이 생기면 나타납니다")];
    }
    const model = this.model;
    if (model === null) return [note(this.phase === "error" ? `증거를 읽지 못했습니다: ${this.error}` : "불러오는 중…")];
    const verdict = stampFor(model.verdict.label);
    if (model.verdict.label === "EMPTY") {
      return [
        v_flex().items_center().py(26).gap(12).text_color(c.muted)
          .child(stamp(c, verdict.label, verdict.tone, calm, true))
          .child(div().child("이 slug는 아직 증거가 없습니다")),
        ...(model.notes.length > 0 ? [notesBox(c, model.notes)] : []),
      ];
    }
    const legacy = legacyCount(model.tasks);
    const errors = taskErrors(model.notes);
    return [
      h_flex().flex_wrap().items_center().gap(10).mb(8)
        .child(stamp(c, verdict.label, verdict.tone, calm, true))
        .child(div().flex_1().min_w(140).text_color(c.fg).child(model.verdict.reason)),
      h_flex().flex_wrap().gap(6).mb(4)
        .children(summaryChips(model.stats).map((s) => chip(c, s.label, s.tone))),
      div().text_size(11.5).text_color(c.dim).mt(2).mb(8)
        .child(`건수는 구조화된 열린 지적만 셉니다${legacy > 0 ? ` — 구조화되지 않은 기록 ${legacy}건은 건수·판정에 들어가지 않습니다` : ""}`),
      ...(model.notes.length > 0 ? [notesBox(c, model.notes)] : []),
      ...model.tasks.map((task) => this.card(c, calm, task, errors)),
    ];
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    const given = props();
    const factory = typeof given?.factory === "string" && given.factory !== "" ? given.factory : null;
    const fixed = typeof given?.slug === "string" && given.slug !== "" ? given.slug : null;
    // 앱 검사(check) 중에는 읽기·watch를 시작하지 않고, 검사가 끝난 뒤 첫 render에서 시작한다.
    if (!checking() && (factory !== this.factory || fixed !== this.fixedProp)) this.start(factory, fixed, cx);

    const t = theme();
    const c = palette(t);
    const calm = isCalm(given);
    const root = v_flex().id("factory-review").size_full().min_h(0).overflow_hidden()
      .bg(c.frame).text_color(c.fg).text_size(13).font_family(FONT);
    if (factory === null) return root.child(div().p(12).text_color(c.muted).child("factory prop 누락"));

    const tabs = h_flex().flex_none().h(36).px(10).gap(8).items_center().bg(c.frame)
      .child(h_flex().flex_none().items_center().text_color(REVIEW_ACCENT)
        .children(titleLetters("REVIEW").map(({ char, size, inverted }) => div().flex_none().text_size(size).font_bold()
          .when(inverted, (el) => el.px(3).mx(1).bg(REVIEW_ACCENT).text_color(REVIEW_INK))
          .child(char))))
      .child(div().flex_1().min_w(0))
      .child(div().id("factory-review-back").flex_none().px(9).py(3).cursor_pointer().bg(PAL.paper).text_color(PAL.ink).text_size(12)
        .on_click(() => { run("layout.select", { stack: "panel-body", child: "viewer" }); })
        .child("viewer"));

    const slugRow = h_flex().flex_none().items_center().gap(8).px(12).py(6).bg(c.card).border_t_1().border_b_1().border_color(c.border)
      .child(div().flex_none().w(4).h(22).bg(REVIEW_ACCENT))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(10).text_color(c.dim).child("SLUG"))
        .child(div().min_w(0).truncate().text_color(c.fg).child(this.slug ?? "(없음)")))
      .when(this.fixed === null && this.slugs.length > 0, (el) => el.child(
        div().id("factory-review-pick").flex_none().px(10).py(3).cursor_pointer().border_1().border_color(c.border).text_color(c.fg).text_size(12)
          .hover((s) => s.border_color(PAL.coral))
          .on_click((_e, cx) => { this.picking = !this.picking; cx.notify(); })
          .child(this.picking ? "변경 ▴" : "변경 ▾"),
      ));

    const list = !this.picking ? null : v_flex().flex_none().bg(c.pop).border_b_1().border_color(c.border)
      .children(this.slugs.map((slug) => div().id(`slug-${slug}`).px(12).pl(28).py(5).cursor_pointer().min_w(0).truncate()
        .text_color(slug === this.slug ? REVIEW_ACCENT : c.muted)
        .hover((s) => s.bg(c.raised).text_color(c.fg))
        .on_click((_e, cx) => this.choose(slug, cx))
        .child(slug)));

    return root
      .child(tabs)
      .child(slugRow)
      .children(list ? [list] : [])
      .when(this.watchFailed, (el) => el.child(
        div().flex_none().mx(12).mt(8).px(10).py(6).border_1().border_dashed().border_color(PAL.amber).text_color(PAL.amber).text_size(12.5)
          .child("자동 갱신을 할 수 없습니다 — 파일 감시가 실패했습니다. 마지막으로 읽은 내용을 보여 줍니다."),
      ))
      .child(v_flex().id("factory-review-body").flex_1().min_h(0).overflow_y_scrollbar().px(12).pt(10).pb(12)
        .children(this.body(c, calm)));
  }
}

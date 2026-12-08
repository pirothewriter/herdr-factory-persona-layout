// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout } from "herdr";
import { PORTRAIT_IDS, appLabel, faceEmoji, hexColor, isCalm, keepOrPickPortraits, portraitState, pulseFor, stampFor, subSummary, titleLetters } from "./view.js";

const FONT = "PP Fraktion Mono";
// 콜링카드 팔레트(대비 4.5 이상). 색 메서드에는 #색만 넘긴다.
const PAL = /** @type {const} */ ({ coral: "#c8645c", coralText: "#e08a82", face: "#a14139", soft: "#432725", paper: "#f2eee4", ink: "#15171b", sage: "#6dbb92", gray: "#9aa1aa", amber: "#f2c14e" });
// 장식 에셋은 svg() 틴트로 그려 색은 PAL에서 온다. 에셋이 없어도 면·글자로 동작한다.
const ASSETS = {
  stripe: "mods/factory-agents/stripe.svg",
  tip: "mods/factory-agents/stamp-tip.svg",
  slash: "mods/factory-agents/stamp-slash.svg",
  // 파티 카드 바탕(사선 사다리꼴). 일반은 잉크, 포커스는 종이색으로 틴트한다.
  plate: "mods/factory-agents/card-plate.svg",
};

// theme()의 값을 모두 #색으로 좁힌다(아니면 회색).
/** @param {Record<string, string>} raw */
const palette = (raw) => Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, hexColor(v, "#808080")]));

/**
 * @param {`#${string}`} c
 * @param {string} alpha
 * @returns {`#${string}`}
 */
const withAlpha = (c, alpha) => `${c}${alpha}`;

// 기본 mod의 `mods/workspace-chrome/${name}.svg` 템플릿을 맵으로 풀었다(리터럴 경로, tests/assets.test.mjs).
const ICONS = {
  clock: "mods/factory-agents/clock.svg",
  layers: "mods/factory-agents/layers.svg",
  check: "mods/factory-agents/check.svg",
  spinner: "mods/factory-agents/spinner.svg",
  chevronDown: "mods/factory-agents/chevron-down.svg",
  chevronRight: "mods/factory-agents/chevron-right.svg",
  pin: "mods/factory-agents/pin.svg",
  pinOff: "mods/factory-agents/pin-off.svg",
};

// 파티 카드 초상: 캐릭터(view.js PORTRAIT_IDS) × 표정(portraitState). 경로는 하나씩 리터럴로 쓴다(tests/assets.test.mjs).
const PORTRAITS = {
  m01: { working: "mods/factory-agents/portraits/m01/working.png", blocked: "mods/factory-agents/portraits/m01/blocked.png", idle: "mods/factory-agents/portraits/m01/idle.png", done: "mods/factory-agents/portraits/m01/done.png" },
  m02: { working: "mods/factory-agents/portraits/m02/working.png", blocked: "mods/factory-agents/portraits/m02/blocked.png", idle: "mods/factory-agents/portraits/m02/idle.png", done: "mods/factory-agents/portraits/m02/done.png" },
  m03: { working: "mods/factory-agents/portraits/m03/working.png", blocked: "mods/factory-agents/portraits/m03/blocked.png", idle: "mods/factory-agents/portraits/m03/idle.png", done: "mods/factory-agents/portraits/m03/done.png" },
  m04: { working: "mods/factory-agents/portraits/m04/working.png", blocked: "mods/factory-agents/portraits/m04/blocked.png", idle: "mods/factory-agents/portraits/m04/idle.png", done: "mods/factory-agents/portraits/m04/done.png" },
  m05: { working: "mods/factory-agents/portraits/m05/working.png", blocked: "mods/factory-agents/portraits/m05/blocked.png", idle: "mods/factory-agents/portraits/m05/idle.png", done: "mods/factory-agents/portraits/m05/done.png" },
  f01: { working: "mods/factory-agents/portraits/f01/working.png", blocked: "mods/factory-agents/portraits/f01/blocked.png", idle: "mods/factory-agents/portraits/f01/idle.png", done: "mods/factory-agents/portraits/f01/done.png" },
  f02: { working: "mods/factory-agents/portraits/f02/working.png", blocked: "mods/factory-agents/portraits/f02/blocked.png", idle: "mods/factory-agents/portraits/f02/idle.png", done: "mods/factory-agents/portraits/f02/done.png" },
  f03: { working: "mods/factory-agents/portraits/f03/working.png", blocked: "mods/factory-agents/portraits/f03/blocked.png", idle: "mods/factory-agents/portraits/f03/idle.png", done: "mods/factory-agents/portraits/f03/done.png" },
  f04: { working: "mods/factory-agents/portraits/f04/working.png", blocked: "mods/factory-agents/portraits/f04/blocked.png", idle: "mods/factory-agents/portraits/f04/idle.png", done: "mods/factory-agents/portraits/f04/done.png" },
  f05: { working: "mods/factory-agents/portraits/f05/working.png", blocked: "mods/factory-agents/portraits/f05/blocked.png", idle: "mods/factory-agents/portraits/f05/idle.png", done: "mods/factory-agents/portraits/f05/done.png" },
};

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // 열린 에이전트별 초상 캐릭터. 접었다 펴도 유지하고 저장하지 않는다.
    /** @type {Record<string, string>} */
    this.cast = Object.create(null);
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    // 카드 얼굴: 초상(기본) 또는 상태별 이모지. 머리의 토글로 바꾸고 재시작 뒤에도 유지한다.
    try { this.faces = localStorage.getItem("faces") === "portrait" ? "portrait" : "emoji"; } catch { this.faces = "emoji"; }
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(ICONS[s.icon]).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg(ICONS.check).size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg(ICONS.spinner).size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : withAlpha(t.dim, "00"));
  }

  // 콜링카드의 상태 도장. blocked만 산호 면+점멸, calm이면 점멸·기울기 에셋을 뺀다. tail=false면 기울기 에셋만 뺀다.
  stamp(a, calm, tail = true) {
    const { label, tone } = stampFor(a.status);
    const looks = {
      working: { fg: PAL.coralText, edge: PAL.coralText, face: null },
      alert: { fg: PAL.paper, edge: PAL.face, face: PAL.face },
      quiet: { fg: PAL.gray, edge: PAL.gray, face: null },
      done: { fg: PAL.sage, edge: PAL.sage, face: null },
      unknown: { fg: PAL.gray, edge: PAL.gray, face: null },
    }[tone];
    let box = h_flex().flex_none().items_center().h(20).px(6).border_1().border_color(looks.edge).text_color(looks.fg)
      .text_size(10.5).font_bold().font_family(FONT).whitespace_nowrap();
    if (looks.face) box = box.bg(looks.face);
    if (tone === "unknown") box = box.border_dashed();
    const pulse = pulseFor(tone, calm);
    if (pulse) box = box.loop("opacity", pulse);
    return h_flex().flex_none().items_center()
      .child(box.child(label))
      .when(!calm && tail, (el) => el.child(svg(tone === "alert" ? ASSETS.tip : ASSETS.slash).flex_none().w(6).h(20).text_color(looks.edge)));
  }

  render(cx) {
    const t = palette(theme());
    const calm = isCalm(props());
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(open ? ICONS.chevronDown : ICONS.chevronRight).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, i, subs = []) => {
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .mx(6)
          .px(2)
          .rounded(6)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(isPinned ? ICONS.pinOff : ICONS.pin).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      const app = appLabel(a.app);
      // 초상: 지금 보이는 카드끼리 겹치지 않게 고른 캐릭터의 상태별 표정. 캐릭터 이름은 화면에 쓰지 않는다.
      const face = PORTRAITS[cast?.[a.address]] ?? PORTRAITS[PORTRAIT_IDS[0]];
      const sub = subSummary(subs.map((s) => kidStatus(s.t, this.listed)));
      // 흰 바탕(포커스)에서는 글자를 잉크로 쓴다.
      const ink = a.focused ? PAL.ink : null;
      return h_flex()
        .id(`ag-${a.address}`)
        .relative()
        .pr(8)
        .h(60)
        .my(3)
        .flex_none()
        .items_center()
        .gap(6)
        .cursor_pointer()
        .child(div().absolute().top(0).left(0).right(0).bottom(0).overflow_hidden().child(svg(ASSETS.plate).w_full().h(60).text_color(a.focused ? PAL.paper : PAL.ink)))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        // 하위 에이전트가 있으면 초상 클릭이 하위 접기/펴기.
        .child(div().id(`agent-fold-${a.address}`).flex_none().ml(3)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          }))
          .when(this.faces === "emoji", el => el.child(div().size(50).flex_none().flex().items_center().justify_center().text_size(34)
            .child(faceEmoji(a.status))))
          .when(this.faces !== "emoji", el => el.child(image(face[portraitState(a.status)]).w(50).h(50).flex_none())))
        .child(v_flex().flex_1().min_w(0).justify_center()
          .when(Boolean(app), el => el.child(div().min_w(0).truncate().text_size(10).text_color(a.focused ? PAL.face : t.dim).child(app)))
          .child(h_flex().min_w(0).gap(5).items_center()
            .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().font_family(FONT).font_semibold().text_color(ink ?? (idle ? t.muted : t.foreground)).child(name))
            .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(a.focused ? withAlpha(PAL.ink, "aa") : t.dim).child(`\u00b7 ${more}`))))
          .when(Boolean(sub), el => el.child(div().text_size(9).font_bold().font_family(FONT).text_color(a.focused ? PAL.face : PAL.amber).child(sub))))
        .child(h_flex().flex_none().items_center().gap(6)
          .when(Boolean(machine), el => el.child(div().text_size(10).text_color(ink ?? t.dim).child(machine)))
          .when(subs.length > 0, el => el.child(fold(a, subs)))
          // 사람을 기다리는 카드만 경과 시간 앞에 사선 띠를 흐름 요소로 둔다(고정 위치면 시간 글자와 겹친다). calm이면 장식을 뺀다.
          .when(a.status === "blocked" && !calm, (el) => el.child(svg(ASSETS.slash).flex_none().w(14).h(48).text_color(PAL.face)))
          .when(this.hovered === a.address, el => el.child(pin))
          .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(ink ?? t.dim).child(duration(now - when))))
          // 카드에서는 도장 뒤 기울기 장식을 그리지 않는다(FB-3).
          .child(this.stamp(a, calm, false)));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // 카드 에이전트(접힌 그룹·rail 포함)의 초상 배정을 이어 간다: 있던 캐릭터는 유지, 새 에이전트만 안 쓰인 캐릭터에서 무작위.
    // 그리기는 펼친 상태에서만 하고, 하위 에이전트는 배정하지 않는다.
    this.cast = keepOrPickPortraits(this.cast, groups.flatMap((g) => g.members.map((a) => a.address)));
    const cast = collapsed ? null : this.cast;

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg(ICONS.chevronRight).size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(h_flex().flex_none().items_center().gap(1).children(titleLetters("AGENTS").map(({ char, size, inverted }) =>
              div().text_size(size).font_bold().font_family(FONT).text_color(t.dim)
                // 영역마다 하이라이트 색을 달리한다(FILES 세이지, SPACES 청록, AGENTS 산호, VIEWER 앰버, REVIEW 라벤더).
                .when(inverted, (el) => el.px(2).bg(PAL.coralText).text_color(PAL.ink))
                .child(char))))
            .child(h_flex().flex_none().items_center().gap(8)
              // 초상/이모지 토글. 글자는 지금 모드(IMG 초상, EMO 이모지).
              .child(
                div()
                  .id("ag-faces")
                  .text_size(10)
                  .font_bold()
                  .font_family(FONT)
                  .text_color(t.dim)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click((_e, cx) => {
                    this.faces = this.faces === "emoji" ? "portrait" : "emoji";
                    try { localStorage.setItem("faces", this.faces); } catch {}
                    cx.notify();
                  })
                  .tooltip(this.faces === "emoji" ? "Faces: emoji (show portraits)" : "Faces: portraits (show emoji)")
                  .child(this.faces === "emoji" ? "EMO" : "IMG"),
              )
              .child(
                div()
                  .id("ag-sort")
                  .text_size(11)
                  .text_color(t.dim)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click(() => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                  .tooltip(`Sort agents: ${sort.label}`)
                  .child(svg(ICONS[sort.icon]).size(14)),
              )),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}

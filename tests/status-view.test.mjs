// factory-status의 읽기 순서와 표시 문구는 앱 안에서만 그려지므로, 앱 API를 주입 함수로 바꿔 여기서 검사합니다.
import { describe, expect, it } from "vitest";
import {
  barItems, isCalm, isSafeSlug, pulseFor, latestActive, loadStatus, loadWorktrees, localDate, logFileName, shouldRefreshWorktrees, statusParts,
} from "../mods/factory-status/view.js";

const NOW = new Date(2026, 0, 5, 12, 0, 0);
const LOG = "C:/f/logs/runs/20260105.jsonl";

/** @param {Record<string, unknown>[]} events */
const jsonl = (events) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";

/** @param {string} hhmm @param {string} loop @param {string} slug @param {string} [event] */
const ev = (hhmm, loop, slug, event = "loop_start") => ({ ts: `2026-01-05T${hhmm}:00+09:00`, event, loop, slug });

/** @param {string} slug */
const tasksPath = (slug) => `C:/f/doc/specs/${slug}/03-tasks.md`;

const TASKS = "**Status:** ✅ completed\n**Status:** ⏳ pending\n**Status:** ✅ completed\n";

/**
 * 읽은 경로를 순서대로 기록하는 가짜 readTextFile. 없는 경로는 null, Error 값은 reject.
 * @param {Record<string, string | Error>} files
 */
const fake = (files) => {
  /** @type {string[]} */
  const reads = [];
  return {
    reads,
    /** @param {string} path @returns {Promise<string | null>} */
    read: async (path) => {
      reads.push(path);
      const value = files[path];
      if (value instanceof Error) throw value;
      return value ?? null;
    },
  };
};

const tooBig = new Error("Error: 'herdr.readTextFile': Text file exceeds 1 MiB");

describe("logFileName", () => {
  // bin/run-log는 로컬 시간으로 파일 이름을 정합니다. UTC로 만들면 한국에서는 오전 9시 전까지 어제 파일을 읽습니다.
  it("로컬 날짜를 0으로 채운 YYYYMMDD.jsonl", () => {
    expect(logFileName(new Date(2026, 0, 5, 0, 30))).toBe("20260105.jsonl");
    expect(logFileName(new Date(2026, 11, 31, 23, 30))).toBe("20261231.jsonl");
  });
});

describe("latestActive", () => {
  // activeLoops의 순서는 처음 시작 순이라 마지막 요소가 가장 최근이라는 보장이 없습니다.
  it("마지막 이벤트가 가장 최근인 loop를 고름", () => {
    const a = { loop: "plan", slug: "a", since: "", lastTs: "2026-01-05T11:00:00+09:00" };
    const b = { loop: "execute", slug: "b", since: "", lastTs: "2026-01-05T10:00:00+09:00" };
    expect(latestActive([a, b])).toBe(a);
    expect(latestActive([b, a])).toBe(a);
    expect(latestActive([])).toBeNull();
  });
  // 같은 초에 기록된 이벤트는 로그에서 뒤에 시작한 쪽을 택합니다.
  it("시각이 같으면 뒤의 항목", () => {
    const a = { loop: "plan", slug: "a", since: "", lastTs: "2026-01-05T11:00:00+09:00" };
    const b = { ...a, slug: "b" };
    expect(latestActive([a, b])).toBe(b);
  });
});

describe("isSafeSlug", () => {
  // slug는 로그에서 온 값이라 그대로 경로에 붙이면 팩토리 밖의 파일을 읽을 수 있습니다.
  it("경로 구분자·상위 폴더·드라이브 표기를 거부", () => {
    for (const bad of ["", ".", "..", "a/b", "a\\b", "../x", "..\\x", "c:", "a\0b"]) expect(isSafeSlug(bad), JSON.stringify(bad)).toBe(false);
    for (const ok of ["20260105-채팅-스크롤-버그-수정", "a..b", "x-2"]) expect(isSafeSlug(ok), ok).toBe(true);
  });
});

describe("loadStatus", () => {
  // slug는 로그에서 나오므로 로그 → 그 slug의 tasks 순서로만 읽어야 합니다.
  it("로그를 읽고 가장 최근 활성 slug의 tasks를 읽음", async () => {
    const io = fake({
      [LOG]: jsonl([ev("09:00", "plan", "old"), ev("10:00", "execute", "new"), ev("11:30", "plan", "old", "note")]),
      [tasksPath("old")]: TASKS,
    });
    const result = await loadStatus(io.read, "C:\\f\\", NOW);
    expect(io.reads).toEqual([LOG, tasksPath("old")]);
    expect(result.summary.loop).toMatchObject({ loop: "plan", slug: "old" });
    expect(result.summary.tasks).toMatchObject({ completed: 2, total: 3 });
    expect(result.sourceErrors).toEqual({ log: null, tasks: null });
    expect(statusParts(result)).toEqual(["loop plan (마지막 이벤트 11:30)", "task 2/3"]);
  });
  // 활성 loop가 없으면 읽을 tasks가 정해지지 않습니다.
  it("활성 loop가 없으면 tasks를 읽지 않음", async () => {
    const io = fake({ [LOG]: jsonl([ev("09:00", "plan", "a"), ev("09:10", "plan", "a", "loop_end")]) });
    const result = await loadStatus(io.read, "C:/f", NOW);
    expect(io.reads).toEqual([LOG]);
    expect(statusParts(result)).toEqual(["활성 loop 없음"]);
  });
  // 파일이 없는 것(null)과 읽지 못한 것(reject)은 사용자가 할 일이 다릅니다.
  it("오늘 로그가 없으면 '오늘 로그 없음'", async () => {
    expect(statusParts(await loadStatus(fake({}).read, "C:/f", NOW))).toEqual(["오늘 로그 없음"]);
  });
  // 1 MiB를 넘는 로그를 '로그 없음'으로 보이면 팩토리가 멈춘 것으로 오해합니다.
  it("로그가 1 MiB를 넘으면 크기 때문에 읽지 못함", async () => {
    const io = fake({ [LOG]: tooBig });
    expect(statusParts(await loadStatus(io.read, "C:/f", NOW))).toEqual(["로그를 읽지 못함(크기)"]);
    expect(io.reads).toEqual([LOG]);
  });
  // 크기가 아닌 오류까지 '크기'라고 하면 원인을 잘못 짚게 됩니다.
  it("그 밖의 로그 reject는 크기를 말하지 않음", async () => {
    const io = fake({ [LOG]: new Error("access denied") });
    expect(statusParts(await loadStatus(io.read, "C:/f", NOW))).toEqual(["로그를 읽지 못함"]);
  });
  // 원천 하나의 오류는 그 표시만 바꾸고 loop 표시는 남아야 합니다.
  it("tasks 파일 없음·크기 초과·기타 오류는 task 표시만 바꿈", async () => {
    const log = jsonl([ev("09:05", "plan", "a")]);
    const loop = "loop plan (마지막 이벤트 09:05)";
    for (const [value, text] of /** @type {const} */ ([
      [undefined, "task 없음"],
      [tooBig, "task를 읽지 못함(크기)"],
      [new Error("boom"), "task를 읽지 못함"],
      ["# 제목만 있음\n", "task 없음"],
    ])) {
      /** @type {Record<string, string | Error>} */
      const files = { [LOG]: log };
      if (value !== undefined) files[tasksPath("a")] = value;
      expect(statusParts(await loadStatus(fake(files).read, "C:/f", NOW))).toEqual([loop, text]);
    }
  });
  // 경로 구분자가 든 slug는 읽기 시도 자체를 하지 않아야 합니다.
  it("안전하지 않은 slug의 파일은 읽지 않음", async () => {
    const io = fake({ [LOG]: jsonl([ev("09:00", "plan", "../../secret")]) });
    const result = await loadStatus(io.read, "C:/f", NOW);
    expect(io.reads).toEqual([LOG]);
    expect(statusParts(result)).toEqual(["loop plan (마지막 이벤트 09:00)", "task를 읽지 않음(slug 형식)"]);
  });
});

/** @param {string} path @param {string} branch */
const worktree = (path, branch) => ({ path, branch: `refs/heads/${branch}` });

/** @type {import("../mods/factory-status/view.js").Live} */
const IDLE = { agents: [], worktrees: null, showBlocked: false, watchFailed: false };

/** @param {Record<string, unknown>[]} events */
const loaded = (events) => loadStatus(fake({ [LOG]: jsonl(events), [tasksPath("a")]: TASKS }).read, "C:/f", NOW);

/** @param {string} hhmm @param {string} event @param {Record<string, unknown>} fields */
const rec = (hhmm, event, fields) => ({ ts: `2026-01-05T${hhmm}:00+09:00`, event, ...fields });

/** @param {Awaited<ReturnType<typeof loadStatus>>} result */
const texts = (result, live = IDLE) => barItems(result, live).map((i) => i.text);

describe("localDate", () => {
  // summarize의 today는 로그 ts 앞 10자와 비교합니다. UTC로 만들면 하루 경계에서 gate·escalation 건수가 어긋납니다.
  it("로컬 날짜를 0으로 채운 YYYY-MM-DD", () => {
    expect(localDate(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
    expect(localDate(new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31");
  });
});

describe("barItems", () => {
  // 좁아지면 오른쪽부터 잘리므로 순서가 곧 우선순위입니다.
  it("중요한 순서로 놓고 대기 중만 알림으로 표시", async () => {
    const result = await loaded([
      ev("09:00", "execute", "a"),
      rec("09:10", "gate_block", { gate: "push", reason: "직접 push" }),
      rec("09:20", "gate_block", { gate: "merge", reason: "사람만" }),
      rec("09:30", "escalation", { to: "human", reason: "flaky" }),
      rec("09:31", "escalation", { to: "L2", reason: "무시" }),
      rec("09:40", "verify", { slug: "a", task: "1.1", expect: "green", result: "pass" }),
      rec("09:41", "verify", { slug: "a", task: "1.2", expect: "green", result: "fail" }),
      rec("09:42", "verify", { slug: "a", task: "1.3", expect: "red", result: "pass" }),
      rec("09:50", "human_wait", { loop: "plan", slug: "a" }),
    ]);
    const items = barItems(result, {
      agents: [{ status: "working" }, { status: "blocked" }, { status: "idle" }],
      worktrees: [worktree("C:/r", "main"), worktree("C:/w", "factory/a")],
      showBlocked: false,
      watchFailed: false,
    });
    expect(items.map((i) => i.text)).toEqual([
      "loop execute (마지막 이벤트 09:00)",
      "task 2/3",
      "대기 중: plan 09:50",
      "gate 오늘 2건 · 마지막 merge/사람만 09:20",
      "escalation 오늘 1건 · 마지막 flaky 09:30",
      "증거 pass 1 · fail 1",
      "herdr agents 1 working / 3",
      "factory worktree 1",
    ]);
    expect(items.filter((i) => i.alert).map((i) => i.text)).toEqual(["대기 중: plan 09:50"]);
  });
  // 대기 이벤트가 없는 것은 알림이 아니며, 가장 먼저 잘려도 되는 정보입니다.
  it("대기 이벤트가 없으면 알림 없는 '정보 없음'을 맨 끝에 표시", async () => {
    const items = barItems(await loaded([ev("09:00", "execute", "a")]), { ...IDLE, worktrees: [] });
    expect(items.at(-1)).toEqual({ text: "대기 정보 없음", alert: false });
    expect(items.map((i) => i.text)).toEqual([
      "loop execute (마지막 이벤트 09:00)", "task 2/3", "gate 오늘 0건", "escalation 오늘 0건",
      "증거 pass 0 · fail 0", "herdr agents 0 working / 0", "factory worktree 0", "대기 정보 없음",
    ]);
  });
  // 대기가 풀린 상태(none)는 '정보 없음'과 달리 아무것도 보이지 않습니다.
  it("대기가 해소되면 대기 표시 없음", async () => {
    const result = await loaded([
      rec("09:00", "human_wait", { loop: "plan", slug: "a" }),
      rec("09:10", "human_resume", { loop: "plan", slug: "a" }),
    ]);
    expect(texts(result).filter((t) => t.startsWith("대기"))).toEqual([]);
  });
  // 어제 기록은 '오늘 N건'에 넣지 않습니다. today 형식이 틀리면 0건이 됩니다.
  it("gate·escalation은 오늘 것만 셈", async () => {
    const old = { ts: "2026-01-04T23:59:00+09:00", event: "gate_block", gate: "x" };
    const result = await loaded([old, rec("00:10", "gate_block", { gate: "push" })]);
    expect(texts(result)).toContain("gate 오늘 1건 · 마지막 push 00:10");
  });
  // 긴 사유 하나가 뒤 표시를 전부 밀어내지 않아야 합니다.
  it("긴 사유는 24자로 줄이고 줄바꿈을 없앰, 없는 필드는 생략", async () => {
    const result = await loaded([
      rec("09:00", "gate_block", { gate: "push", reason: `가나\n${"다".repeat(40)}` }),
      rec("09:01", "escalation", { to: "human" }),
    ]);
    expect(texts(result)).toContain(`gate 오늘 1건 · 마지막 push/가나 ${"다".repeat(21)}… 09:00`);
    expect(texts(result)).toContain("escalation 오늘 1건 · 마지막 09:01");
  });
  // 경계: 24자는 그대로 두어야 합니다.
  it("24자 사유는 줄이지 않음", async () => {
    const reason = "라".repeat(24);
    const result = await loaded([rec("09:00", "escalation", { to: "human", reason })]);
    expect(texts(result)).toContain(`escalation 오늘 1건 · 마지막 ${reason} 09:00`);
  });
  // flaky 등은 pass·fail 어느 쪽으로도 보이면 안 됩니다.
  it("그 밖의 증거 결과는 기타로 표시", async () => {
    const result = await loaded([rec("09:00", "verify", { slug: "a", task: "1", expect: "green", result: "flaky" })]);
    expect(texts(result)).toContain("증거 pass 0 · fail 0 · 기타 1");
  });
  // blocked 수는 기본 상태바와 겹치므로 켠 경우에만 보입니다.
  it("showBlocked일 때만 blocked 수", async () => {
    const live = { ...IDLE, agents: [{ status: "blocked" }], showBlocked: true };
    expect(texts(await loaded([]), live)).toContain("herdr agents 0 working / 1 · 1 blocked");
  });
  // 로그 오류는 로그에서 온 표시만 지우고 나머지 원천은 남깁니다. 0건으로 보이면 안 됩니다.
  it("로그가 없거나 읽지 못해도 agents·worktree는 유지", async () => {
    /** @type {import("../mods/factory-status/view.js").Live} */
    const live = { ...IDLE, worktrees: "error" };
    /** @type {[Record<string, Error>, string][]} */
    const cases = [[{}, "오늘 로그 없음"], [{ [LOG]: tooBig }, "로그를 읽지 못함(크기)"]];
    for (const [files, first] of cases) {
      const result = await loadStatus(fake(files).read, "C:/f", NOW);
      expect(texts(result, live)).toEqual([first, "herdr agents 0 working / 0", "factory worktree 읽지 못함"]);
    }
  });
  // 활성 loop가 없어도 오늘의 gate·증거는 알 수 있어야 합니다.
  it("활성 loop가 없어도 로그 기반 표시는 유지", async () => {
    const result = await loaded([rec("09:00", "gate_block", { gate: "push" })]);
    expect(texts(result).slice(0, 2)).toEqual(["활성 loop 없음", "gate 오늘 1건 · 마지막 push 09:00"]);
  });
  // 갱신이 멈춘 경고가 잘리면 낡은 값을 현재 값으로 읽게 됩니다.
  it("자동 갱신 중단은 맨 앞", async () => {
    expect(texts(await loaded([]), { ...IDLE, watchFailed: true })[0]).toBe("자동 갱신 중단");
  });
});

describe("barItems 장식 정보", () => {
  /** @param {Awaited<ReturnType<typeof loadStatus>>} result */
  const pills = (result) => barItems(result, IDLE).filter((i) => i.pill).map((i) => [i.text.split(" ")[0], i.pill]);

  // 사람이 봐야 하는 것(대기·gate·escalation)만 산호 알약이고, 0건은 윤곽선이어야 눈에 띄는 것이 뜻을 가집니다.
  it("대기와 1건 이상의 gate·escalation은 hot 알약", async () => {
    const result = await loaded([
      rec("09:00", "gate_block", { gate: "push" }),
      rec("09:01", "escalation", { to: "human" }),
      rec("09:02", "human_wait", { loop: "plan", slug: "a" }),
    ]);
    expect(pills(result)).toEqual([["대기", "hot"], ["gate", "hot"], ["escalation", "hot"]]);
  });
  // 경계: 0건은 ok이고, 다른 항목(대기 정보 없음 포함)에는 알약을 붙이지 않습니다.
  it("0건은 ok 알약, 그 밖의 항목은 알약 없음", async () => {
    const result = await loaded([ev("09:00", "execute", "a")]);
    expect(pills(result)).toEqual([["gate", "ok"], ["escalation", "ok"]]);
  });
  // 마름모 하나로 요약하므로 우선순위(blocked > working > 없음)가 틀리면 막힌 agent를 놓칩니다.
  it("agents 항목에만 상태 마름모를 붙이고 blocked가 working보다 우선", async () => {
    const result = await loaded([]);
    for (const [statuses, mark] of /** @type {const} */ ([
      [[], "clear"],
      [["idle", "done"], "clear"],
      [["idle", "working"], "working"],
      [["working", "blocked"], "blocked"],
    ])) {
      const items = barItems(result, { ...IDLE, agents: statuses.map((status) => ({ status })) });
      expect(items.filter((i) => i.mark).map((i) => [i.text.startsWith("herdr agents"), i.mark])).toEqual([[true, mark]]);
    }
  });
});

describe("loadWorktrees", () => {
  // target 폴더에서 읽기 전용 명령만, 시간 제한을 두고 실행해야 합니다.
  it("target에서 git worktree list를 실행해 파싱", async () => {
    /** @type {unknown[]} */
    const calls = [];
    const list = await loadWorktrees(async (command, args, options) => {
      calls.push([command, args, options]);
      return { code: 0, stdout: "worktree C:/r\nbranch refs/heads/factory/a\n", stderr: "" };
    }, "C:\\r");
    expect(calls).toEqual([["git", ["worktree", "list", "--porcelain"], { cwd: "C:\\r", timeout: 10000 }]]);
    expect(list).toEqual([worktree("C:/r", "factory/a")]);
  });
  // 실패를 worktree 0개로 보이면 안 됩니다.
  it("reject와 0이 아닌 종료 코드는 error", async () => {
    expect(await loadWorktrees(async () => ({ code: 128, stdout: "", stderr: "not a repo" }), "C:/x")).toBe("error");
    expect(await loadWorktrees(async () => { throw new Error("no git"); }, "C:/x")).toBe("error");
  });
});

describe("shouldRefreshWorktrees", () => {
  // 런 중에는 로그가 자주 바뀌므로 그때마다 git을 띄우지 않습니다.
  it("처음이거나 30초가 지났을 때만", () => {
    expect(shouldRefreshWorktrees(null, 0)).toBe(true);
    expect(shouldRefreshWorktrees(1000, 30999)).toBe(false);
    expect(shouldRefreshWorktrees(1000, 31000)).toBe(true);
  });
});

describe("calm 모드", () => {
  // 장식·모션을 끄는 스위치입니다. 값이 문자열 "true"나 1이어도 켜지면 layout 오타가 화면을 조용히 바꿉니다.
  it("props.calm이 true일 때만 켜진다", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [undefined, null, {}, { calm: false }, { calm: "true" }, { calm: 1 }]) expect(isCalm(given)).toBe(false);
  });

  // 상시 모션은 눈을 피로하게 하므로 점멸은 사람을 기다리는 항목 하나에만, calm이면 없어야 합니다.
  it("점멸은 대기 중 항목에만, calm이면 없음", async () => {
    const waiting = await loaded([ev("09:00", "execute", "a"), rec("09:50", "human_wait", { loop: "plan", slug: "a" })]);
    const items = barItems(waiting, { ...IDLE, worktrees: [] });
    const pulsing = items.filter((i) => pulseFor(i, false) !== null).map((i) => i.text);
    expect(pulsing).toEqual(["대기 중: plan 09:50"]);
    expect(items.filter((i) => pulseFor(i, true) !== null)).toEqual([]);
  });

  // 글자가 읽히는 하한(0.5 이상)과 2.6~3초 주기가 요구입니다. 이 범위를 벗어나면 가독성·눈 피로 요구가 깨집니다.
  it("점멸 범위: 불투명도 하한 0.5 이상, 주기 2.6~3초", () => {
    const policy = pulseFor({ text: "x", alert: true, wait: true }, false);
    expect(policy).not.toBeNull();
    expect(policy?.from).toBeGreaterThanOrEqual(0.5);
    expect(policy?.to).toBe(1);
    expect(policy?.period).toBeGreaterThanOrEqual(2600);
    expect(policy?.period).toBeLessThanOrEqual(3000);
  });
});

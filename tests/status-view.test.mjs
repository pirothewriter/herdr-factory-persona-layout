// factory-status의 읽기 순서와 표시 문구는 앱 안에서만 그려지므로, 앱 API를 주입 함수로 바꿔 여기서 검사합니다.
import { describe, expect, it } from "vitest";
import { isSafeSlug, latestActive, loadStatus, logFileName, statusParts } from "../mods/factory-status/view.js";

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

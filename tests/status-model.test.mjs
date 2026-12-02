// factory-status mod의 순수 로직(팩토리 런 로그·03-tasks.md → 상태 요약)을 앱 없이 검증한다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeLoops, parseRunLog, taskCounts } from "../mods/factory-status/model.js";

/** @param {Record<string, unknown>[]} events */
const jsonl = (events) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";
/** @param {number} n n번째 분의 시각(bin/run-log 형식) */
const at = (n) => `2026-12-02T10:${String(n).padStart(2, "0")}:00+09:00`;
/** @param {number} n @param {string} event @param {string} loop @param {string} slug @param {object} [extra] */
const ev = (n, event, loop, slug, extra = {}) => ({ ts: at(n), event, loop, slug, ...extra });

describe("parseRunLog", () => {
  // 필드를 그대로 보존해야 뒤의 집계가 loop·slug·step을 읽을 수 있다.
  it("정상 줄: 순서와 필드 보존", () => {
    const events = [ev(1, "loop_start", "plan", "한글-slug"), ev(2, "note", "plan", "한글-slug", { resolved: 7 })];
    expect(parseRunLog(jsonl(events))).toEqual(events);
  });

  // Windows 줄바꿈·BOM·마지막 개행 유무에 따라 줄을 잃으면 안 된다.
  it("빈 줄·CRLF·BOM·끝 개행 없음", () => {
    const a = ev(1, "loop_start", "plan", "s");
    const b = ev(2, "loop_end", "plan", "s");
    expect(parseRunLog("")).toEqual([]);
    expect(parseRunLog("\n  \n\r\n")).toEqual([]);
    expect(parseRunLog(`\uFEFF${JSON.stringify(a)}\r\n\r\n   \r\n${JSON.stringify(b)}`)).toEqual([a, b]);
  });

  // 쓰는 중인 마지막 줄이나 손상된 줄 하나 때문에 상태 표시 전체가 사라지면 안 된다.
  it("깨진 줄: 건너뛰고 앞뒤 줄은 처리(예외 없음)", () => {
    const a = ev(1, "loop_start", "plan", "s");
    const b = ev(2, "loop_end", "plan", "s");
    const text = ["not json", JSON.stringify(a), '{"ts": "2026', "}{", JSON.stringify(b), '{"ts": "x", "ev'].join("\n");
    expect(parseRunLog(text)).toEqual([a, b]);
  });

  // JSON으로는 유효해도 Event 모양(객체, 문자열 ts·event)이 아니면 뒤의 집계가 깨지므로 버린다.
  it("이벤트 모양이 아닌 JSON 줄은 건너뜀", () => {
    const lines = ["null", "42", '"a"', "true", "[]", "{}", '{"ts":"x"}', '{"event":"note"}', '{"ts":1,"event":"note"}'];
    const ok = { ts: at(1), event: "note" };
    expect(parseRunLog([...lines, JSON.stringify(ok)].join("\n"))).toEqual([ok]);
  });
});

describe("activeLoops", () => {
  // 끝 기록이 없으면 진행 중이다. since는 시작, lastTs는 그 loop의 마지막 이벤트 시각.
  it("start만 있으면 활성, since·lastTs", () => {
    expect(activeLoops([])).toEqual([]);
    const events = [ev(1, "loop_start", "execute", "s"), ev(5, "dispatch", "execute", "s")];
    expect(activeLoops(events)).toEqual([{ loop: "execute", slug: "s", since: at(1), lastTs: at(5) }]);
  });

  // step이 없는 loop_end만 loop를 끝낸다.
  it("start+end(step 없음)면 비활성", () => {
    expect(activeLoops([ev(1, "loop_start", "intake", "s"), ev(2, "loop_end", "intake", "s")])).toEqual([]);
  });

  // plan의 brainstorm 단계 종료처럼 연 start와 다른 step의 loop_end는 loop 전체의 끝이 아니다.
  it("step 있는 end는 활성 유지", () => {
    const events = [ev(1, "loop_start", "plan", "s"), ev(2, "loop_end", "plan", "s", { step: "brainstorm" })];
    expect(activeLoops(events)).toEqual([{ loop: "plan", slug: "s", since: at(1), lastTs: at(2) }]);
    expect(activeLoops([...events, ev(3, "loop_end", "plan", "s", { result: "approved" })])).toEqual([]);
  });

  // plan-brainstorm처럼 step이 붙은 loop_start도 loop의 시작이다.
  it("step 있는 start만 있어도 활성", () => {
    const events = [ev(1, "loop_start", "plan", "s", { step: "brainstorm" })];
    expect(activeLoops(events)).toEqual([{ loop: "plan", slug: "s", since: at(1), lastTs: at(1) }]);
  });

  // 특정 step 이름에 기대지 않는다. step 없이 연 loop는 어떤 step의 end로도 끝나지 않는다.
  it("brainstorm이 아닌 step의 end도 활성 유지", () => {
    const events = [ev(1, "loop_start", "plan", "s"), ev(2, "loop_end", "plan", "s", { step: "x" })];
    expect(activeLoops(events)).toEqual([{ loop: "plan", slug: "s", since: at(1), lastTs: at(2) }]);
  });

  // 끝난 loop 뒤에 늦게 남은 단계 종료 기록이 loop를 되살리면 안 된다.
  it("종료 뒤의 step 있는 end는 되살리지 않음", () => {
    const events = [
      ev(1, "loop_start", "plan", "s"),
      ev(2, "loop_end", "plan", "s"),
      ev(3, "loop_end", "plan", "s", { step: "brainstorm" }),
    ];
    expect(activeLoops(events)).toEqual([]);
  });

  // feedback-resolve처럼 시작·종료에 모두 step을 붙이는 loop는 같은 step의 end로 끝난다.
  it("연 start와 같은 step의 end는 종료", () => {
    const events = [
      ev(1, "loop_start", "feedback", "s", { step: "resolve" }),
      ev(2, "loop_end", "feedback", "s", { step: "resolve" }),
    ];
    expect(activeLoops(events)).toEqual([]);
  });

  // 활성 중에 온 단계 시작은 loop를 연 start가 아니므로 그 단계의 end가 loop를 끝내지 않는다.
  it("활성 중 추가 start는 연 step을 바꾸지 않음", () => {
    const events = [
      ev(1, "loop_start", "plan", "s"),
      ev(2, "loop_start", "plan", "s", { step: "brainstorm" }),
      ev(3, "loop_end", "plan", "s", { step: "brainstorm" }),
    ];
    expect(activeLoops(events)).toEqual([{ loop: "plan", slug: "s", since: at(2), lastTs: at(3) }]);
    const opened = [
      ev(1, "loop_start", "plan", "s", { step: "a" }),
      ev(2, "loop_start", "plan", "s", { step: "b" }),
    ];
    expect(activeLoops([...opened, ev(3, "loop_end", "plan", "s", { step: "b" })])).toHaveLength(1);
    expect(activeLoops([...opened, ev(3, "loop_end", "plan", "s", { step: "a" })])).toEqual([]);
    // step 없는 추가 start도 연 step을 바꾸지 않는다.
    const plainAgain = [ev(1, "loop_start", "plan", "s", { step: "a" }), ev(2, "loop_start", "plan", "s")];
    expect(activeLoops([...plainAgain, ev(3, "loop_end", "plan", "s", { step: "a" })])).toEqual([]);
  });

  // 연 step과 end의 step이 다르면 단계 종료일 뿐이다.
  it("연 step과 다른 step의 end는 활성 유지", () => {
    const events = [ev(1, "loop_start", "plan", "s", { step: "a" }), ev(2, "loop_end", "plan", "s", { step: "b" })];
    expect(activeLoops(events)).toEqual([{ loop: "plan", slug: "s", since: at(1), lastTs: at(2) }]);
  });

  // 연 step은 열 때마다 새로 정해진다. 끝난 loop의 값이 남으면 안 된다.
  it("다시 열면 이전 연 step이 남지 않음", () => {
    const closed = [ev(1, "loop_start", "plan", "s", { step: "resolve" }), ev(2, "loop_end", "plan", "s")];
    const plain = [...closed, ev(3, "loop_start", "plan", "s"), ev(4, "loop_end", "plan", "s", { step: "resolve" })];
    expect(activeLoops(plain)).toEqual([{ loop: "plan", slug: "s", since: at(3), lastTs: at(4) }]);
    const other = [...closed, ev(3, "loop_start", "plan", "s", { step: "b" }), ev(4, "loop_end", "plan", "s", { step: "b" })];
    expect(activeLoops(other)).toEqual([]);
  });

  // 같은 이름의 loop라도 slug가 다르면 서로의 끝·시각에 영향을 주지 않는다.
  it("독립 slug", () => {
    const events = [
      ev(1, "loop_start", "execute", "a"),
      ev(2, "loop_start", "execute", "b"),
      ev(3, "loop_end", "execute", "a"),
      ev(4, "note", "execute", "a"),
    ];
    expect(activeLoops(events)).toEqual([{ loop: "execute", slug: "b", since: at(2), lastTs: at(2) }]);
  });

  // 같은 slug의 다른 loop도 독립이다.
  it("독립 loop", () => {
    const events = [ev(1, "loop_start", "plan", "s"), ev(2, "loop_start", "execute", "s"), ev(3, "loop_end", "plan", "s")];
    expect(activeLoops(events)).toEqual([{ loop: "execute", slug: "s", since: at(2), lastTs: at(2) }]);
  });

  // 마지막 loop_start 기준이다. 재시작하면 다시 활성이고 since가 갱신된다.
  it("end 뒤 재시작, 중복 start", () => {
    const events = [ev(1, "loop_start", "pr", "s"), ev(2, "loop_end", "pr", "s"), ev(3, "loop_start", "pr", "s")];
    expect(activeLoops(events)).toEqual([{ loop: "pr", slug: "s", since: at(3), lastTs: at(3) }]);
    expect(activeLoops([...events, ev(4, "loop_start", "pr", "s")])).toMatchObject([{ since: at(4) }]);
    expect(activeLoops([...events, ev(4, "loop_start", "pr", "s"), ev(5, "loop_end", "pr", "s")])).toEqual([]);
  });

  // 시작 기록이 없는 이벤트(어제 시작한 loop 등)나 loop·slug가 없는 이벤트로 loop를 만들지 않는다.
  it("start 없는 이벤트는 활성을 만들지 않음", () => {
    const events = [
      ev(1, "note", "plan", "s"),
      ev(2, "loop_end", "plan", "s", { step: "x" }),
      { ts: at(3), event: "loop_start", loop: "plan" },
      { ts: at(4), event: "loop_start", slug: "s" },
    ];
    expect(activeLoops(events)).toEqual([]);
  });

  // judge·verify처럼 loop 필드가 없는 이벤트는 lastTs를 바꾸지 않는다.
  it("loop 없는 이벤트는 lastTs에 영향 없음", () => {
    const events = [ev(1, "loop_start", "execute", "s"), { ts: at(9), event: "verify", slug: "s" }];
    expect(activeLoops(events)).toMatchObject([{ lastTs: at(1) }]);
  });
});

// integration: 이 팩토리가 bin/run-log로 남긴 logs/runs/20261202.jsonl의 고정 사본이다.
// 원본은 계속 늘어나므로 plan loop의 brainstorm 단계 loop_end(step 있음)까지 앞 6줄만 잘랐다.
describe("실제 로그 사본", () => {
  const text = readFileSync(new URL("./fixtures/run-log-real.jsonl", import.meta.url), "utf8");

  it("실제 로그 사본: 모든 줄을 파싱", () => {
    expect(parseRunLog(text).map((e) => e.event)).toEqual([
      "loop_start",
      "judge",
      "judge",
      "loop_end",
      "loop_start",
      "loop_end",
    ]);
  });

  it("실제 로그 사본: intake 비활성, plan 활성", () => {
    expect(activeLoops(parseRunLog(text))).toEqual([
      {
        loop: "plan",
        slug: "20261202-herdr-커스텀-UI-레이아웃-제안",
        since: "2026-12-02T10:40:49+09:00",
        lastTs: "2026-12-02T10:44:23+09:00",
      },
    ]);
  });
});

describe("taskCounts", () => {
  const zero = { pending: 0, inProgress: 0, completed: 0, blocked: 0, total: 0 };

  // 네 표식을 각각 다른 개수로 두어 서로 바뀐 구현을 잡는다.
  it("표식별 개수(설명 문자열 무시, CRLF)", () => {
    const status = [
      "⏳ pending",
      "🔄 in_progress",
      "🔄",
      "✅ completed",
      "✅ completed (L2)",
      "✅ ⏳ 후속",
      "⛔ blocked (flaky)",
      "⛔ blocked",
      "⛔ blocked",
      "⛔ blocked",
    ];
    const md = status.map((s, i) => `### Task 1.${i}\r\n**Status:** ${s}\r\n`).join("\r\n");
    expect(taskCounts(md)).toEqual({ pending: 1, inProgress: 2, completed: 3, blocked: 4, total: 10 });
  });

  // plan-decompose의 incremental 모드가 붙이는 표기. 설명이 달라도 pending이다.
  it("⏳ NEW는 pending", () => {
    expect(taskCounts("**Status:** ⏳ NEW\n**Status:** ⏳ pending\n")).toEqual({ ...zero, pending: 2, total: 2 });
  });

  // Status 줄이 없으면 요약 표의 표식을 세지 않는다.
  it("Status 없는 파일은 모두 0", () => {
    expect(taskCounts("")).toEqual(zero);
    expect(taskCounts("| ⏳ Pending | 22 |\n| ✅ Completed | 6 |\n### Task 2.8: x ⏳ NEW\nStatus: ✅\n")).toEqual(zero);
  });

  // 실제 03-tasks.md의 설명 문장·다른 문서의 `**Status:** Draft`는 task가 아니다.
  it("본문 속 언급과 표식 없는 Status는 세지 않음", () => {
    const md = [
      "- `**Status:**` 뒤 표식 `⏳`·`🔄`를 센다",
      "예: **Status:** ✅ completed",
      "**Status:** Draft",
      "**Status:** pending ⏳",
      "**Status:**",
      "⛔ 다음 줄의 표식",
    ].join("\n");
    expect(taskCounts(md)).toEqual(zero);
  });
});

// 예시로 놓친 조합을 찾는 property. FACTORY_SEED가 같으면 같은 입력을 만든다.
describe("property", () => {
  const SEED = Number(process.env.FACTORY_SEED ?? 1);
  const RUNS = 500;

  /** @param {number} seed @returns {(n: number) => number} 0 이상 n 미만 정수(mulberry32) */
  const rng = (seed) => {
    let a = seed >>> 0;
    return (n) => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
    };
  };

  it("parseRunLog는 깨진 줄을 섞어도 유효한 줄만 순서대로 반환", () => {
    const rand = rng(SEED);
    const values = ["a", "한 글", "\n", '"', "\\", "}", ""];
    for (let i = 0; i < RUNS; i++) {
      /** @type {object[]} */
      const valid = [];
      const lines = Array.from({ length: rand(12) }, () => {
        const event = { ts: at(rand(60)), event: "note", v: values[rand(values.length)] };
        const line = JSON.stringify(event);
        const kind = rand(4);
        if (kind === 0) return line.slice(0, 1 + rand(line.length - 1)); // 객체의 진부분 접두는 항상 깨진 JSON
        if (kind === 1) return ["", "  ", "x", "}", "{,}"][rand(5)];
        valid.push(event);
        return line;
      });
      expect(parseRunLog(lines.join("\n")), `seed=${SEED} lines=${JSON.stringify(lines)}`).toEqual(valid);
    }
  });
});

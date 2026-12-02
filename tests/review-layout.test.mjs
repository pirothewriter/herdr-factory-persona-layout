// factory-review 화면 보조 순수 로직(layout.js)을 앱 없이 검증한다. 모두 합성 입력이다.
import { describe, expect, it } from "vitest";
import { legacyCount, taskErrors } from "../mods/factory-review/layout.js";

/**
 * 합성 task(지적만 의미 있다)
 * @param {unknown[]} findings
 */
const task = (findings) => /** @type {any} */ ({ id: "1.1", title: "t", findings });

describe("taskErrors — 파일별 안내(notes)를 task 카드용으로", () => {
  // 목적: "<id>: 너무 큼"/"읽지 못함"만 task에 대응시키고, 다른 문구(escalation·무시한 지적)는 건드리지 않는다.
  it("task별 안내만 id로 모은다", () => {
    const errors = taskErrors(["3.3: 너무 큼", "4.2: 읽지 못함", "escalation 읽지 못함", "무시한 지적 2건"]);
    expect(errors.get("3.3")).toEqual({ label: "너무 큼", detail: "이 task 증거는 1 MiB를 넘어 읽지 않았습니다 (다른 task는 그대로)" });
    expect(errors.get("4.2")).toEqual({ label: "읽지 못함", detail: "이 task 증거를 읽지 못했습니다 (다른 task는 그대로)" });
    expect(errors.size).toBe(2);
  });
  // 목적: 배열이 아니거나 문자열이 아닌 항목이 섞여도 예외 없이 빈 결과.
  it("깨진 입력에 예외를 던지지 않는다", () => {
    expect(taskErrors(/** @type {any} */ (null)).size).toBe(0);
    expect(taskErrors(/** @type {any} */ ([1, null, "3.3 너무 큼"])).size).toBe(0);
  });
});

describe("legacyCount — 건수에 들어가지 않는 과거 기록 수", () => {
  const note = { sev: "P1", text: "과거 기록 P1", status: "open", task: "1.1", level: "L2", origin: "note" };
  const structured = { sev: "P0", text: "구조화", status: "open", task: "1.1", level: "L2", origin: "structured" };
  // 목적: origin이 note인 열린 지적만 센다(구조화·해소된 note는 제외).
  it("열린 note 지적만 센다", () => {
    expect(legacyCount([task([note, structured]), task([{ ...note, text: "또 다른 기록 P2" }])])).toBe(2);
    expect(legacyCount([task([{ ...note, status: "fixed" }])])).toBe(0);
    expect(legacyCount([])).toBe(0);
  });
  // 목적: tasks가 배열이 아니어도 예외 없이 0.
  it("깨진 입력은 0", () => {
    expect(legacyCount(/** @type {any} */ (null))).toBe(0);
  });
});

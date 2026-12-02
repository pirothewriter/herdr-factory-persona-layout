// factory-review의 watch 보조 순수 로직(watch.js)을 앱 없이 검증한다. 경로는 모두 합성이다.
import { describe, expect, it } from "vitest";
import { isRelevantEvent, localDate, normalizePath, watchDirs } from "../mods/factory-review/watch.js";

describe("localDate — 런 로그 파일 이름용 현지 날짜", () => {
  // 목적: UTC(toISOString)가 아니라 현지 날짜여야 한다. 현지 자정 직후는 UTC로는 전날일 수 있다.
  it("현지 연월일을 YYYYMMDD로 0을 채워 쓴다", () => {
    expect(localDate(new Date(2026, 0, 5, 0, 30))).toBe("20260105");
    expect(localDate(new Date(2026, 11, 2, 23, 59))).toBe("20261202");
  });
});

describe("normalizePath — watchFolder 이벤트 경로 정규화", () => {
  // 목적: 실측한 `\\?\C:\…` 형식(확장 접두·역슬래시·대문자 드라이브)이 같은 경로로 합쳐진다.
  it("확장 길이 접두·역슬래시·대문자 드라이브를 정리한다", () => {
    expect(normalizePath("\\\\?\\C:\\Users\\x\\f\\")).toBe("c:/Users/x/f");
    expect(normalizePath("C:/a/b")).toBe("c:/a/b");
  });
});

describe("watchDirs — 감시할 세 폴더", () => {
  // 목적: 증거·명세·런 로그 세 폴더를 slug로 정확히 만든다(순서 고정).
  it("evidence·specs·runs 세 폴더를 돌려준다", () => {
    expect(watchDirs("C:\\w\\factory\\", "20261202-a")).toEqual([
      "c:/w/factory/logs/evidence/20261202-a",
      "c:/w/factory/doc/specs/20261202-a",
      "c:/w/factory/logs/runs",
    ]);
  });
  // 목적: slug가 null이면 slug 폴더 둘은 없고 런 로그만(최근 slug를 알아내는 용도).
  it("slug가 없으면 런 로그 폴더만 돌려준다", () => {
    expect(watchDirs("c:/w/factory", null)).toEqual(["c:/w/factory/logs/runs"]);
  });
});

describe("isRelevantEvent — 감시 폴더 이벤트 판정", () => {
  const dir = "c:/w/factory/logs/evidence/s1";
  // 목적: 역슬래시·대문자 드라이브·`\\?\` 접두로 와도 폴더 아래 경로면 true.
  it("정규화한 뒤 폴더 아래 경로를 인정한다", () => {
    expect(isRelevantEvent(["\\\\?\\C:\\w\\factory\\logs\\evidence\\s1\\1.1.json"], dir)).toBe(true);
    expect(isRelevantEvent(["\\\\?\\C:\\w\\factory\\logs\\evidence\\s1"], dir)).toBe(true);
  });
  // 목적: 접두어만 같은 다른 폴더(s10)나 무관한 경로·빈 배치는 false.
  it("접두어만 같은 형제 폴더와 빈 배치는 거른다", () => {
    expect(isRelevantEvent(["c:/w/factory/logs/evidence/s10/1.1.json"], dir)).toBe(false);
    expect(isRelevantEvent(["c:/other/x"], dir)).toBe(false);
    expect(isRelevantEvent([], dir)).toBe(false);
  });
  // 목적: only를 주면 그 파일 이름(오늘 런 로그)만 인정하고 폴더 자체 이벤트는 전체 재읽기로 인정한다.
  it("only가 있으면 그 파일 또는 폴더 자체만 인정한다", () => {
    const runs = "c:/w/factory/logs/runs";
    expect(isRelevantEvent(["C:\\w\\factory\\logs\\runs\\20261202.jsonl"], runs, "20261202.jsonl")).toBe(true);
    expect(isRelevantEvent(["C:\\w\\factory\\logs\\runs\\20261201.jsonl"], runs, "20261202.jsonl")).toBe(false);
    expect(isRelevantEvent(["C:\\w\\factory\\logs\\runs"], runs, "20261202.jsonl")).toBe(true);
  });
});

// factory-agents 행의 순수 판정(도장 문구·톤, 앱 이름, 제목 글자, calm, 점멸)을 검사합니다.
// 렌더는 앱 안에서만 그려지므로 자동 oracle이 없고, 여기서는 그 렌더가 따르는 규칙만 고정합니다.
import { describe, expect, it } from "vitest";
import { titleLetters as filesTitleLetters } from "../mods/factory-files/browse.js";
import { appLabel, hexColor, isCalm, pulseFor, stampFor, titleLetters } from "../mods/factory-agents/view.js";

describe("stampFor", () => {
  // 상태마다 도장 문구와 톤이 정해져 있어야 카드만 보고 상태를 읽습니다. 하나라도 빠지면 UNKNOWN으로 새어 나갑니다.
  it.each([
    ["working", "WORKING", "working"],
    ["blocked", "NEEDS YOU", "alert"],
    ["idle", "IDLE", "quiet"],
    ["done", "DONE", "done"],
  ])("%s는 %s 도장", (status, label, tone) => {
    expect(stampFor(status)).toEqual({ label, tone });
  });

  // 앱이 새 상태를 추가해도 카드가 깨지지 않고 점선 UNKNOWN으로 보여야 합니다.
  it.each(["error", "", undefined, null, "constructor", "toString"])("알 수 없는 값 %s는 UNKNOWN", (status) => {
    expect(stampFor(/** @type {string} */ (status))).toEqual({ label: "UNKNOWN", tone: "unknown" });
  });

  // 산호 면+점멸은 사람을 기다리는 blocked만의 신호입니다.
  it("alert 톤은 blocked뿐", () => {
    const tones = ["working", "blocked", "idle", "done", "x"].map((s) => stampFor(s).tone);
    expect(tones.filter((t) => t === "alert")).toHaveLength(1);
  });
});

describe("appLabel", () => {
  // app이 null이면 윗줄을 아예 그리지 않아야 해서 null로 돌려줍니다.
  it.each([null, undefined, "", "   "])("%s는 생략(null)", (app) => {
    expect(appLabel(app)).toBeNull();
  });

  it("대문자로 표기한다", () => {
    expect(appLabel("claude-code")).toBe("CLAUDE-CODE");
    expect(appLabel(" codex ")).toBe("CODEX");
  });
});

describe("titleLetters", () => {
  // 탐색기(FILES)·뷰어와 같은 제목 장식이 되려면 규칙이 같아야 합니다. mod 간 import가 안 되어 복제했으므로 동일성으로 지킵니다.
  it.each(["AGENTS", "FILES", "A", "", "ABCDEFGHIJKL"])("탐색기 titleLetters와 같은 결과: %s", (title) => {
    expect(titleLetters(title)).toEqual(filesTitleLetters(title));
  });

  it("AGENTS는 가운데 한 글자만 반전", () => {
    const letters = titleLetters("AGENTS");
    expect(letters.map((l) => l.char).join("")).toBe("AGENTS");
    expect(letters.filter((l) => l.inverted).map((l) => l.char)).toEqual(["N"]);
  });
});

describe("isCalm", () => {
  // true만 calm입니다. 오타·문자열이 장식을 꺼 버리면 기본 화면이 달라집니다.
  it("calm === true만 true", () => {
    expect(isCalm({ calm: true })).toBe(true);
    for (const given of [{ calm: "true" }, { calm: 1 }, { calm: false }, {}, null, undefined]) {
      expect(isCalm(given)).toBe(false);
    }
  });
});

describe("pulseFor", () => {
  // 점멸은 눈 피로를 줄이려고 하한 0.55·주기 2.8초로 고정하고, blocked(alert)에만 겁니다.
  it("alert이고 calm이 아닐 때만 점멸", () => {
    expect(pulseFor("alert", false)).toEqual({ from: 0.55, to: 1, period: 2800 });
    expect(pulseFor("alert", true)).toBeNull();
    for (const tone of /** @type {const} */ (["working", "quiet", "done", "unknown"])) expect(pulseFor(tone, false)).toBeNull();
  });
});

describe("hexColor", () => {
  // gpui 색 메서드에는 #으로 시작하는 문자열만 넘깁니다.
  it("#색만 통과시키고 나머지는 대체색", () => {
    expect(hexColor("#abcdef", "#000000")).toBe("#abcdef");
    expect(hexColor("red", "#000000")).toBe("#000000");
    expect(hexColor(undefined, "#111111")).toBe("#111111");
  });
});

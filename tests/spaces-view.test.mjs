// factory-spaces의 순수 로직(제목 글자, calm 판정). 탐색기의 titleLetters와 같은 결과인지도 함께 고정한다.
import { describe, expect, it } from "vitest";
import { titleLetters as filesTitleLetters } from "../mods/factory-files/browse.js";
import { isCalm, titleLetters } from "../mods/factory-spaces/view.js";

describe("제목 글자", () => {
  it("SPACES는 글자마다 정해진 크기이고 가운데(인덱스 3) 한 글자만 반전한다", () => {
    expect(titleLetters("SPACES")).toEqual([
      { char: "S", size: 13, inverted: false },
      { char: "P", size: 16, inverted: false },
      { char: "A", size: 12, inverted: false },
      { char: "C", size: 15, inverted: true },
      { char: "E", size: 13, inverted: false },
      { char: "S", size: 15, inverted: false },
    ]);
  });

  it.each(["SPACES", "FILES", "VIEWER", "AGENTS", "A", "", "ABCDEFGHIJ"])("탐색기 titleLetters와 같은 결과: %j", (title) => {
    expect(titleLetters(title)).toEqual(filesTitleLetters(title));
  });

  it("크기 표는 8글자마다 되풀이된다", () => {
    const sizes = titleLetters("ABCDEFGHIJ").map((l) => l.size);
    expect(sizes[8]).toBe(sizes[0]);
    expect(sizes[9]).toBe(sizes[1]);
  });
});

describe("calm 판정", () => {
  it("calm === true일 때만 켠다", () => {
    expect(isCalm({ calm: true })).toBe(true);
  });

  it.each([{ calm: false }, { calm: "true" }, { calm: 1 }, {}, null, undefined])("%j는 끄지 않는다", (props) => {
    expect(isCalm(props)).toBe(false);
  });
});

// factory-review 새 패널이 쓰는 표시 값(순수). 모든 문자열은 평문이고 화면이 div().child(text)로만 그린다.
// import 는 ./changes.js 의 타입뿐이다. 어떤 입력에도 예외를 던지지 않는다.

/** @typedef {import("./changes.js").ChangeModel} ChangeModel */

/** @param {ChangeModel} model */
export function headline(model) {
  return typeof model?.summary === "string" ? model.summary : "";
}

/** @param {ChangeModel} model */
export function flowSteps(model) {
  const flow = model?.flow;
  if (!flow || flow.length === 0) return { empty: "작성되지 않았습니다. PR을 만들 때 작성자가 04-flow.json에 남깁니다." };
  return flow.map((s, i) => ({ n: i + 1, text: s.text, files: (s.files ?? []).join(" · "), loop: s.loop === true, loopNote: s.loop === true ? "자동 반복" : "", next: i < flow.length - 1, loopEnd: s.loop === true && flow[i + 1]?.loop !== true }));
}

/** @param {ChangeModel} model */
export function readingRows(model) {
  return (model?.reading ?? []).map((r, i) => {
    const role = r.role ?? "";
    return {
      n: i + 1,
      path: r.path,
      role: r.cycle ? (role ? `${role} (서로 가져다 씀)` : "(서로 가져다 씀)") : role,
      test: r.test ?? null,
      testNote: r.test ? "테스트 있음" : r.untested ? "이 PR의 테스트 없음" : "",
    };
  });
}

/**
 * @param {"loading" | "empty" | "noRepo" | "error"} state
 * @param {string} detail
 */
export function statusLine(state, detail) {
  switch (state) {
    case "loading": return "변경을 읽는 중입니다";
    case "empty": return "보여줄 작업이 없습니다(오늘 런 로그에 작업 없음)";
    case "noRepo": return `변경을 읽지 못했습니다: ${detail}\n작업 폴더를 \`props.repo\`로 지정할 수 있습니다`;
    case "error": return `오류: ${detail}`;
    default: return "";
  }
}

/** @param {ChangeModel} model */
export function errorsNote(model) {
  const n = model?.errors?.length ?? 0;
  return n > 0 ? `일부 정보를 읽지 못했습니다(${n}건)` : "";
}

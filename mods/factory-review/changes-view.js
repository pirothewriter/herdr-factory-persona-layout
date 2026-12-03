// factory-review 새 패널이 쓰는 표시 값(순수). 모든 문자열은 평문이고 화면이 div().child(text)로만 그린다.
// import 는 ./changes.js 의 타입뿐이다. 어떤 입력에도 예외를 던지지 않는다.

/** @typedef {import("./changes.js").ChangeModel} ChangeModel */
/** @typedef {import("./changes.js").ChangeFile} ChangeFile */

export const TABS = [
  { id: "changes", label: "무엇이 바뀌었나" },
  { id: "flow", label: "어떻게 동작하나" },
  { id: "reading", label: "읽는 순서" },
];

/** 파일명(경로 끝) → 평문 설명. 특정 PR이 아니라 일반 규칙만 둔다. */
/** @type {Record<string, string>} */
const NOTES = {
  "README.md": "사용 안내 문서",
  "package.json": "패키지 설정",
  "mod.json": "mod 설정",
  "tsconfig.json": "타입 검사 설정",
  "jsconfig.json": "편집기 타입 설정",
  ".gitignore": "버전 관리 제외 목록",
};

const TOP = 3;
/** @type {Record<string, string>} */
const TAGS = { feature: "추가", added: "추가", modified: "수정", test: "테스트" };

/** 천 단위 쉼표. @param {number} n */
const num = (n) => String(Math.trunc(Number.isFinite(n) ? n : 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "+n" 또는 "+n −m". @param {number} add @param {number} del */
const plusMinus = (add, del) => (del > 0 ? `+${num(add)} −${num(del)}` : `+${num(add)}`);

/** @param {string} p */
const base = (p) => p.slice(p.lastIndexOf("/") + 1);

/** @param {ChangeModel} model */
export function headline(model) {
  return typeof model?.summary === "string" ? model.summary : "";
}

/**
 * 테스트 그룹 구성 문구. 0인 항목은 적지 않는다.
 * @param {ChangeFile[]} files
 */
function composition(files) {
  const c = { A: 0, M: 0, D: 0, R: 0, data: 0 };
  for (const f of files) {
    if (f.kind === "data") c.data++;
    else if (f.status in c) c[f.status]++;
  }
  /** @type {[string, number][]} */
  const parts = [["추가", c.A], ["수정", c.M], ["삭제", c.D], ["이름 변경", c.R], ["고정 데이터", c.data]];
  return parts.filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`).join(" · ");
}

/**
 * @param {ChangeModel} model
 * @param {Set<string>} expanded 펼친 그룹 id
 */
export function changeRows(model, expanded) {
  const byPath = new Map((model?.files ?? []).map((f) => [f.path, f]));
  return (model?.groups ?? []).map((g) => {
    /** @type {ChangeFile[]} */
    const files = g.files.map((p) => byPath.get(p) ?? { path: p, status: "M", add: 0, del: 0 });
    const sorted = [...files].sort((a, b) => (b.add + b.del) - (a.add + a.del) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const open = expanded?.has(g.id);
    const shown = open ? sorted : sorted.slice(0, TOP);
    let meta = `파일 ${files.length}개 · ${plusMinus(g.add, g.del)}`;
    if (g.id === "test") {
      const comp = composition(files);
      if (comp) meta += ` · ${comp}`;
    }
    return {
      group: g.id,
      tag: TAGS[g.id] ?? "",
      title: g.label,
      meta,
      lines: shown.map((f) => ({
        name: f.path,
        note: NOTES[base(f.path)] ?? "",
        count: f.binary ? "바이너리" : plusMinus(f.add, f.del),
      })),
      hidden: sorted.length - shown.length,
    };
  });
}

/** @param {ChangeModel} model */
export function flowSteps(model) {
  const flow = model?.flow;
  if (!flow || flow.length === 0) return { empty: "작성되지 않았습니다. PR을 만들 때 작성자가 04-flow.json에 남깁니다." };
  return flow.map((s, i) => ({ n: i + 1, text: s.text, files: (s.files ?? []).join(" · "), loop: s.loop === true, loopNote: s.loop === true ? "자동 반복" : "" }));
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

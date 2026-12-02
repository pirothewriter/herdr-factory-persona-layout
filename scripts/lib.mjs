// herdr-app 설정 폴더와 이 저장소 사이의 공통 로직.
import os from "node:os";
import path from "node:path";

/** 이 저장소가 설정 폴더에 써 넣은 이름을 기록하는 파일 (설정 폴더 안). */
export const MANIFEST = ".herdr-custom-ui.json";

/** herdr-app 설정 폴더: $HERDR_APP_HOME, 없으면 ~/.config/herdr-app. */
export function appHome(env = process.env, home = os.homedir()) {
  return env.HERDR_APP_HOME || path.join(home, ".config", "herdr-app");
}

/**
 * 무엇을 복사할지 정합니다. 설정 폴더에 이미 있는 이름은
 * 이 저장소가 전에 써 넣은 것(owned)일 때만 덮어씁니다.
 * Herdr가 기본 제공하는 이름이나 사람이 직접 만든 이름은 conflicts로 돌려줍니다.
 * @param {string[]} names 저장소의 항목 이름 (예: "mods/my-bar", "layouts/my.json")
 * @param {Set<string>} existing 설정 폴더에 이미 있는 항목 이름
 * @param {Set<string>} owned 매니페스트에 기록된, 이 저장소가 써 넣은 이름
 */
export function planSync(names, existing, owned) {
  const copy = [];
  const conflicts = [];
  for (const n of names) {
    if (existing.has(n) && !owned.has(n)) conflicts.push(n);
    else copy.push(n);
  }
  return { copy, conflicts };
}

// 설정 폴더의 herdr.d.ts·gpui-kit.d.ts를 types/로 복사합니다 (herdr-app이 시작할 때마다 버전에 맞게 다시 씀).
// herdr-app을 업데이트한 뒤 실행하고, 바뀐 타입으로 `npm run typecheck`를 다시 돌립니다.
import fs from "node:fs";
import path from "node:path";
import { appHome } from "./lib.mjs";

const out = path.resolve(import.meta.dirname, "..", "types");
fs.mkdirSync(out, { recursive: true });
for (const f of ["herdr.d.ts", "gpui-kit.d.ts"]) {
  fs.copyFileSync(path.join(appHome(), f), path.join(out, f));
  console.log(`복사: types/${f}`);
}

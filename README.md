# herdr-custom-ui

개인용 [herdr-app](https://herdr.dev) layouts·mods. 구조는 herdr-app 설정 폴더(`~/.config/herdr-app`, 또는 `$HERDR_APP_HOME`)를 그대로 따릅니다.

```
layouts/<name>.json   창 전체(블록·테마·폰트)
mods/<name>/          패널 (main.js, mod.json — gpui-kit JavaScript)
```

| 명령 | 하는 일 |
|---|---|
| `npm run typecheck` | 스크립트·테스트 타입 검사 |
| `npm run typecheck:mods` | mod 타입 검사(참고용 — Herdr 기본 mod도 색상 문자열 타입 오류가 나므로 차단 기준은 `herdr-app check`) |
| `npm run types` | 설정 폴더의 `herdr.d.ts`·`gpui-kit.d.ts`를 `types/`로 복사 (herdr-app 업데이트 후) |
| `npm test` | vitest |
| `npm run check` | layouts JSON 확인 + mod마다 `herdr-app check` |
| `npm run sync` | 설정 폴더로 복사. Herdr 기본 이름이나 직접 만든 이름과 겹치면 아무것도 쓰지 않고 실패 |

Herdr 기본 layouts·mods는 읽기 전용입니다(매 시작마다 덮어써짐). 고치려면 `herdr-app do mod.clone '{"name":"files","as":"my-files"}'`로 복제한 뒤 복제본을 이 저장소로 옮겨 작업합니다. 형식은 설정 폴더의 `AGENTS.md`·`herdr.d.ts`·`gpui-kit.d.ts`가 기준입니다.

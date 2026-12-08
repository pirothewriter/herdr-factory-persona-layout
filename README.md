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

## factory layout

herdr 소프트웨어 팩토리용 화면입니다. 왼쪽에 spaces·agents·파일 탐색기, 가운데 터미널, 오른쪽에 md/html 뷰어·변경·리뷰 패널, 아래에 상태바를 둡니다. Persona 5 풍 코랄 팔레트이고 글꼴은 PP Fraktion Mono입니다(없으면 앱 기본 글꼴로 대체됩니다).

| 파일 | 역할 |
|---|---|
| `layouts/factory.json` | 창 전체 구성 (`panel-body`에 `viewer`·`changes`·`review` 탭) |
| `mods/factory-spaces`, `mods/factory-agents` | 기본 `spaces`·`agents`는 매 시작마다 덮어써지므로 복제해 도장·콜링카드 룩을 입힌 것 |
| `mods/factory-files` | 팩토리 문서 탐색기 (md/html 클릭 → 뷰어, html은 브라우저) |
| `mods/factory-viewer` | md 뷰어. 헤더 버튼으로 `changes`·`review` 탭 전환 |
| `mods/factory-review` | 오늘 런 로그의 작업(slug)이 바꾼 파일을 앱 안에서 git 으로 읽어, 요약 한 문장·동작 흐름 도표·읽는 순서를 한 화면에 보여주는 읽기 전용 패널 (아래 "리뷰 패널") |
| `mods/factory-status` | 상태바의 팩토리 진행 표시 |
| `keys/factory.keys.json` | 단축키 제안 (아래 "단축키") |

`mods/factory-agents`의 펼친 행은 파티 카드입니다. 왼쪽에 50×50 초상, 가운데에 앱·이름·`SUB n/m`, 오른쪽에 경과 시간과 상태 도장을 둡니다. 포커스 카드는 밝은 크림색 바탕이고, `calm`이면 사선 띠와 점멸을 쓰지 않습니다.

초상은 `mods/factory-agents/portraits/<m01~m05|f01~f05>/<working|blocked|idle|done>.png`에서 읽습니다(100×100 RGBA, 투명 배경). 표정은 working=이 악묾, blocked=놀람, idle=졸음, done=미소이고, 그 밖의 상태는 working으로 그립니다.

초상은 주소 해시로 고르고 지금 보이는 카드끼리 겹치지 않게 합니다(10명까지, 그 이상이면 겹칩니다). 저장하지 않으므로 에이전트가 늘고 줄면 바뀔 수 있습니다. rail 모드와 하위 에이전트 행에는 초상이 없습니다.

AGENTS 제목 오른쪽 `EMO`/`IMG` 버튼으로 이모지와 초상을 바꿉니다. 기본값은 이모지(working 🤔 · blocked 😱 · idle 😴 · done 😊)이고, 고른 모드는 저장됩니다.

초상 이미지를 바꾸려면 같은 경로·같은 크기(100×100 RGBA PNG)로 교체합니다. `tests/portraits.test.mjs`가 이 조건을 검사합니다.

### 적용

```
npm run apply:factory            # 복사 대상을 보여 주고 y/N을 묻습니다
npm run apply:factory -- --dry   # 보여 주기만 하고 쓰지 않습니다
npm run apply:factory -- --yes   # 확인 없이 적용
```

`apply:factory`는 복사 대상(`layouts/factory.*`, `mods/factory-*`)을 보여 준 뒤 `npm run sync`를 실행합니다. sync는 저장소의 다른 mods·layouts도 함께 복사하고, 설정 폴더에 같은 이름이 이미 있는데 이 저장소가 쓴 것이 아니면 아무것도 쓰지 않고 실패합니다. 실제 설정 폴더(`~/.config/herdr-app`)에 쓰므로 먼저 `HERDR_APP_HOME`을 임시 폴더로 지정해 시험할 수 있습니다. 설정 폴더가 없으면 앱을 한 번 실행하세요.

적용한 뒤 앱에서 `factory` layout을 고릅니다.

### 설정 값 확인

`layouts/factory.json`의 `factory-review`·`factory-status` `props.factory`는 팩토리 저장소의 절대 경로(`C:\Users\Anchors\workspace\factory-herdr-custom-ui`)입니다. 다른 위치나 PC에서는 이 값을 고쳐야 리뷰·상태 패널이 데이터를 읽습니다.

### 단축키

`keys/factory.keys.json`의 `layout:factory` 섹션을 설정 폴더의 `keys.json`에 **직접 합치세요**(자동 병합하지 않습니다).

| 키 | 동작 |
|---|---|
| `ctrl-shift-j` | 오른쪽 패널 열기·닫기 |
| `ctrl-shift-d` | 뷰어 탭 |
| `ctrl-shift-g` | 변경 탭 |
| `ctrl-shift-r` | 리뷰 탭 |

### 리뷰 패널

탭 없이 한 화면입니다. 위에서부터 요약 한 문장, 흐름 도표(단계 카드와 ↓, 반복 구간 끝의 "↺ 자동 반복"), "읽는 순서"가 나옵니다. 변경 목록(파일별 줄 수)은 이 패널에 없고 PR 본문과 `05-evidence.html`에 있습니다.

| props | 뜻 |
|---|---|
| `factory` | 필수. 팩토리 저장소 경로 |
| `unit` | 대상 unit 이름. 기본 `herdr-custom-ui` |
| `repo` | 작업 폴더를 직접 지정합니다. worktree 가 없을 때 씁니다 |
| `base` | diff 기준 브랜치. 기본 `main` (`04-flow.json`의 `base`가 있으면 그 값이 먼저) |
| `calm` | `true`면 강조 색을 쓰지 않습니다 |

- 커밋된 변경만 보입니다(`base...HEAD`). 커밋하지 않은 수정은 보이지 않습니다.
- 흐름 도표는 팩토리 `doc/specs/<slug>/04-flow.json`이 있을 때만 채워집니다. 없으면 "작성되지 않았습니다" 안내가 나옵니다.
- 같은 계산을 명령줄로도 실행합니다: `node scripts/pr-changes.mjs --repo <경로> [--base <ref>] [--flow <04-flow.json>]`. 변경 모델 JSON 한 개를 표준 출력에 냅니다. 종료 코드는 0 성공, 2 사용 오류(`--repo` 누락 등), 4 git 실패(없는 폴더 등)입니다. 이 저장소의 worktree 에서 실행해 JSON 이 나오고 종료 코드 0·2·4 가 위와 같은 것을 확인했습니다.
- 앱 화면은 아직 눈으로 확인하지 못했습니다(라이트 테마·좁은 폭·새 커밋 자동 반영 포함).

### 알려진 한계

- git 저장소가 아닌 폴더와 원격 space는 지원하지 않습니다.

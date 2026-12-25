# 06. v1.2 릴리스 전 점검표

- 대상: `work/1.2.0`(미릴리스). 판단 기준의 정본은 [05 §14](05_V1_2_IMPROVEMENT_DESIGN.md)이고 이 문서는 확인 순서와 기록 칸만 더한다. 구현된 동작의 정본은 [02](02_ARCHITECTURE_AND_CONTRACTS.md)다.
- 결과 칸에는 `통과`·`실패`·`미확인` 중 하나와 날짜, OS·버전, 근거(스크린샷 파일 이름, 출력 한 줄 등)를 적는다. 실행하지 않은 항목은 `미확인`으로 둔다.
- 자동 검증(CI 3개 잡, Vitest·Playwright·Rust 시험, 릴리스 빌드 MCP 표준 입출력 시험)의 결과는 [STATUS_AND_HANDOFF](STATUS_AND_HANDOFF.md)의 진행표에 있다. 아래 항목은 자동 검증이 대신하지 못하는 것만 다룬다.

| 기록 | 값 |
| :--- | :--- |
| 확인한 커밋 | |
| 설치 파일 출처(시험 빌드 실행 번호 또는 직접 빌드) | |
| macOS 기기·버전 | |
| Windows 기기·버전 | |

## 0. 준비

1. 시험 빌드(`release.yml`의 `dry_run`) 산출물이나 직접 빌드한 설치 파일을 Mac과 Windows에 설치한다.
2. 기존 설정을 보존하려면 시작 전에 앱 데이터 폴더의 `settings.json`을 다른 곳에 복사해 둔다. 앱 데이터 폴더는 macOS `~/Library/Application Support/io.github.bunnyloop7.draw2prompt`, Windows `%APPDATA%\io.github.bunnyloop7.draw2prompt`이고 임시 파일은 그 아래 `tmp`에 있다.
3. macOS는 `draw2prompt.app`을 응용 프로그램 폴더로 옮긴 뒤 그 위치에서 실행한다(R2의 등록 명령 경로에 영향을 준다).

## R1. Mac·Windows 실기기 확인

판단 기준: 아래 항목이 두 OS에서 오류 없이 한 번씩 완료된다. 하나라도 실패하면 R4로 넘어가지 않는다.

| # | 항목 | 확인 순서 | 통과 기준 | macOS 결과 | Windows 결과 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 혼합 배율 | 배율이 다른 모니터 2대에서 각각 전역 단축키로 캡처하고 사각형을 하나 그려 `Enter`로 복사한다 | 크롭이 커서가 있는 모니터와 일치하고, 복사한 텍스트의 크기 줄이 실제 물리 픽셀 크기와 같다 | | |
| 2 | 한글 IME | 한글 입력 상태에서 메모를 입력하다 조합 중에 `Enter`를 누른다. 이어서 한글 상태 그대로 `B`·`P`·`R`을 눌러 본다 | 조합 중 `Enter`가 복사하지 않는다. 단축키는 영문 상태와 같게 동작한다 | | |
| 3 | 파일 드롭 | 메인 창에 PNG 파일을 끌어다 놓는다 | 편집기에 그 이미지가 열린다 | | |
| 4 | 실제 클립보드 | 로컬 코딩 에이전트 프로파일로 `Enter` 복사 후 메모장류에 붙여넣고, 텍스트의 PNG 경로를 연다. GUI 프로파일로 바꿔 이미지 복사 후 이미지 편집기에 붙여넣는다 | 텍스트와 PNG가 모두 정상이고 가리기 영역이 불투명하다 | | |
| 5 | 내보내기 해상도 | 편집기의 **내보내기 해상도**에서 **비전 표준**과 **비전 고해상도**를 차례로 고르고, 선택 항목에 보이는 크기와 복사한 PNG의 실제 크기를 비교한다(1920×1080 크롭이면 표준 1456×819, 고해상도 1920×1080) | 표시 크기와 PNG 크기가 같고 가리기가 불투명하다 | | |
| 6 | 좌표 표기(실험) | **좌표 표기 (실험 기능)**를 **백분율 + 픽셀**로 바꿔 복사한 뒤 다시 **백분율 (기본)**로 돌려 복사한다 | 첫 텍스트는 `drawprompt-format: 3`이고 픽셀이 붙는다. 되돌리면 `1` 또는 `2`이고 픽셀이 없다 | | |
| 7 | 모호성 점검 | 메인 편집기와 오버레이 각각에서 역할·메모 없는 화살표를 하나 그린다. 복사 버튼 옆 **확인 필요** 버튼을 두 번 누르고 복사한다 | 개수 1이 보이고, 누르면 그 화살표가 선택되며 툴팁·알림에 문구가 보인다. 복사가 된다(오버레이 동작은 자동 시험이 없다) | | |
| 8 | 묶음 | 로컬 코딩 에이전트·Mode 0에서 캡처 3장을 각각 `B`로 더하고, 순서를 바꾸고 1장을 지운 뒤 **묶음 복사**한다. Windows는 설정에서 WSL 경로 변환을 켜고 한 번 더 한다 | 붙여넣은 텍스트가 `drawprompt-bundle: 1`로 시작하고 `=== image i/n ===`(언어별 표기) 뒤 경로가 각각 실제 PNG로 열린다. WSL 변환을 켜면 `/mnt/<드라이브>/…` 형태다. GUI 프로파일로 바꾸면 버튼이 꺼지고 이유가 보인다 | | |
| 9 | 에이전트 연결 설정 화면 | 설정의 **에이전트 연결 (MCP)**을 켜려다 **취소**하고, 다시 켜서 **동의하고 켜기**를 누른다. 명령 1개를 **복사**한다. Mode 0으로 1건 복사한 뒤 기능을 끈다 | 동의 전에는 켜지지 않는다. 켜면 호스트 5개의 명령과 `이미지 수신 미확인`이 보인다. 복사하면 `tmp`에 `*.handoff.json`이 생기고, 끄면 사라진다 | | |
| 10 | 4개 언어 | 상단 언어를 en·zh·ja·ko로 바꿔 가며 5~9의 새 화면 문구와 툴팁을 본다 | 영어가 섞이거나 잘린 문구가 없다 | | |
| 11 | 구버전 호환(선택) | 0-2의 백업을 둔 상태에서 5·6·9의 새 설정을 켠 채 앱을 끄고, v1.0.2를 설치해 실행한 뒤 다시 v1.2 빌드를 설치해 실행한다. 끝나면 백업을 되돌린다 | v1.0.2가 정상 시작하고 언어·단축키 같은 기존 설정이 유지된다. v1.2로 돌아왔을 때 시작 오류가 없다 | | |
| 12 | 스크린리더(선택) | VoiceOver 또는 내레이터로 편집기의 **확인 필요**·**묶음에 추가**·**묶음 복사** 버튼과 묶음 목록의 이동·삭제 버튼으로 이동한다 | 각 버튼의 이름이 읽힌다 | | |

## R2. MCP 등록과 이미지 수신 확인

판단 기준: 이미지 수신이 확인된 호스트가 **2개 이상이면 공개**, 미만이면 설정 항목을 숨기고 릴리스에서 뺀다([05 §7](05_V1_2_IMPROVEMENT_DESIGN.md) 철회 조건). 모델 호출이 들어가므로 실계정 사용량이 생긴다.

자동 검증이 확인한 범위: CI의 Windows·macOS 릴리스 빌드 실행 파일에 대한 `initialize`·`tools/list`·`list_annotations` 호출·표준 입력 종료 시 종료(`scripts/ci/mcp-smoke.mjs`), 디버그 빌드의 실제 기록 조회·오류 응답(`tests/mcp_stdio.rs`). 확인하지 않은 범위: 설치 파일로 설치한 앱, 실제 호스트 등록, 호스트가 이미지 응답을 모델에 넘기는지, 상주 앱을 켠 채 서버를 함께 쓰는 상태.

### 확인 순서(호스트마다)

1. **등록 명령 복사**
   - macOS: 앱이 응용 프로그램 폴더에서 실행 중인지 확인하고, 설정 → **에이전트 연결 (MCP)**에서 해당 호스트의 **복사**를 누른다. 붙여넣은 명령의 경로가 `'/Applications/draw2prompt.app/Contents/MacOS/draw2prompt'`인지 본다. `/Volumes/`나 `AppTranslocation`이 들어 있으면 앱을 끄고 응용 프로그램 폴더에서 다시 실행한 뒤 다시 복사한다.
   - Windows: 명령의 경로가 설치 폴더의 `draw2prompt.exe`이고 작은따옴표로 감싸여 있는지 본다.
2. **등록**: 터미널(Windows는 PowerShell)에 명령을 붙여넣어 실행한다.
3. **저장된 인수 확인**: 아래 확인 명령으로 실행 파일이 앱 경로이고 인수가 정확히 `--mcp-stdio` 하나인지 본다.

   | 호스트 | 확인 | 제거 |
   | :--- | :--- | :--- |
   | Codex | `codex mcp get draw2prompt` | `codex mcp remove draw2prompt` |
   | Claude Code | `claude mcp get draw2prompt` | `claude mcp remove --scope user draw2prompt` |
   | Antigravity | `agy mcp --help`에서 목록·조회 명령 확인 | `agy mcp --help`에서 제거 명령 확인 |
   | OpenCode | `opencode mcp list` | `opencode mcp --help`에서 제거 명령 확인 |
   | Kiro | `kiro-cli mcp list` | `kiro-cli mcp remove --name draw2prompt --scope global` |

   확인·제거 명령은 앱이 만들지 않는 형식이라 실행 전 각 CLI의 `mcp --help`로 맞는지 본다.
   - Windows에서 인수가 비었거나 `--mcp-stdio`가 CLI 옵션으로 해석돼 오류가 났다면 PowerShell이 `.ps1` 실행기에 넘길 때 `--`를 뺐을 수 있다. `Get-Command <cli>`의 `Source`가 `.ps1`이면 등록을 제거하고, 같은 명령에서 첫 단어만 `<cli>.cmd`로 바꿔(예: `codex.cmd mcp add …`) 다시 등록한 뒤 3을 반복한다. Kiro는 `--args=--mcp-stdio`가 한 덩어리라 이 문제와 무관할 것으로 보지만 확인한다. 이 우회의 효과는 확인하지 않았다.
4. **시험 결과 만들기**: 텍스트 편집기에 무작위 4자리 숫자를 크게 띄우고 draw2prompt로 그 부분을 캡처해 사각형을 하나 그린다. 메모에는 숫자를 쓰지 않는다. Mode 0으로 복사한다.
5. **수신 확인**: 해당 에이전트의 새 대화에서 다음처럼 요청한다. "draw2prompt MCP의 `get_annotation`으로 가장 최근 주석을 가져와 이미지 속 숫자를 알려 주세요. 파일을 직접 열거나 셸 명령을 쓰지 마세요."
6. **판단**: 숫자를 맞혔고 도구 기록에 `get_annotation` 외의 파일 읽기·셸 실행이 없으면 `이미지 수신 성공`이다. 숫자를 맞혔어도 PNG 경로를 파일로 열었다면 `경로로만 수신`으로 적고 성공으로 세지 않는다.
7. **상주 앱 상태**: 앱을 켠 채 4~6을 한 번, 앱을 완전히 종료한 채 5~6을 한 번 더 한다. 앱을 끈 상태에서도 직전 기록을 읽어야 한다.
8. **정리**: 확인이 끝나면 3의 제거 명령으로 등록을 지우고 확인 명령으로 없어졌는지 본다. 모든 호스트가 끝나면 설정에서 **에이전트 연결 (MCP)**을 끈다(저장 기록 삭제).

| 호스트 | 등록 명령 실행 | 저장된 인수 `--mcp-stdio` | 앱 켬 수신 | 앱 끔 수신 | 판정(성공·경로로만·실패) | 제거 확인 | 비고 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Codex (macOS) | | | | | | | |
| Codex (Windows) | | | | | | | |
| Claude Code | | | | | | | |
| Antigravity | | | | | | | |
| OpenCode | | | | | | | |
| Kiro | | | | | | | |

이미지 수신 성공 호스트 수: ____ → 공개 / 숨김

## R3. 효과 측정과 C·B 판단

판단 기준([05 §5·§6·§14](05_V1_2_IMPROVEMENT_DESIGN.md)):
- **C 유지**: A 대비 A+C에서 위치 오류가 2건 이상 줄고 다른 오류가 늘지 않는다. 미달이면 릴리스 전에 C를 뺀다.
- **B 규칙**: 20건 중 오탐이 3건 이상인 규칙은 릴리스 전에 뺀다.
- R3을 생략하고 릴리스하려면 C를 빼고 A는 기본값 `original`인 선택 기능으로만 낸다.

확인 순서: [07 측정 양식](07_V1_2_MEASUREMENT_FORM.md)을 따라 20개 과제 × 3조건을 기록하고 집계표를 채운다. 실계정 사용량이 생긴다.

| 결과 | 값 |
| :--- | :--- |
| A 위치 오류 / A+C 위치 오류 | |
| 다른 오류 증가 여부(방향 반전·연결 오류·재지시) | |
| C 판정(유지·제거) | |
| 오탐 3건 이상인 B 규칙 | |

### C 제거 절차(확인됨)

W3 커밋 `cea1825`는 W4~W6와 같은 파일을 고쳐 그대로 되돌리면 충돌한다. 아래 절차를 2026-12-25 `6ef5cb3`(W6 기록 커밋) 기준의 별도 복제본에서 실제로 적용해 확인했다.

1. 작업 브랜치에서 `git revert --no-commit cea1825`를 실행한다. 충돌 파일 6개가 나온다.

   | 충돌 파일 | 해소 방법 |
   | :--- | :--- |
   | `apps/desktop/e2e/mock.ts` | 현재 쪽을 두고 `coordinate_style: "percent",`만 지운다(`agent_handoff_enabled`는 유지) |
   | `apps/desktop/src-tauri/src/storage/mod.rs` | 현재 쪽을 둔다. `SettingsV1`과 `Default`에서 `coordinate_style` 줄만 지우고 `agent_handoff_enabled`는 유지한다. 시험 구역에서 `coordinate_style_defaults_to_percent_and_never_resets_other_settings` 시험을 지우고, `agent_handoff_setting_defaults_off_and_odd_values_never_reset_other_settings`의 입력 JSON과 단언에서 `coordinate_style` 부분만 뺀다. 묶음 단축키·보관 규칙 시험은 유지한다 |
   | `apps/desktop/src/types/generated/SettingsV1.ts` | 손으로 고치지 않는다. 6단계의 `cargo test`가 다시 만든다 |
   | `packages/core/src/prompt/mode0.ts` | `describeShape`는 `lang: OutputLanguage, ref = ""` 인수를 둔다(묶음이 쓰는 `ref`는 유지하고 `px`만 뺀다). 선 끝점은 `pointLabel(pt)`에 `#${ref}…` 참조를 둔다. 호출은 `describeShape(s, doc, lang, ref)`로 한다 |
   | `skills/drawprompt/SKILL.md` | 현재 쪽의 `## Reading Coordinates` 절만 지우고 `## Reading Bundles`는 둔다. 머리글은 되돌린 대로 `format_version: 2`다 |
   | `tests/e2e/workflow.spec.ts` | 현재 쪽을 두고 `output · experimental pixel coordinates …` 시험만 지운다. 묶음 시험 2개는 유지한다 |

2. 충돌 없이 남는 C 사용처 2곳을 고친다.
   - `packages/core/tests/bundle.mode0.test.ts`: `works with and without pixel coordinates …` 시험에서 `coordinateStyle`을 쓰는 단언을 빼고 각 이미지의 `drawprompt-format: 1` 단언만 남긴다.
   - `apps/desktop/src/useDesktop.ts`: 묶음 복사의 `formatBundleOutput` 인수에서 `coordinateStyle: prefs.coordinate_style`을 뺀다.
3. `scripts/ci/check-repo.mjs`는 되돌린 대로 `format_version: 2`를 검사한다. `CoordinateStyle.ts`와 `coordinates.px.test.ts`는 되돌리기로 지워진다.
4. 문서를 손으로 고친다(복제본 확인 뒤인 W7에서 바뀐 부분이라 충돌하거나 남는다): [02 계약 7·12](02_ARCHITECTURE_AND_CONTRACTS.md)의 `coordinate_style`·형식 3 문장, [01 §2.5](01_PRODUCT_SPEC.md) 표의 픽셀 좌표 행, README 4개 언어의 픽셀 좌표 항목, 이 문서와 [05](05_V1_2_IMPROVEMENT_DESIGN.md)의 C 상태.
5. `grep -rn "coordinate_style\|coordinateStyle\|percent_and_px\|format: 3" apps packages skills scripts tests`로 남은 참조가 없는지 본다.
6. 검증: `npm run typecheck`, `npm test -- --maxWorkers=1`, `npm run build`, `npm run ci:check`, `npm run test:e2e`, `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -- --test-threads=1`(생성 타입을 다시 쓴다) 후 `git status`로 `SettingsV1.ts`만 바뀌었는지 본다.

복제본 확인 결과(`6ef5cb3` 기준): 타입 검사 통과, Vitest 113건 통과, 빌드 통과, 저장소 검사 통과, Playwright 76건 통과(Chromium·WebKit), Rust 195건 통과(단위 193, 통합 2), 빈 임시 경로로 생성한 `ts-rs` 52개 파일이 손으로 고친 생성물과 일치. 확인하지 않은 것: `npm run notices:check`(의존성 변화 없음), CI, 4단계 문서 수정(W7 문서는 복제본 이후에 바뀜).

### B 규칙 제거

규칙 하나를 빼려면 [`ambiguity.ts`](../packages/core/src/prompt/ambiguity.ts)의 `AmbiguityId`·`AMBIGUITY_IDS`·`collectAmbiguities`에서 그 규칙을 지우고, Mode 0 문구(`mode0.ts`의 4개 언어 `AMBIGUITY_NOTES`)와 편집기 문구, 해당 시험(`packages/core/tests/ambiguity.test.ts`, `tests/e2e/workflow.spec.ts`의 사전 점검 시험)을 함께 고친 뒤 위 6단계로 검증한다. [02 계약 7](02_ARCHITECTURE_AND_CONTRACTS.md)과 [05 §5](05_V1_2_IMPROVEMENT_DESIGN.md)의 규칙 목록도 맞춘다.

## R4. PR 생성과 `main` 병합 승인

판단 기준: CI 전체 통과와 R1 완료. R2·R3 결과에 따른 숨김·제거가 있으면 그 변경도 CI를 통과해야 한다.

| 확인 | 결과 |
| :--- | :--- |
| R1 두 OS 모두 통과 | |
| R2 판정 반영(공개 또는 숨김) | |
| R3 판정 반영(C 유지·제거, B 규칙) 또는 R3 생략 시 C 제거 | |
| 마지막 커밋의 CI 3개 잡 통과 | |
| 사용자 승인(PR 생성 / 병합) | |

## R5. 버전 번호와 릴리스 승인

판단 기준: R1~R4 완료. 버전은 v1.2.0 하나로 낸다([05 §12 Q1](05_V1_2_IMPROVEMENT_DESIGN.md)).

| 확인 | 결과 |
| :--- | :--- |
| R1~R4 완료 | |
| 버전 번호 변경 승인 | |
| 릴리스 게시 승인 | |
| 게시 후 README 다운로드 링크와 미릴리스 표기 정리 | |

## R6. 다음 후보

판단 기준: 실제 사용에서 겪은 불편을 근거로 정한다.

| 후보 | 근거가 된 불편(날짜·상황) | 결정 |
| :--- | :--- | :--- |
| F. OCR 가리기 제안·대상 글자 | | |
| G. 수정 후 같은 영역 재확인 | | |
| 코드 서명·공증 비용 | | |

## 이전 단계에서 넘어온 미검증·알려진 결함

2026-12-25 현재 코드로 다시 확인했다. 해당 R 항목에서 확인하거나, 릴리스 노트의 알려진 한계로 적을지 정한다.

| 출처 | 내용 | 현재 상태 | 처리 위치 |
| :--- | :--- | :--- | :--- |
| W1 | 구버전 바이너리로 새 설정 파일을 실제로 읽어 보지 않았다. 알 수 없는 값 폴백 시험과 정적 확인만 했다 | 미검증 | R1-11 |
| W2 | (기존 결함) 도형이 선택된 상태에서 그 크기 조절 손잡이 근처부터 가리기 도구로 끌면 가리기 대신 크기 조절이 된다 | 그대로. `Stage.tsx`가 도구 종류와 관계없이 선택 손잡이를 먼저 검사한다 | 고치지 않음, 후속 판단 |
| W2 | 스크린리더 실기기, 오버레이 창의 모호성 버튼 동작 | 미검증 | R1-7, R1-12 |
| W4 | 비밀값·경로 마스킹은 패턴 기반이라 모르는 형식은 남을 수 있다. 이미지 픽셀 속 글자는 마스킹하지 않는다(사용자가 가리기로 처리) | 설계상 한계 | 릴리스 노트 |
| W4 | 기능을 끄는 순간 설정 파일 저장이 실패하면 오류를 알리고 기록은 지우지만 파일에는 켜짐이 남아 다음 시작 때 켜진 상태로 읽힐 수 있다. 그동안 MCP 서버도 파일을 보고 켜짐으로 판단한다(기록은 이미 지워졌고 새 복사는 저장하지 않는다) | 그대로(`handoff::set_enabled`) | 릴리스 노트 또는 후속 수정 |
| W5 | 상주 앱을 켠 채 서버를 함께 쓰는 상태 | 미검증(서버 2개 동시 실행·동시 기록 시험으로 대신함) | R2-7 |
| W5 | 호스트 5종의 등록 명령을 실행해 보지 않았고 이미지 응답이 모델에 넘어가는지 모른다 | 미검증 | R2 |
| W5 | Windows PowerShell에서 npm `.ps1` 실행기로 CLI를 부르면 `--`가 사라질 수 있다 | 미확인 | R2-3 |
| W5 | macOS가 앱을 격리 경로에서 실행하면 등록 명령에 임시 경로가 들어갈 수 있다 | 미확인 | 0-3, R2-1 |
| W6 | 실제 Tauri 창·실제 클립보드·Windows WSL 경로에서의 묶음 복사 | 미검증 | R1-8 |
| W6 | 직접 전달이 꺼져 있으면 묶음 PNG는 장마다 보관 1건으로 센다. 보관 개수(최근 20건)에 빨리 닿아 이전 결과가 더 일찍 정리될 수 있다 | 설계상 동작 | 릴리스 노트 |
| W6 | (기존 결함) 설정 저장·언어 변경 등 다른 동작을 하면 떠 있던 오류 안내가 지워진다 | 그대로. `useDesktop.ts`의 `act()`가 시작할 때 오류를 비운다 | 고치지 않음, 후속 판단 |
| W6 | 오버레이 복사에서 직접 전달 저장이 실패했을 때 `main` 창에 알림이 뜨는지는 코드로만 확인했다 | 미검증(자동 시험 없음) | 후속 판단 |

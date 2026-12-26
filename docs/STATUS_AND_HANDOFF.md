# draw2prompt v1.0 작업 현황 및 중단·재개 가이드 (STATUS_AND_HANDOFF)

> 이 문서는 작업 중단(사용량 제한·세션 전환 등) 후 누락 없이 이어서 진행하기 위한 **단일 정본 진행 원장**입니다.
> 새 세션 시작 시 이 문서와 `git status -sb`, `git log -n 5 --oneline`을 확인하면 직전 완료 지점과 다음 작업을 바로 파악할 수 있습니다.

## 1. 현재 상태 요약
- **원격 저장소**: `https://github.com/bunnyloop7/draw2prompt` (Public)
- **릴리스 기준 브랜치**는 `main`이다. 게시 버전과 설치 파일은 GitHub Releases에서 확인한다.
- **v1.0.2**는 설치 파일에 서드파티 라이선스 고지를 포함하는 릴리스다(앱 기능 변경 없음). v1.0.1에는 편집기 미세 이동·치수 표시, 주석 전달과 메모 보호 개선, OpenCode 2.6.4 호환성 수정이 포함됐다. 기존 [macOS 실기기 검증 기록](MACOS_REAL_DEVICE_REPORT.md)은 v1.0.0 기준이다.
- **서드파티 고지 (v1.0.2부터)**: `npm run notices`로 [THIRD_PARTY_NOTICES.txt](../THIRD_PARTY_NOTICES.txt)를 생성하고 설치 파일·GitHub Release에 포함한다. v1.0.1 이하 설치 파일에는 이 고지가 없다. 의존성을 바꾸면 `npm run notices`를 다시 실행한다(CI `npm run notices:check`).
- **로컬 환경 (2026-12-16 확인)**:
  - `git`: 2.40.1.windows.1 (`bunnyloop7`), `gh`: 2.100.0 (로그인 완료)
  - `node`: v24.18.0 / `npm`: 11.16.0
  - `rustc`: 1.100.1 / `cargo`: 1.100.1 (Visual Studio 2022 C++ Build Tools 연동 완료)

## 2. Slice별 완료 현황

### Slice 0 — 저장소 골격 + `packages/core` + 브라우저 프로토타입 (완료)
- [x] Git 초기화, 공개 GitHub 저장소 생성(`bunnyloop7/draw2prompt`), `LICENSE`(Apache-2.0)·`NOTICE`
- [x] `schemas/geometry.v1.schema.json` + Ajv 2020-12 strict 검증 및 문서 수식 일치(`2.21°`, `0.2416`)
- [x] `packages/core`는 물리 px 기하·분류·국소 Sobel 에지 스냅(`altHeld` 제외), `from_ids`/`to_ids` 연결, 불변 번호, Undo/Redo, `event.code`와 IME 가드, 불투명 `redact` 렌더러, Mode 0 포맷터와 오류 카탈로그를 소유한다. `drawprompt-format: 1`, 영어(`en`) 기본·중국어(`zh`)·일본어(`ja`)·한국어(`ko`), 프로파일 3종, 주력 호스트 5종, 스킬 토글 기본 OFF.
- [x] `apps/browser-harness`는 데스크톱과 같은 React 에디터를 사용한다. 데모·파일·이미지 붙여넣기·영역 선택·PNG 다운로드를 지원하며 실제 제공사는 호출하지 않는다.

### Slice 1 — Tauri v2 데스크톱 + Windows/macOS 캡처 3모드 + 4K 바이너리 IPC (코드 구현·Windows 실측 완료)
- [x] `apps/desktop` Tauri v2 + React/TS + `ts-rs` Rust→TS 타입 자동 생성 (`apps/desktop/src/types/generated/`)
- [x] `platform/windows.rs`: GDI 커서 모니터 원샷 캡처 + DWM `DWMWA_EXTENDED_FRAME_BOUNDS` 창 경계 열거(실측 통과: 세로 모니터 `1080x1920`, `scale=1`, 17개 창, debug 빌드 `129ms`) + `GetClipboardSequenceNumber` + 프라이버시 마커 필터 + Windows `Job Object`(`KILL_ON_JOB_CLOSE`) 강제 종료 실측 통과
- [x] `platform/macos.rs`: `screencapture` 제거 → macOS 14+ `SCScreenshotManager` 인메모리 캡처(자기 창 제외 필터, `pointPixelScale` 배율, sRGB RGBA 변환), 권한 `SCREEN_PERMISSION_DENIED`/`SCREEN_PERMISSION_RESTART_REQUIRED` 분기, `NSPasteboard` `changeCount`·`TransientType` 기록·`ConcealedType` 거부, 오버레이 `alphaValue` 0/1 파킹, 전용 `PGID` 트리 종료(SIGTERM→SIGKILL→`ESRCH` 확인) (macOS는 CI 컴파일·테스트로만 검증, M4 Pro 실기기 검증 대기)
- [x] 4K 바이너리 IPC(`tauri::ipc::Response`) 및 커스텀 URI 스킴(`drawframe://`), 창별 Tauri capabilities(`main.json`, `overlay.json` — 오버레이 `fs`/`shell` 미부여), 상주 트레이 + 전역 단축키 충돌 시 기존 키 복원
- [x] M4 Pro MacBook 실기기 1차 검증 통과 ([MACOS_REAL_DEVICE_REPORT.md](MACOS_REAL_DEVICE_REPORT.md): Rust 134/134, `NSPasteboard` 실클립보드, Universal DMG, TCC 거부/재시작 분기 및 허용 후 Retina `3024×1964` `SCScreenshotManager` 실캡처 251~254ms)
- [ ] (후속 실기기 확인) 다중 모니터 혼합 배율, 시스템 절전 복귀 뒤 지연 실측. 연속 30회 캡처는 p95 165ms, 10분 유휴 뒤 3회는 135~298ms로 기준(500ms) 안이었다([실기기 보고서](MACOS_REAL_DEVICE_REPORT.md)). 한글 IME는 2026-12-26 macOS에서 확인했고, 전체 화면 모드 위 오버레이는 보이지 않는 것을 확인했다([06 점검표](06_V1_2_RELEASE_CHECKLIST.md))

### Slice 2 — 상세 에디터 + 국소 에지 스냅 + 단축키 + 임시 파일 수명주기 (완료)
- [x] `apps/desktop/src/App.tsx`: 캡처 3모드(사각/창/전체 + 마지막 선택 기억), 상세 에디터(메모·수동 `from`/`to` 연결·`0~100%` Sobel 에지 스냅 적용·`redact` 가리기·Undo/Redo), 클립보드/정지 이미지 파일 열기, 전역 단축키 설정 UI
- [x] `storage/mod.rs`: `settings.json` `schema_version` 검사(신버전 거부)·원자적 쓰기, 임시 PNG 최소 보관(최근 20건 또는 24시간, 재시작 유지), 5분 메모리 직전 결과 재복사

### Slice 3 — Mode 1 (BYOK/Ollama) + Mode 2 (구독 CLI 4종 Opt-in) (코드 구현·단위 검증 완료)
- [x] OS 키체인(`keyring`) API 키 격리 저장, 크롭+`redact` SDR sRGB PNG 재인코딩(EXIF·절대 경로 제거), 백그라운드 분석 + `CLIPBOARD_CONFLICT` 감지
- [x] Mode 1 어댑터 5종(`openai_compatible`/Ollama, `gemini`, `anthropic`, `opencode`, `opencode_go`) + 응답 잘림(`length`/`max_tokens`/`MAX_TOKENS`) 거부 + `[관측 정보]`(Mode 0 고정)/`[해석]` 분리
- [x] Mode 2 어댑터 4종(`codex`·`claude`·`agy`·`opencode`)은 **`Experimental`**이다. Kiro는 Mode 0에서만 지원한다. 설치본 도움말로 확인한 격리 인수로 빈 샌드박스에서 실행한다. 인수·이미지 전달·키 환경변수·한계는 [03 §2.2](03_PROVIDER_CLI_AND_TOS_POLICY.md)가 정본이다. `claude`는 `stream-json` 이미지 블록 `stdin`과 init 이벤트 도구·MCP 0개 확인을 유지한다. Windows npm `.cmd` shim은 실행하지 않고 `.exe` 또는 `node.exe`+엔트리로 직접 해석(`.ps1`/`.bat`만 있으면 거부), `model_id` 검증(`--model=<id>`), 환경변수 허용목록, Windows Job Object / macOS PGID 트리 종료 + 종료 확인, 3계층 게이트 + fingerprint 무효화, 무료 사전 진단, 승인형(2분·1회용 nonce) 라이브 `doctor`
- [ ] (사용자 계정 확인 필요) 실계정·실설치 CLI 4종에 대한 라이브 `doctor` 및 7대 격리 증거 실측

### Slice 4 — 번들 스킬 + CI + 배포 문서 (코드·CI 구성 완료 / 실계정 KPI·릴리스 승인 대기)
- [x] `skills/drawprompt/SKILL.md`, `skills/drawprompt/INSTALL_GUIDE.md`
- [x] `docs/INSTALL_AND_PERMISSIONS.md` (Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` Gatekeeper "그래도 열기"·권한 복구 안내)
- [x] `.github/workflows/ci.yml` (Ubuntu TS/CI 게이트 + Windows Rust + macOS Rust) 및 `.github/workflows/release.yml` (Windows NSIS `.exe` + macOS Universal `.dmg` + `SHA256SUMS.txt` 자동 릴리스·드라이런 빌드)
- [x] `README.md` 최상단 Windows/macOS 설치 파일 다운로드 표 및 4언어 설치 안내
- [x] `scripts/ci/check-repo.mjs` 통과 (`LICENSE`, `NOTICE`, JSON Schema, `SKILL.md`, 비밀값 스캔, 개인 경로 스캔, Markdown 링크, 릴리스 워크플로·README 다운로드 링크 일치)
- [x] macOS 실기기 리포트 결함 마감 (P1 `APPLE_SIGNING_IDENTITY="-"` + `codesign --verify --deep --strict` + `Info.plist` `NSScreenCaptureUsageDescription`, P2 macOS `/opt/homebrew/bin`·`/usr/local/bin` 탐색 및 `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1`·PNG `TransientType` 단언, P3 `macos.rs` 경고 2건 제거, `.gitattributes`)
- [x] `main` 기본 브랜치 전환 및 GitHub `v1.0.0` 릴리스 게시 (Windows `.exe`, macOS Universal `.dmg`, `SHA256SUMS.txt`)
- [ ] (후속 개선) 5종 에이전트 20건 KPI 비교 기록 및 커뮤니티 반응 기반 Apple Developer ID 공증·Windows 코드 서명 검토

### 1단계 백엔드 잠금 (2026-12-17)
- **core**: 스냅 적용/해제 Undo·Redo(`snapApplied`/`snapDisabled`, `rawPoints` 불변), `formatMode0Output` `executionPolicy`(`confirm_first` 기본/`fast_proceed`, 4언어)·`purpose: "external"`(임시 PNG 자리표시자·`[참고 이미지]`·로컬 경로·스킬 접두어 제외), 내부 단축키(`event.code`·IME 가드·사용자 재정의 검증), `ErrorCode` Rust↔생성 TS↔카탈로그 1:1 테스트(`packages/core/tests/contracts.test.ts`)
- **설정**: `SettingsV1`에 `execution_policy`·`internal_shortcuts`·Mode 2 `cli_states` 추가, 신버전 거부·구버전 백업 후 이관·손상 파일 백업 후 기본값·원자적 쓰기, 검증 필드는 Rust 소유(`save_settings`로 덮어쓰기 불가)
- **오버레이·수명주기**: 프리워밍 `overlay`(Windows DWM cloak / macOS alpha 0 파킹, 클릭 통과) → 커서 모니터 배치 → 프레임 디코드·합성 보고 후에만 표시, 1.5초 미준비 시 오버레이 재생성 + `main` 편집기로 전환, 숨김 시 cloak 먼저(잔상 방지), `E` 편집기 인계, `Esc` 후 5분 세션 재열기·재복사, 단일 인스턴스, `launch_on_startup` OS 연동(OS 상태 우선), 수동 업데이트 확인(GitHub Releases 조회만, 다운로드 없음)
- **이미지·클립보드**: EXIF 회전, APNG/애니 WebP 첫 프레임, 50MB·8K(7680×4320) 상한, Windows `CF_DIBV5`+`PNG` + 클립보드 기록/클라우드 제외 마커
- **Mode 1/2 외부 전송**: 외부 텍스트 Rust 재정화 후 잔존 시 차단, 외부 PNG는 `crop_px` 크기 검증 + `redact` 불투명 + 메타데이터 없는 재인코딩, 경로 치환은 최종 클립보드에서만(WSL 포함), `video_image_tool`은 순수 자연어 / 그 외는 `[관측 정보]` + `[해석]`, 진행 이벤트(1초 경과)·세대 폐기·취소 시 프로세스 트리 종료·외부 전송 미리보기·`CLIPBOARD_CONFLICT` 결과 보존
- **IPC 창 정책**: 설정·키·진단·doctor·동의·자동 시작·업데이트는 `main` 전용, 오버레이 수명주기 보고는 `overlay` 전용(`overlay` capability에 `fs`/`shell` 없음)
- **IPC 변경**: 추가 — `get_session_state`, `reopen_recent_session`, `get_recent_session_summary`, `overlay_attach`, `overlay_report_ready`, `overlay_report_cleared`, `get_overlay_status`, `overlay_open_editor`, `take_editor_handoff`, `update_mode1_config`, `update_mode2_config`, `clear_mode1_api_key`, `diagnose_mode1_fast`, `request_doctor_approval`, `run_doctor_live`, `record_provider_consent`, `get_backend_gate_status`, `set_launch_on_startup`, `check_for_updates`, `get_startup_report`, `start_background_analysis`, `cancel_analysis`, `copy_analysis_result`, `preview_external_payload`, `preview_external_png` / 변경 — `cancel_current_session(editorStateJson?)` / 제거 — `record_user_consent_timestamp`(→ `record_provider_consent`). `tauriApi.ts`는 생성 타입(`src/types/generated/`, 최초 44개, 모델 목록 확장 후 48개) 기반으로 전환
- **Mode 2 실환경 무료 진단 (2026-12-17, Windows 로컬, 모델 호출 없음)**: `cargo run --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml` — 5종 모두 실제 실행 파일 확인(`codex-cli 0.178.0`, Claude Code `2.1.345`, `agy 1.5.31`, `opencode 1.19.6`, `kiro-cli 3.11.0`). `opencode`는 npm `.cmd` shim을 실행하지 않고 패키지 내부 `opencode.exe`로 직접 해석. 설치된 Claude Code `--help`에 앱이 넘기는 격리 플래그 7개(`--input-format`, `--output-format`, `--verbose`, `--tools`, `--strict-mcp-config`, `--safe-mode`, `--disable-slash-commands`)가 모두 표시됨. 실제 모델 호출(라이브 `doctor`)로 도구·MCP 0개와 이미지 수신을 확인하는 단계는 사용량이 들므로 별도 승인 대상
- **환경 제한**으로 macOS 실기기 동작(권한 대화상자·Spaces·스로틀링)과 실계정 CLI 라이브 `doctor`·7대 격리 증거는 따로 검증한다. 사용자 클립보드를 보호하기 위해 실제 쓰기 테스트는 CI에서만 수행한다.

### 2단계 UI 및 1단계 계약 교차 검증 (2026-12-17)

- `App.tsx`와 `useDesktop.ts`는 창 라벨에 맞춰 구독하고 최신 모드로 캡처한다. `overlay_attach` → 준비 이벤트 → 현재 토큰의 디코드·합성 보고 → 표시 순서를 지킨다. 오버레이의 모드 변경은 `overlay_set_capture_mode`만 사용한다. 복사하거나 취소하면 먼저 가린 다음 캔버스를 비우고 응답한다.
- `src/editor/`는 도형 클릭·더블클릭, IME 안전 메모, 클릭 연결, 닫힌 라쏘 스냅·해제, Undo/Redo를 공유한다. `E` 인계와 5분 이내 재열기에서 전체 메모의 입력 공백·도형·편집 이력을 유지한다.
- `Settings.tsx`는 프로파일·호스트·실행 정책·단축키·자동 시작·수동 업데이트, Mode 1과 2의 무료 진단·실호출 승인·실제 전송 내용 미리보기·동의를 제공한다. 라이브 진단은 한도 고지와 별도 승인 후에만 실행된다. Mode 2 기본 Enter 자격은 백엔드 게이트가 판단한다(아래 2026-12-17 Mode 1/2 확장 참고).
- 분석은 전송 대상·기본 Enter 자격을 다시 검사한다. `READY`와 `CLIPBOARD_CONFLICT` 모두 결과를 보여 준 뒤 사용자가 복사한다. 실패·취소 시 작업을 보존한다. Rust는 외부 프롬프트의 임시 경로와 잘못된 마스크를 거부하고 PNG를 불투명하게 다시 가린다.
- 설정의 키체인은 `keyring` 3.6.3의 Windows·Apple 네이티브 백엔드를 사용한다. 제공사·엔드포인트별로 키를 구분한다. 이전 공용 이름의 키는 다른 대상에 자동 이관하지 않는다.
- 개발용 `@playwright/test` 1.63.0(Microsoft, Apache-2.0, 2026-12-17 도입)은 테스트 전용이다. npm 배포본의 출처·버전·무결성 해시는 `package-lock.json`, Rust 의존성 버전·소스·체크섬은 `Cargo.lock`이 정본이다. 브라우저와 테스트 진입점은 데스크톱 배포 번들에서 제외한다.

### Mode 1/2 모델 목록·OpenCode·CLI 5종 격리 실행 (2026-12-17, 백엔드)

- **Mode 1**: `opencode`(OpenCode Zen, `https://opencode.ai/zen/v1/chat/completions`, `opencode/*`)와 `opencode_go`(OpenCode Go, `https://opencode.ai/zen/go/v1/chat/completions`, `opencode-go/*`)를 추가했다. 두 제공사의 모델 ID는 섞이지 않게 거부한다. OpenCode 모델은 카탈로그의 API에 따라 `chat/completions` 또는 Anthropic `messages`(Go `/zen/go/v1/messages`)로 보낸다. 프리셋 6종과 무료 모델 목록(ID·이름·티어·이미지 지원)을 제공한다.
- **Mode 2**: 5종 CLI의 `Unsupported` 차단을 없앴다. 게이트는 Mode 2에서 실행 가능한 어댑터, 무료 진단(도움말 격리 플래그 확인 포함) 또는 `verified`, 동의를 갖추면 기본 Enter를 허용한다. Mode 1 기준(`supported`+`verified`+동의)은 그대로다. CLI별 API 키는 키체인(`mode2:<host>`)에 두고 키가 있을 때만 그 CLI의 변수에 주입한다. 키를 바꾸면 그 CLI의 진단·동의를 초기화한다. 정책 리비전은 `adapters-2026-12-v2`다.
- **IPC 추가**: `has_mode1_api_key`, `get_mode1_provider_presets`, `list_mode1_models(config?)`, `save_mode2_api_key(host, apiKey)`, `clear_mode2_api_key(host)`, `has_mode2_api_key(host)`, `list_mode2_models(host)` / 생성 타입 추가 — `Mode1ProviderPreset`, `ModelListEntry`, `ModelListResult`, `ModelListSource`(총 48개) / 변경 — `Mode1ProviderKind`에 `opencode`·`opencode_go`
- **무료 실측(Windows, 모델 호출 없음)**: `diagnose_cli` 예제에서 5종 모두 `BinaryFound`이며 앱이 넘기는 격리 플래그가 설치본 도움말에 모두 있다. `--models`로 CLI 모델 목록을 받았다(Codex 9, Antigravity 20, OpenCode 41(`zen_free`·`go`·`go_free`), Kiro 8). Claude Code는 목록 명령이 없어 키가 없으면 별칭을 돌려준다.

### 2단계 모델 선택·키체인·도움말 (2026-12-17)

- Mode 1은 Rust의 프리셋 6종으로 제공사·URL·로컬 여부를 채운다. 목록 조회에 키가 필요한 경우 모델 ID를 고르기 전에 키부터 저장할 수 있다. 기존 키 조회·저장·삭제 IPC의 선택 인수 `presetId`는 내장 프리셋으로만 해석한다. 사용자 지정 주소는 설정을 먼저 저장한다. 키체인 계정 규칙과 설정 스키마는 유지한다.
- Mode 2는 5종 모두 Experimental이며 CLI별 키가 없으면 CLI 로그인을 쓴다. OpenCode의 Zen·Go 그룹과 필터는 각각 무료 티어도 포함한다. 두 모드에서 목록의 이미지 지원·미지원·미확인을 구별하고 직접 입력도 유지한다. 키를 바꾸면 해당 대상의 검증과 동의를 다시 확인한다.
- `editor/model.ts`의 `gateLock`으로 기본 Enter의 잠금 사유와 실행 조건을 함께 판정한다. Mode 1은 Supported·실호출 검증·동의, Mode 2는 실행 가능 등급·무료 진단 또는 유효한 실호출 검증·동의가 필요하다. 실호출은 한도 안내와 별도 승인을 유지한다.
- `editor/Tooltip.tsx`와 `editor/messages.ts`로 홈·오버레이·에디터·설정·브라우저 하네스의 호버와 키보드 포커스 안내를 공유한다. 화면 경계와 스크롤에 맞춰 위치를 보정하며 단축키 재지정을 반영한다.
- Playwright의 키체인·모델 목록·진단·전송은 테스트 전용 `mockIPC` 계약 검증이다. 실제 OS 자격 증명 저장소 조작과 제공사 실계정 호출은 포함하지 않는다. 실호출로 이미지 수신과 도구 미사용을 확인하는 7대 증거는 별도 승인 대상이다.

### 독립 정적 감사 결함 수정 (2026-12-17)

- **Kiro (P0)**: 빈 샌드박스의 `input.png`를 읽도록 `--trust-tools=fs_read`만 허용하고 `--workspace-trust=untrusted`는 유지한다. 설치본 도움말상 신뢰한 도구는 작업 폴더 밖에도 적용되므로 샌드박스 밖 파일 읽기 위험이 남는다([03 §2.2](03_PROVIDER_CLI_AND_TOS_POLICY.md)). Kiro·Antigravity 근거 문구는 "CLI가 읽었다" 대신 출력으로 확인할 수 없다고 적는다.
- **실호출 진단**: 무작위 색(빨강·초록·파랑) 사각형을 보내 응답이 그 색을 말할 때만 `verified`, 아니면 `failed`와 사유·응답 앞부분을 남긴다. 설정 화면이 무료 진단 메모와 실호출 근거를 목록으로 보여 준다.
- **Codex 파서**: 도구 item만 명시 차단하고 형식이 없는 item은 차단한다. 처음 보는 비도구 item은 무시하고 근거에 남긴다.
- **Mode 2 설정·지문**: CLI를 바꾸면 이전 CLI 모델을 비우고 OpenCode는 `provider/model`만 받는다. 키 유무·세대를 지문에 넣어 키 교체만으로도 검증·동의가 무효가 된다. 키 명령은 설정을 먼저 저장한 뒤 키체인을 바꾸고, 무료 진단은 앱 밖에서 바뀐 키를 반영하며, 실행 직전 기록과 키체인이 다르면 실행하지 않는다.
- **OpenCode 카탈로그**: 받지 못하면 무료 진단과 전송 미리보기에 이미지 지원 미확인 경고를 보이고 실행은 `chat/completions` 폴백을 유지한다.
- **에디터**: 전역 메모는 입력 중 Undo를 쌓지 않고 Enter·포커스 이동 때 한 번 기록한다. Esc는 기록 없이 시작 값으로 되돌린다. 공백은 그대로 둔다. 입력 `maxLength`와 export 자르기를 스키마(`global_memo` 1000, 도형 `memo` 500, 코드 포인트 기준)에 맞췄다.
- **UI**: 설정의 Mode 제목·탐색·등급·동의·URL·CLI·목록 출처·초 단위와 상태 표시줄의 외부 전송 OFF를 4언어로 옮겼다. 단축키 표시는 `Mod+`를 플랫폼별 `Ctrl+`/`Cmd+`로 바꾼다. 짧은 창에서는 툴팁을 창 너비까지 넓히고 글꼴을 줄여 잘리지 않게 한다.
- **IPC 변경**: 제거 — 미사용 `run_mode1_background_analysis`, `run_mode2_background_analysis` / 변경 — `preview_external_payload(backend?)`, `ExternalPayloadPreview.warnings`, `ProviderVerificationState.api_key_stored`·`api_key_generation`(생성 타입 48개 유지)

### 2차 감사·실CLI 검증 결함 마감 (2026-12-17)

- **Mode 2 Kiro 제외 및 `agy` 수정**: `kiro-cli`는 직접 이미지 첨부 플래그가 없고 `--trust-tools=fs_read`가 샌드박스 밖 읽기 위험을 남기므로 Mode 2에서 제외했다(Mode 0 오프라인 호스트는 유지, 기존 설정의 `active_cli=kiro`는 로드 시 안전 이관). `agy`는 실호출에서 확인된 `-p` 필수 인수 크래시를 수정해 `--sandbox --disable-slash-commands --output-format=json -p "<고정 안전 안내>"` + 빈 샌드박스 `prompt.txt`/`input.png` + JSON 파서로 전환했다. 정책 리비전은 `adapters-2026-12-v3`다.
- **Mode 2 파서·doctor 보강**: OpenCode 파서는 명시적 거부가 아닌 `tool_use`(`completed`·`running`·상태 누락)를 모두 거부하고, Claude 파서는 `assistant`의 `tool_use` 블록도 검사하며, Codex 파서는 `web_fetch`/`fetch`/`read_url` 차단 및 `error` 이벤트 공존 시 실패 처리한다. `check_doctor_answer`는 영어 부정 구문(`not green or blue`)을 제외하고 CJK 한자 복합어(`赤字`·`青空`·`青年`·`緑茶`) 오탐을 차단한다.
- **오버레이·캡처 동시성 및 트레이 안전**: `route_to_overlay`에서 `emit_to` 실패 시 `reset_for_recreate()` + 재생성 + `main` 폴백으로 `Preparing` 고착을 방지했고, `capture_in_flight` 원자 가드로 빠른 연속 단축키/트레이 캡처 경쟁을 차단했다. 트레이 생성 실패 시 메인 창 닫기를 허용하며, 트레이 재열기 실패도 `EVT_CAPTURE_ERROR`로 UI에 전달한다.
- **Mode 1/2 키 다이제스트 무효화**: `ProviderVerificationState.api_key_digest`(비비밀 SHA-256 16진 접두어)를 추가해 OS 키체인에서 키 값만 외부 교체돼도 Mode 1·2 지문·진단·실행 전 검사에서 즉시 무효화한다. Mode 1 키 저장/삭제도 설정 저장을 키체인 변경보다 먼저 수행하도록 일치시켰다. `record_provider_consent`는 `target.backend` 기준으로 게이트를 반환하며, 비활성 CLI 동의 철회 시 활성 기본 Enter를 유지한다.
- **바이너리 PNG IPC 및 프레임 공유**: `open_still_image_bytes`, `commit_mode0_copy`, `start_background_analysis`, `preview_external_payload`에서 `Array.from` JSON 정수 배열 전송을 제거하고 원시 바이너리 봉투(`tauri::ipc::Request`)로 전환했다. 미리보기는 1회 업로드 후 `preview_token`으로 캐시된 PNG를 조회한다. `StoredFrame.rgba`는 `Arc<Vec<u8>>`로 감싸 상태 락 점유 중 픽셀 복사를 제거했다.
- **외부 텍스트 정화·UI·번들**: `external.rs`에 콜론(`:`) 경계 경로·확장 Unix 루트 5종(`/srv/`, `/data/`, `/Applications/`, `/Library/`, `/System/`)·비밀값 마스킹을 추가했다. `App.tsx`의 `CLIPBOARD_CONFLICT` 제목을 4언어화하고, `Settings.tsx`는 영어 문구 비교 대신 `FastDiagnoseReport.error_code`를 사용하며, 업데이트 확인 시 클릭 가능한 GitHub 릴리스 링크를 표시한다. `icons/`에 브랜드 SVG 기반 실제 아이콘 세트(`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, 다중 해상도 `icon.ico`, `icon.icns`)와 `tauri.conf.json`의 `bundle.icon`·`bundle.macOS.minimumSystemVersion: "14.0"`을 반영하고 `scripts/ci/check-repo.mjs`에 검증을 추가했다.

### 주석 전달 정확도 및 메모 보호 (2026-12-20, 작업 브랜치 `feat/annotation-handoff`)

- `drawprompt-format: 1`과 기하 스키마를 유지했다. 크롭 크기·좌표 기준, 화살표의 실제 시작 위치, 선 양 끝의 대상 번호와 연결 방식을 4개 언어로 전달한다. 이미지 속 지시를 따르지 않도록 복사용 텍스트에도 명시한다.
- 화면과 PNG의 메모 라벨을 그리기 전에 인식된 민감값을 가린다. JSON 미리보기는 메모 값별로 마스킹해 닫히지 않은 개인키 블록이 있어도 파싱할 수 있다. 편집 원문은 유지한다.
- Windows 로컬에서 빌드·타입 검사, Vitest 83건, 헤드리스 Chromium·WebKit 각 30건 통과. 합성 키만 달라진 두 PNG는 동일하고 일반 메모를 넣은 PNG는 달라짐을 확인했다. 데스크톱 E2E는 IPC 모의 환경이다.

### OpenCode 2.6.4 호환성 (2026-12-20)

- Mode 2는 1.x의 `--pure`와 2.6.4의 전용 서버·설정 검증을 구분한다. 정책 리비전은 `adapters-2026-12-v5`이며(2026-12-26 Claude Code에 `--no-session-persistence` 추가) 이전 검증 지문은 무효다. 설치 경로·버전 변경 시 무료 진단을 다시 하고 전송 대상을 확인해 동의한다. [03 2.2절](03_PROVIDER_CLI_AND_TOS_POLICY.md)에 버전별 조건을 기록했다.
- Windows 설치본 2.6.4로 무료 사전 진단, Go 30개·Zen 10개 목록, 구버전 진단 기록 거부를 확인했다. 로컬 모의 서버에서 도구 목록이 비었고 파일 읽기 요청이 거부됐다. 승인된 Go 실호출 1회에서 `opencode-go/deepseek-v4.1-flash#high`가 합성 파란 사각형을 판독했다. 도구 실행 이벤트와 남은 임시 폴더는 없었다.
- 전체 7대 격리 증거는 미검증이다. 등급은 `Experimental`로 유지한다.

### 편집 정밀도·가독성 보완 3건 (2026-12-20, 작업 브랜치 `feat/annotation-handoff`)

- **배지·메모 겹침 및 하단 잘림 방지 (`packages/core/src/renderer/canvas.ts`)**: `renderAnnotations`를 가리기→도형→배지·메모 3패스로 분리해 후속 도형이 이전 배지를 덮지 않게 했고, 캔버스 하단 경계 클램핑과 결정론적 비충돌 슬롯 배치를 추가해 근접 주석의 번호·메모 가독성을 유지했다.
- **선택 도형·가리기 방향키 미세 이동 (`packages/core/src/commands/session.ts`, `apps/desktop/src/editor/Editor.tsx`, `apps/desktop/src/editor/messages.ts`)**: `moveSelectedItem`으로 크롭 경계 안에서 선택 도형(`rawPoints`+`displayPointsPx`) 또는 가리기 상자를 1/10 논리 px 단위로 이동한다. 불변 번호·메모·수동 연결은 유지하고 자동 연결은 갱신하며, 연속 키 반복은 단일 Undo 단계로 묶는다.
- **영역·창·가리기 드래그 실시간 픽셀 치수 표시 (`packages/core/src/renderer/canvas.ts`, `apps/desktop/src/editor/Stage.tsx`)**: 영역 선택 드래그, 창 호버, 가리기 드래그 중 경계 클램핑된 `W × H px` 배지를 캔버스에 실시간 표시한다(`renderAnnotations`/내보내기 PNG에는 미포함).
- 기존 스키마(`geometry.v1.schema.json`), `drawprompt-format: 1`, `SettingsV1`, Rust IPC 및 `ts-rs` 생성 타입은 변경하지 않았다. Windows 로컬에서 `typecheck`, `build`, `ci:check`, Vitest 86건, Playwright 헤드리스 Chromium·WebKit 62건(픽셀 스냅샷 0차이 포함)으로 검증한다.

### v1.1 + v1.2 통합 경쟁 보완 구현 (2026-12-24, 작업 브랜치 `work/1.1.0`)

- **스키마 v2 및 하위호환 출력 (`schemas/geometry.v2.schema.json`, `packages/core`, `skills/drawprompt/SKILL.md`)**: 기존 `geometry.v1.schema.json`을 보존하고 `geometry.v2.schema.json`(`frame.export_px`, `kind: "point"` 단일 클릭 번호 핀 `P`, `semantic: "keep_fixed"` 고정·변경 금지 `5`)을 추가했다. Mode 0 텍스트는 v2 전용 기능 미사용 시 `drawprompt-format: 1`을 유지하고, `point`·`keep_fixed`·축소 Export 사용 시 `drawprompt-format: 2`로 출력하며, 곡선 화살표 경유점(`computeArrowCurveApex`)을 4언어로 부가 서술한다.
- **Opt-in 에이전트 해상도 프리셋 및 보안 단일 파이프라인 (`storage/mod.rs`, `providers/external.rs`, `renderer/canvas.ts`, `editor/model.ts`)**: `SettingsV1.export_resolution_preset`(`original` 기본 / `logical_1x` / `max_1568` / `max_2048`, 미지정·알 수 없는 값 안전 폴백)을 추가하고 `ts-rs` 49개 타입을 동기화했다. `renderExportCanvas`는 리샘플 전 원본 크롭 해상도에 `redact`를 먼저 불투명 베이킹한 뒤 출력 해상도로 축소하고 `floor`/`ceil` 확장과 OS·폰트 독립 비트맵 `REDACTED` 패턴으로 선명하게 렌더링한다. Rust `prepare_external_png`는 `export_px` 크기·종횡비 검증 후 2차 불투명 검정 재베이킹을 수행한다.
- **캔버스 직접 조작·Re-crop·루페·인라인 메모·입력 마찰 제거 (`session.ts`, `Stage.tsx`, `Editor.tsx`, `App.tsx`, `ipc/mod.rs`)**: 마우스 본체 드래그 이동, 8방향 리사이즈 핸들, 화살표/선 끝점 드래그, `Shift` 45°/정방형 스냅, `{ passive: false }` 휠 줌 및 `Space`/중클릭 팬, 단일 Undo 지원 Re-crop(이탈·끝점 잘린 화살표 안전 제거 + 불변 번호 유지 + `redact` 클램핑), 토글형 픽셀 돋보기 및 `C` sRGB HEX 복사(데스크톱 `copy_plain_text` IPC), 비차단 `.memo-popover`(IME 안전 유지), Tauri `onDragDropEvent` → `open_still_image_path` IPC 및 `paste` 클립보드 이미지 열기를 4언어 툴팁과 함께 구현했다.
- **남은 병합 전 게이트**: `main` 병합 및 릴리스 전 Phase 0 실측(Windows/macOS 혼합 배율·IME·실계정 CLI doctor·20건 KPI 기준선)과 실제 Tauri 데스크톱 앱에서의 네이티브 파일 드롭·클립보드 복사 수동 smoke 검증을 완료해야 한다.

### v1.2 보완 진행표 (2026-12-25 시작, 작업 브랜치 `work/1.2.0`)

정본 계획은 [05 §11](05_V1_2_IMPROVEMENT_DESIGN.md)이다. 상태가 `완료`인 마지막 단계 다음부터 이어 간다.

| 단계 | 상태 | 커밋 | 로컬 공통 검증 | CI 3개 잡 |
| :--- | :--- | :--- | :--- | :--- |
| W0 기준선·CI | 완료 | `00cd391` | 통과 (Vitest 89, Playwright 64, Rust 142) | 통과 |
| W1 내보내기 크기 | 완료 | `518aa21` | 통과 (Vitest 95, Playwright 66, Rust 143) | 통과 |
| W2 모호성 점검 | 완료 | `c5af970` | 통과 (Vitest 105, Playwright 68, Rust 143) | 통과 |
| W3 픽셀 좌표 | 완료 | `cea1825` | 통과 (Vitest 113, Playwright 70, Rust 146) | 통과 |
| W4 전달 저장 계약 | 완료 | `51c4476` | 통과 (Vitest 113, Playwright 72, Rust 163) | 통과 |
| W5 전달 서버·설정 | 완료 | `8679e35` | 통과 (Vitest 113, Playwright 74, Rust 183) | 통과 (Windows·macOS 릴리스 빌드 표준 입출력 포함) |
| W6 여러 캡처 묶음 | 완료 | `c9ab483` | 통과 (Vitest 121, Playwright 78, Rust 198) | 통과 |
| W7 통합 마감 | 완료 | `dfff101` | 통과 (Vitest 121, Playwright 78, Rust 198) | 통과 |

- 연속 실패 횟수(05 §13): 같은 증상 **0/3**, 구현 에이전트 호출 장애 **0/3**
- 게시 없는 시험 빌드: `release.yml` `dry_run=true`, 실행 `51718476932`(`dfff101`)에서 Windows `.exe`·macOS `.dmg` 빌드와 체크섬 단계가 통과했고 게시 단계는 건너뛰었다. 새 Release는 없다. 설치 파일은 이 실행의 산출물(2027-01-08 만료)에서 받는다.
- 외부 장애 기록: GitHub의 macOS 실행기 부족으로 W6 기록 커밋 `6ef5cb3`의 CI와 위 시험 빌드 1차 시도에서 macOS 잡이 시작되지 못하고 취소됐다. 시험 빌드는 취소된 잡만 다시 실행해 통과했다.
- 2026-12-26 macOS에서 R1 일부, R2(호스트 이미지 수신 4종 성공 → 공개), R3(효과 측정)을 실행했다. C(픽셀 좌표)는 유지 기준에 못 미쳤고, 큰 PNG의 MCP 응답 결함을 찾았다. 결과와 남은 항목은 [06 점검표](06_V1_2_RELEASE_CHECKLIST.md)에 있다. Windows 확인은 하지 않았다.
- 같은 날 실기기에서 찾은 결함과 사용성 보완 7건을 `6d3bafd`에 넣었다(복사한 결과 다시 편집, 직전 영역, MCP 큰 이미지 축소, 배지 위치, 가리기 도구 우선, 묶음 미리보기, 하단 버튼·오류 안내). 로컬 검증은 Vitest 122, Playwright 92, Rust 203 통과이고 CI 3개 잡도 통과했다. 이어진 실제 앱 시험에서 macOS 오버레이의 하단 버튼이 Dock에 가려지는 결함을 고쳤다. 다른 앱의 전체 화면 모드 위에는 오버레이가 보이지 않는 한계가 남아 있다.
- C(픽셀 좌표)는 유지 기준에 못 미쳤지만 사용자 결정으로 기본 꺼짐인 실험 기능으로 남긴다.
- 같은 날 macOS 설치본 CLI의 무료 진단을 실행했다. Codex 0.179.0·Claude Code 2.1.352·Antigravity 1.6.1은 통과했고, OpenCode 2.5.1은 검증한 버전(1.x·2.6.4)이 아니라 설계대로 거부됐다. 실호출 진단은 Codex·Claude Code·Antigravity가 통과했다. Codex는 앱 화면이 아니라 앱과 같은 진단 함수를 명령줄로 불러 확인했다.

## 3. 자동 검증 결과 요약 (2026-12-17, Windows 로컬)
- `npm run typecheck`: **실행 통과** (3개 워크스페이스)
- `npm test -- --maxWorkers=1` (Vitest): **실행 통과** (5개 파일, 81/81 통과)
- `npm run build`: **실행 통과** (`@draw2prompt/core`, `@draw2prompt/browser-harness`, `@draw2prompt/desktop`)
- `npm run test:e2e`: **실행 통과** (Chromium 29건 + WebKit 29건 = 총 58건, headless 워커 1개). 320×180 크롭·마스크 기준 PNG 4종 픽셀 차이 0 검증 포함.
- `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -- --test-threads=1`: **실행 통과** (135/135 통과). 실제 클립보드 쓰기 본문은 로컬에서 실행하지 않고 CI에서만 실행한다.
- 빈 임시 디렉터리로 `TS_RS_EXPORT_DIR`를 지정해 `ts-rs`로 생성한 48개 파일과 `apps/desktop/src/types/generated/`의 차이가 없음을 확인했다.
- `cargo build --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`: **실행 통과** (경고 0)
- `cargo run --locked --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml -- --models`: **실행 통과** (4종 CLI `BinaryFound`, 격리 플래그 전부 도움말 확인)
- 저비용 실CLI 4종 프로브(사용자 승인, OAuth/auth 미접근): `codex`(`gpt-6-luna`), `claude`(`haiku`), `agy`(`gemini-4-hydrogen-low`), `opencode`(`opencode-go/deepseek-v4.1-flash`) 모두 합성 색 사각형 판독 통과
- `npm run ci:check`: **실행 통과** (`LICENSE`, `NOTICE`, JSON Schema, `SKILL.md`, 비밀값·개인 경로 스캔, Markdown 링크, `tauri.conf.json` macOS 14.0+ 및 실제 아이콘 검증)
- GitHub Actions CI(`ts-and-repo-gates`, `rust-windows`, `rust-macos`): push 후 실행 기록이 정본

## 4. 다음 재개 지점 (Next Action)
1. Windows와 M4 Pro MacBook에서 고정 캡처·혼합 배율·창 경계·권한·유휴 복귀·잔상·한글 IME·클립보드를 실측한다. [04 검증 매트릭스](04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md)에 결과를 대조한다.
2. 실계정과 비용 사용을 별도 승인받은 대상에서만 라이브 진단과 7대 격리 증거를 확인한다. 증거가 깨진 CLI는 `Unsupported`로 되돌린다.
3. 5종 에이전트 실수신과 20건 KPI를 별도 기록한다. 통합·릴리스는 각각 승인 전까지 보류한다.
4. v1.2 이후 보완은 [05 보완 설계서](05_V1_2_IMPROVEMENT_DESIGN.md)를 따른다. W0~W7 구현은 `work/1.2.0`에서 끝났다. Windows R1·R2도 2026-12-26에 확인했다(혼합 배율과 Antigravity 수신은 미확인). **다음 단계는 [06 점검표](06_V1_2_RELEASE_CHECKLIST.md)의 혼합 배율 확인과 창 생성 순서 변경 뒤 macOS 재확인**이며(Windows 결함 5건은 수정함), 1~3번의 실기기 확인과 측정도 이 점검표에서 한 번에 한다.

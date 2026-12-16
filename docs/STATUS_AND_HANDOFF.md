# draw2prompt v1.0 작업 현황 및 중단·재개 가이드 (STATUS_AND_HANDOFF)

> 이 문서는 작업 중단(사용량 제한·세션 전환 등) 후 누락 없이 이어서 진행하기 위한 **단일 정본 진행 원장**입니다.
> 새 세션 시작 시 이 문서와 `git status -sb`, `git log -n 5 --oneline`을 확인하면 직전 완료 지점과 다음 작업을 바로 파악할 수 있습니다.

## 1. 현재 상태 요약
- **원격 저장소**: `https://github.com/bunnyloop7/draw2prompt` (Public)
- **현재 브랜치**: `feat/v1-implementation` (`origin/feat/v1-implementation` 추적)
- **현재 단계**: **1단계(코어 계약 + Rust 백엔드) 잠금 완료 → 2단계(UI 오버레이 페이지·설정 UI·Playwright) 진행 대기**, 이후 실기기(macOS M4 Pro)·실계정 검증 및 `main`/v1.0 릴리스 대기
- **로컬 환경 (2026-12-16 확인)**:
  - `git`: 2.40.1.windows.1 (`bunnyloop7`), `gh`: 2.100.0 (로그인 완료)
  - `node`: v24.18.0 / `npm`: 11.16.0
  - `rustc`: 1.100.1 / `cargo`: 1.100.1 (Visual Studio 2022 C++ Build Tools 연동 완료)

## 2. Slice별 완료 현황

### Slice 0 — 저장소 골격 + `packages/core` + 브라우저 프로토타입 (완료)
- [x] Git 초기화, 공개 GitHub 저장소 생성(`bunnyloop7/draw2prompt`), `LICENSE`(Apache-2.0)·`NOTICE`
- [x] `schemas/geometry.v1.schema.json` + Ajv 2020-12 strict 검증 및 문서 수식 일치(`2.21°`, `0.2416`)
- [x] `packages/core`: 물리 px 기하·분류(55픽스처)·국소 Sobel 에지 스냅(`altHeld` 제외)·`from_ids`/`to_ids` 연결·불변 번호·Undo/Redo·`event.code`/한글 IME 가드·`redact` 불투명 베이킹 렌더러·Mode 0 포맷터(`drawprompt-format: 1`, `ko`/`en`, 3프로파일, 5종 호스트, 스킬 토글 기본 OFF)·15종 다국어 오류 카탈로그
- [x] `apps/browser-harness`: 브라우저 단독 프로토타입

### Slice 1 — Tauri v2 데스크톱 + Windows/macOS 캡처 3모드 + 4K 바이너리 IPC (코드 구현·Windows 실측 완료)
- [x] `apps/desktop` Tauri v2 + React/TS + `ts-rs` Rust→TS 타입 자동 생성 (`apps/desktop/src/types/generated/`)
- [x] `platform/windows.rs`: GDI 커서 모니터 원샷 캡처 + DWM `DWMWA_EXTENDED_FRAME_BOUNDS` 창 경계 열거(실측 통과: 세로 모니터 `1080x1920`, `scale=1`, 17개 창, debug 빌드 `129ms`) + `GetClipboardSequenceNumber` + 프라이버시 마커 필터 + Windows `Job Object`(`KILL_ON_JOB_CLOSE`) 강제 종료 실측 통과
- [x] `platform/macos.rs`: `screencapture` 제거 → macOS 14+ `SCScreenshotManager` 인메모리 캡처(자기 창 제외 필터, `pointPixelScale` 배율, sRGB RGBA 변환), 권한 `SCREEN_PERMISSION_DENIED`/`SCREEN_PERMISSION_RESTART_REQUIRED` 분기, `NSPasteboard` `changeCount`·`TransientType` 기록·`ConcealedType` 거부, 오버레이 `alphaValue` 0/1 파킹, 전용 `PGID` 트리 종료(SIGTERM→SIGKILL→`ESRCH` 확인) (macOS는 CI 컴파일·테스트로만 검증, M4 Pro 실기기 검증 대기)
- [x] 4K 바이너리 IPC(`tauri::ipc::Response`) 및 커스텀 URI 스킴(`drawframe://`), 창별 Tauri capabilities(`main.json`, `overlay.json` — 오버레이 `fs`/`shell` 미부여), 상주 트레이 + 전역 단축키 충돌 시 기존 키 복원
- [ ] (실기기 확인 필요) M4 Pro MacBook 실기기에서 macOS 화면녹화 권한·Spaces·`ad-hoc 서명` 실행 확인
- [ ] (실기기 확인 필요) 4K 모니터에서 커스텀 스킴 vs `ipc::Response` 및 10분 유휴·절전 복귀 p95 지연 실측

### Slice 2 — 상세 에디터 + 국소 에지 스냅 + 단축키 + 임시 파일 수명주기 (완료)
- [x] `apps/desktop/src/App.tsx`: 캡처 3모드(사각/창/전체 + 마지막 선택 기억), 상세 에디터(메모·수동 `from`/`to` 연결·`0~100%` Sobel 에지 스냅 적용·`redact` 가리기·Undo/Redo), 클립보드/정지 이미지 파일 열기, 전역 단축키 설정 UI
- [x] `storage/mod.rs`: `settings.json` `schema_version` 검사(신버전 거부)·원자적 쓰기, 임시 PNG 최소 보관(최근 20건 또는 24시간, 재시작 유지), 5분 메모리 직전 결과 재복사

### Slice 3 — Mode 1 (BYOK/Ollama) + Mode 2 (구독 CLI 5종 Opt-in) (코드 구현·단위 검증 완료)
- [x] OS 키체인(`keyring`) API 키 격리 저장, 크롭+`redact` SDR sRGB PNG 재인코딩(EXIF·절대 경로 제거), 백그라운드 분석 + `CLIPBOARD_CONFLICT` 감지
- [x] Mode 1 어댑터 3종(`openai_compatible`/Ollama, `gemini`, `anthropic`) + 응답 잘림(`length`/`max_tokens`/`MAX_TOKENS`) 거부 + `[관측 정보]`(Mode 0 고정)/`[해석]` 분리
- [x] Mode 2 어댑터 표 5종: 도구 0·전역 설정/MCP/hooks 격리를 공식 옵션으로 보장할 수 없는 `codex`·`agy`·`opencode`·`kiro-cli`는 **`Unsupported`(실행 거부)**, `claude`만 **`Experimental`**(`-p --tools "" --strict-mcp-config --safe-mode --disable-slash-commands`, `stream-json` 이미지 블록 `stdin`, init 이벤트 도구·MCP 0개 확인). Windows npm `.cmd` shim은 실행하지 않고 `.exe` 또는 `node.exe`+엔트리로 직접 해석(`.ps1`/`.bat`만 있으면 거부), `model_id` 검증(`--model=<id>`), 환경변수 허용목록, Windows Job Object / macOS PGID 트리 종료 + 종료 확인, 3계층 게이트 + fingerprint 무효화, 무료 사전 진단, 승인형(2분·1회용 nonce) 라이브 `doctor`
- [ ] (사용자 계정 확인 필요) 실계정·실설치 CLI 5종에 대한 라이브 `doctor` 및 7대 격리 증거 실측

### Slice 4 — 번들 스킬 + CI + 배포 문서 (코드·CI 구성 완료 / 실계정 KPI·릴리스 승인 대기)
- [x] `skills/drawprompt/SKILL.md`, `skills/drawprompt/INSTALL_GUIDE.md`
- [x] `docs/INSTALL_AND_PERMISSIONS.md` (Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` Gatekeeper "그래도 열기"·권한 복구 안내)
- [x] `.github/workflows/ci.yml` (Ubuntu TS/CI 게이트 + Windows Rust + macOS Rust)
- [x] `scripts/ci/check-repo.mjs` 통과 (`LICENSE`, `NOTICE`, JSON Schema, `SKILL.md`, 비밀값 스캔, 개인 경로 스캔, Markdown 링크)
- [ ] (실사용 검증) 5종 에이전트 실수신 및 20건 KPI 비교 측정
- [ ] (사용자 승인 후) `main` 브랜치 통합 및 GitHub v1.0 릴리스 아티팩트 게시

### 1단계 백엔드 잠금 (2026-12-17)
- **core**: 스냅 적용/해제 Undo·Redo(`snapApplied`/`snapDisabled`, `rawPoints` 불변), `formatMode0Output` `executionPolicy`(`confirm_first` 기본/`fast_proceed`, 4언어)·`purpose: "external"`(임시 PNG 자리표시자·`[참고 이미지]`·로컬 경로·스킬 접두어 제외), 내부 단축키(`event.code`·IME 가드·사용자 재정의 검증), `ErrorCode` Rust↔생성 TS↔카탈로그 1:1 테스트(`packages/core/tests/contracts.test.ts`)
- **설정**: `SettingsV1`에 `execution_policy`·`internal_shortcuts`·Mode 2 `cli_states` 추가, 신버전 거부·구버전 백업 후 이관·손상 파일 백업 후 기본값·원자적 쓰기, 검증 필드는 Rust 소유(`save_settings`로 덮어쓰기 불가)
- **오버레이·수명주기**: 프리워밍 `overlay`(Windows DWM cloak / macOS alpha 0 파킹, 클릭 통과) → 커서 모니터 배치 → 프레임 디코드·합성 보고 후에만 표시, 1.5초 미준비 시 오버레이 재생성 + `main` 편집기로 전환, 숨김 시 cloak 먼저(잔상 방지), `E` 편집기 인계, `Esc` 후 5분 세션 재열기·재복사, 단일 인스턴스, `launch_on_startup` OS 연동(OS 상태 우선), 수동 업데이트 확인(GitHub Releases 조회만, 다운로드 없음)
- **이미지·클립보드**: EXIF 회전, APNG/애니 WebP 첫 프레임, 50MB·8K(7680×4320) 상한, Windows `CF_DIBV5`+`PNG` + 클립보드 기록/클라우드 제외 마커
- **Mode 1/2 외부 전송**: 외부 텍스트 Rust 재정화 후 잔존 시 차단, 외부 PNG는 `crop_px` 크기 검증 + `redact` 불투명 + 메타데이터 없는 재인코딩, 경로 치환은 최종 클립보드에서만(WSL 포함), `video_image_tool`은 순수 자연어 / 그 외는 `[관측 정보]` + `[해석]`, 진행 이벤트(1초 경과)·세대 폐기·취소 시 프로세스 트리 종료·외부 전송 미리보기·`CLIPBOARD_CONFLICT` 결과 보존
- **IPC 창 정책**: 설정·키·진단·doctor·동의·자동 시작·업데이트는 `main` 전용, 오버레이 수명주기 보고는 `overlay` 전용(`overlay` capability에 `fs`/`shell` 없음)
- **IPC 변경**: 추가 — `get_session_state`, `reopen_recent_session`, `get_recent_session_summary`, `overlay_attach`, `overlay_report_ready`, `overlay_report_cleared`, `get_overlay_status`, `overlay_open_editor`, `take_editor_handoff`, `update_mode1_config`, `update_mode2_config`, `clear_mode1_api_key`, `diagnose_mode1_fast`, `request_doctor_approval`, `run_doctor_live`, `record_provider_consent`, `get_backend_gate_status`, `set_launch_on_startup`, `check_for_updates`, `get_startup_report`, `start_background_analysis`, `cancel_analysis`, `copy_analysis_result`, `preview_external_payload`, `preview_external_png` / 변경 — `cancel_current_session(editorStateJson?)` / 제거 — `record_user_consent_timestamp`(→ `record_provider_consent`). `tauriApi.ts`는 생성 타입(`src/types/generated/`, 44개) 기반으로 전환
- **Mode 2 실환경 무료 진단 (2026-12-17, Windows 로컬, 모델 호출 없음)**: `cargo run --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml` — 5종 모두 실제 실행 파일 확인(`codex-cli 0.178.0`, Claude Code `2.1.345`, `agy 1.5.31`, `opencode 1.19.6`, `kiro-cli 3.11.0`). `opencode`는 npm `.cmd` shim을 실행하지 않고 패키지 내부 `opencode.exe`로 직접 해석. 설치된 Claude Code `--help`에 앱이 넘기는 격리 플래그 7개(`--input-format`, `--output-format`, `--verbose`, `--tools`, `--strict-mcp-config`, `--safe-mode`, `--disable-slash-commands`)가 모두 표시됨. 실제 모델 호출(라이브 `doctor`)로 도구·MCP 0개와 이미지 수신을 확인하는 단계는 사용량이 들므로 별도 승인 대상
- **환경 제한(미검증)**: macOS 실기기 동작(권한 대화상자·Spaces·스로틀링), 실계정 CLI 라이브 `doctor`·7대 격리 증거, 실제 클립보드 쓰기 테스트(로컬은 사용자 클립보드 보호로 생략, CI `CI` 환경에서만 실행), 오버레이 페이지 UI 연결(2단계)

## 3. 자동 검증 결과 요약 (2026-12-17, Windows 로컬)
- `npm run typecheck`: **실행 통과** (3개 워크스페이스)
- `npm test` (Vitest): **실행 통과** (5개 파일, 79/79 통과)
- `npm run build`: **실행 통과** (`@draw2prompt/core`, `@draw2prompt/browser-harness`, `@draw2prompt/desktop`)
- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`: **실행 통과** (101/101 통과, 클립보드 쓰기 테스트는 로컬에서 생략·CI 전용)
- `cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml`: **실행 통과** (경고 0)
- `npm run ci:check`: **실행 통과**
- GitHub Actions CI(`ts-and-repo-gates`, `rust-windows`, `rust-macos`): push 후 실행 기록이 정본

## 4. 다음 재개 지점 (Next Action)
1. 2단계: 오버레이 페이지(`overlay_attach` → `draw2prompt://overlay-prepare` 처리 → `overlay_report_ready`), Mode 1/2 설정·진단·doctor 승인·동의 UI, 진행 표시·`CLIPBOARD_CONFLICT` 재복사 UI, Playwright 시나리오.
2. M4 Pro MacBook에서 저장소 clone 후 `cargo test` 및 macOS 캡처·화면녹화 권한 실기기 확인.
3. 실사용 환경에서 `npm run dev:desktop`으로 5종 에이전트 연동·KPI 확인 후 승인 시 `main` 통합 및 v1.0 태그/릴리스 진행.

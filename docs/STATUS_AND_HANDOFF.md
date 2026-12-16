# draw2prompt v1.0 작업 현황 및 중단·재개 가이드 (STATUS_AND_HANDOFF)

> 이 문서는 작업 중단(사용량 제한·세션 전환 등) 후 누락 없이 이어서 진행하기 위한 **단일 정본 진행 원장**입니다.
> 새 세션 시작 시 이 문서와 `git status -sb`, `git log -n 5 --oneline`을 확인하면 직전 완료 지점과 다음 작업을 바로 파악할 수 있습니다.

## 1. 현재 상태 요약
- **원격 저장소**: `https://github.com/bunnyloop7/draw2prompt` (Public)
- **현재 브랜치**: `feat/v1-implementation` (`origin/feat/v1-implementation` 추적)
- **현재 단계**: **v1.0 전체 코드베이스(Slice 0~4) 구현·Windows 자동 검증 완료 → 실기기(macOS M4 Pro)·실계정(CLI 5종·KPI) 검증 및 `main`/v1.0 릴리스 대기**
- **로컬 환경 (2026-12-16)**:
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
- [x] `platform/macos.rs`: macOS 14+ 캡처 브리지 + 전용 `PGID` 프로세스 트리 종료(macOS CI 컴파일 검증 대상, M4 Pro 실기기 검증 대기)
- [x] 4K 바이너리 IPC(`tauri::ipc::Response`) 및 커스텀 URI 스킴(`drawframe://`), 창별 Tauri capabilities(`main.json`, `overlay.json` — 오버레이 `fs`/`shell` 미부여), 상주 트레이 + 전역 단축키 충돌 시 기존 키 복원
- [ ] (실기기 확인 필요) M4 Pro MacBook 실기기에서 macOS 화면녹화 권한·Spaces·`ad-hoc 서명` 실행 확인
- [ ] (실기기 확인 필요) 4K 모니터에서 커스텀 스킴 vs `ipc::Response` 및 10분 유휴·절전 복귀 p95 지연 실측

### Slice 2 — 상세 에디터 + 국소 에지 스냅 + 단축키 + 임시 파일 수명주기 (완료)
- [x] `apps/desktop/src/App.tsx`: 캡처 3모드(사각/창/전체 + 마지막 선택 기억), 상세 에디터(메모·수동 `from`/`to` 연결·`0~100%` Sobel 에지 스냅 적용·`redact` 가리기·Undo/Redo), 클립보드/정지 이미지 파일 열기, 전역 단축키 설정 UI
- [x] `storage/mod.rs`: `settings.json` `schema_version` 검사(신버전 거부)·원자적 쓰기, 임시 PNG 최소 보관(최근 20건 또는 24시간, 재시작 유지), 5분 메모리 직전 결과 재복사

### Slice 3 — Mode 1 (BYOK/Ollama) + Mode 2 (구독 CLI 5종 Opt-in) (코드 구현·단위 검증 완료)
- [x] OS 키체인(`keyring`) API 키 격리 저장, 크롭+`redact` SDR sRGB PNG 재인코딩(EXIF·절대 경로 제거), 백그라운드 분석 + `CLIPBOARD_CONFLICT` 감지
- [x] Mode 1 어댑터 3종(`openai_compatible`/Ollama, `gemini`, `anthropic`) + 응답 잘림(`length`/`max_tokens`/`MAX_TOKENS`) 거부 + `[관측 정보]`(Mode 0 고정)/`[해석]` 분리
- [x] Mode 2 내장 어댑터 5종(`codex`, `claude`, `agy`, `opencode`, `kiro`) + Windows `.cmd`/`.ps1` shim 실행 금지 + `model_id` 플래그 주입 차단 + `stdin` 프롬프트 + 빈 임시 작업 디렉터리 격리 + 3계층 검증(`adapter_support` / `connection_status` / `user_consent`) + 무료 사전 진단(`diagnose-fast`) + 연결·검증·동의 후 기본 `Enter` 백엔드 선택 게이트
- [ ] (사용자 계정 확인 필요) 실계정·실설치 CLI 5종에 대한 라이브 `doctor` 및 7대 격리 증거 실측

### Slice 4 — 번들 스킬 + CI + 배포 문서 (코드·CI 구성 완료 / 실계정 KPI·릴리스 승인 대기)
- [x] `skills/drawprompt/SKILL.md`, `skills/drawprompt/INSTALL_GUIDE.md`
- [x] `docs/INSTALL_AND_PERMISSIONS.md` (Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` Gatekeeper "그래도 열기"·권한 복구 안내)
- [x] `.github/workflows/ci.yml` (Ubuntu TS/CI 게이트 + Windows Rust + macOS Rust)
- [x] `scripts/ci/check-repo.mjs` 통과 (`LICENSE`, `NOTICE`, JSON Schema, `SKILL.md`, 비밀값 스캔, 개인 경로 스캔, Markdown 링크)
- [ ] (실사용 검증) 5종 에이전트 실수신 및 20건 KPI 비교 측정
- [ ] (사용자 승인 후) `main` 브랜치 통합 및 GitHub v1.0 릴리스 아티팩트 게시

## 3. 자동 검증 결과 요약 (2026-12-16)
- `npm run typecheck`: **실행 통과** (3개 워크스페이스)
- `npm test` (Vitest): **실행 통과** (4개 파일, 67/67 통과)
- `npm run build`: **실행 통과** (`@draw2prompt/core`, `@draw2prompt/browser-harness`, `@draw2prompt/desktop`)
- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`: **실행 통과** (30/30 통과, Windows GDI/DWM 실캡처 129ms + Job Object 종료 포함)
- `cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml`: **실행 통과** (`draw2prompt.exe` 링크 완료)
- `npm run ci:check`: **실행 통과**

## 4. 다음 재개 지점 (Next Action)
1. GitHub Actions CI(`.github/workflows/ci.yml`)에서 Ubuntu + Windows + macOS 3개 잡 통과 여부 확인.
2. M4 Pro MacBook에서 저장소 clone 후 `cargo test` 및 macOS 캡처·화면녹화 권한 실기기 확인.
3. 실사용 환경에서 `npm run dev:desktop`으로 5종 에이전트 연동·KPI 확인 후 승인 시 `main` 통합 및 v1.0 태그/릴리스 진행.

# draw2prompt v1.0 작업 현황 및 중단·재개 가이드 (STATUS_AND_HANDOFF)

> 이 문서는 작업 중단(사용량 제한·세션 전환 등) 후 누락 없이 이어서 진행하기 위한 **단일 정본 진행 원장**입니다.
> 새 세션 시작 시 이 문서와 `git status -sb`, `git log -n 5 --oneline`을 확인하면 직전 완료 지점과 다음 작업을 바로 이어갈 수 있습니다.

## 1. 현재 상태 요약
- **현재 브랜치**: `feat/v1-implementation` (원격 remote 미설정)
- **현재 단계**: **Slice 0 코드·단위 테스트·브라우저 프로토타입·번들 스킬 구현 완료 → Slice 1(Tauri v2 Rust) 진입 대기**
- **로컬 환경 확인 (2026-12-16)**:
  - `git`: 2.40.1.windows.1 (`user.name=bunnyloop7`)
  - `node`: v24.18.0 / `npm`: 11.16.0
  - `rustc` / `cargo`: **미설치** → **Slice 1(Tauri v2 데스크톱 빌드·Win/macOS 캡처·IPC 실측) 착수 전 `rustup` + Visual Studio C++ Build Tools 설치 필요**
  - macOS 실기기: M4 Pro MacBook 보유 (Apple Developer ID 없음 → v1.0은 `ad-hoc 서명·미공증` 배포 기준)

## 2. 확정된 핵심 제품·아키텍처 결정 (변경 금지 기준선)
1. Windows + macOS 동시 지원, 완성 시 **v1.0**으로 GitHub 공개(`https://github.com/bunnyloop7/draw2prompt`).
2. 라이선스: **Apache-2.0 단독** + `NOTICE`(`https://github.com/bunnyloop7`).
3. 캡처 3모드(**사각 영역 드래그[최초 기본]** / **창 영역 호버 크롭** / **화면 전체**) + 마지막 선택 기억, 커서 모니터 1대 불투명 고정 창.
4. 수동 사각형 가리기(`redact`) v1.0 포함(내보내기 PNG 픽셀에 불투명 베이킹).
5. 백엔드: 미연결 시 **Mode 0 기본**, Mode 1(BYOK/Ollama) 및 Mode 2(구독 CLI 5종: Codex, Claude Code, Antigravity, OpenCode, Kiro)는 `adapter_support` + `connection_status` + `user_consent` 충족 후에만 기본 `Enter` 선택 가능. 외부 사유로 검증 실패한 개별 CLI는 `Unsupported` 처리하되 v1.0 공개 비차단.
6. 바로 진행 모드에서도 대상·행동이 모호하거나 충돌하면 반드시 확인.

## 3. Slice별 마스터 체크리스트

### Slice 0 — 저장소 골격 + `packages/core` + 브라우저 캔버스 프로토타입
- [x] Git 초기화(`feat/v1-implementation`) 및 `.gitignore` 생성
- [x] 1·2차 감사 및 2회 최종 재검토 반영한 설계 문서 5종 최종 확정 (`README.md`, `docs/01~04`)
- [x] `LICENSE` (Apache-2.0 공식 원문) 및 `NOTICE` (`bunnyloop7`) 생성
- [x] npm 워크스페이스 및 TypeScript/Vitest/Vite 설정 (`package.json`, `tsconfig.base.json`, `vitest.config.ts`)
- [x] `schemas/geometry.v1.schema.json` 정본 및 Ajv 2020-12 strict 검증 테스트
- [x] `packages/core` 구현 및 단위 테스트 통과:
  - [x] `geometry/math.ts`: 물리 px 각도·8방위·`cw`/`ccw`·대각선 `length_ratio`·`bbox [x,y,w,h]`·3×3 구도·RDP(≤64점)
  - [x] `geometry/classify.ts`: 열린 경로(자동 화살표), 직선·사각형·원·닫힌 라쏘 판별, `rawPoints` 보존, `rebuildPointsForKind`
  - [x] `geometry/edgeSnap.ts`: 드래그 종료 후 국소 Sobel 에지 스냅 (`altHeld` 구간 제외, Slice 2 선행 구현·검증)
  - [x] `geometry/links.ts`: `from_ids`/`to_ids` 면적 최소 12 논리 px 자동 연결 + 삭제 시 dangling link 정리
  - [x] `geometry/export.ts`: `GeometryDocumentV1` 내보내기 및 참조 무결성 검증
  - [x] `commands/session.ts`: UI 명령 레지스트리, 불변 번호 배지, Undo/Redo(100단계), `redact` 박스, 캔버스/편집 모드·`event.code`·IME 가드(`isComposing || keyCode === 229`)
  - [x] `renderer/canvas.ts`: 단일 정본 렌더러 (`redact` 불투명 베이킹 우선 + 적응형 선 두께 + 화살표 + 불변 배지 + 메모 라벨 + `convertToBlob({ type: "image/png" })`)
  - [x] `prompt/mode0.ts`: Mode 0 포맷터 (`drawprompt-format: 1`, `ko`/`en`, 3프로파일, 5종 호스트, 스킬 토글 기본 OFF, WSL 경로 변환, 민감정보 마스킹)
  - [x] `errors/catalog.ts`: 다국어(`ko`/`en`) 15종 `ErrorCode` 카탈로그
- [x] `apps/browser-harness`: 브라우저 단독 캔버스 프로토타입 (데모 씬·이미지 열기·붙여넣기·사각/전체 크롭·전 도구·즉시 전환 칩·메모·수동 대상 연결·`redact`·Undo/Redo·Mode 0 복사·PNG 저장)
- [x] `skills/drawprompt/SKILL.md` 및 `INSTALL_GUIDE.md` 선행 작성 + `scripts/ci/check-repo.mjs` CI 게이트 통과
- [x] 자동 검증 실행 통과 (`npm run typecheck`, `npm test` 67/67, `npm run build`, `npm run ci:check`)
- [ ] (선택·후속) Playwright headless Chromium/WebKit 렌더 스냅샷 테스트 추가
- [ ] (사용자 직접 체험) 브라우저 프로토타입(`npm run dev:harness`)으로 실제 과제 10건 비교 검증

### Slice 1 — Windows + macOS Tauri v2 캡처·3모드·IPC 실측 (선행 조건: Rust toolchain 설치)
- [ ] Windows PC에 `rustup` (`rustc`/`cargo`) + Visual Studio C++ Build Tools 설치 확인
- [ ] Tauri v2 데스크톱 앱(`apps/desktop`) 초기화 및 `ts-rs` Rust→TS 타입 동기화
- [ ] `settings.json` `schema_version`·원자적 쓰기, 상주 트레이·단일 인스턴스·기본 전역 단축키(`Ctrl+Shift+Alt+D` / `Cmd+Shift+Opt+D`)
- [ ] 오버레이 1창 프리워밍 + 숨김 창 스로틀링 대응(데이터 준비/합성 분리·DWM cloak 또는 투명도 0·타임아웃/재생성·잔상 0프레임)
- [ ] Windows(GDI/DWM) + macOS(`SCScreenshotManager` 14.0+/권한 상태 머신) 캡처 3모드 + 마지막 선택 기억
- [ ] 4K RGBA 전달 경로 실측 비교(커스텀 비동기 스킴 vs `tauri::ipc::Response`), SDR sRGB PNG 내보내기, 클립보드 쓰기·직전 결과 재복사(5분)
- [ ] Windows 11 + M4 Pro MacBook 실기기 검증 기록

### Slice 2 — 상세 에디터 + 국소 에지 스냅 UI 연동 + 단축키·임시 파일
- [ ] 상세 에디터(`E`), 클립보드/정지 이미지 열기(시퀀스·프라이버시 마커·EXIF 회전), `edgeSnap.ts` 슬라이더 UI 연동, 단축키 충돌 처리, 임시 파일 24시간/20건 보관

### Slice 3 — Mode 1 (BYOK/Ollama) + Mode 2 (구독 CLI 5종 Opt-in)
- [ ] Rust `providers`, OS 키체인, 크롭+`redact` 전용 재인코딩(외부 픽셀·EXIF·절대 경로 제거), 백그라운드 분석 + `CLIPBOARD_CONFLICT`
- [ ] Mode 1 어댑터 3종 + Mode 2 내장 어댑터 5종(7대 격리 증거·도구 0개·`.cmd`/`.ps1` shim 금지·`model_id` 검증·Job Object/PGID)
- [ ] 3계층 검증(`adapter_support`/`connection_status`/`user_consent`) + 무료/실호출 `doctor` + 연결 후 기본 `Enter` 선택 UX

### Slice 4 — `drawprompt` 번들 스킬 실수신 + v1.0 통합 검증 및 GitHub 공개
- [ ] 5종 에이전트 실제 이미지 읽기(권한 확인 횟수 기록) + 20건 KPI 비교 측정
- [ ] Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` 배포 빌드 + 설치·Gatekeeper(macOS 15+ "그래도 열기")·권한 문서
- [ ] 공개 품질 CI 게이트 전 항목 통과 후 `https://github.com/bunnyloop7/draw2prompt` v1.0 공개

## 4. 완료 커밋 및 검증 기록
| 일자 | 커밋 SHA | 범위 | 검증 결과 |
| :--- | :--- | :--- | :--- |
| 2026-12-16 | `c341871` | 설계 문서 5종 v1.0 확정, `LICENSE`, `NOTICE`, `.gitignore`, `STATUS_AND_HANDOFF.md` | 정적 확인 완료 |
| 2026-12-16 | (Slice 0 커밋 참조: `git log -n 2`) | 워크스페이스, `geometry.v1.schema.json`, `packages/core`(기하·Sobel·세션·렌더러·Mode 0·오류), `apps/browser-harness`, `skills/drawprompt`, `scripts/ci/check-repo.mjs` | `typecheck` 통과, Vitest 67/67 통과, `build` 통과, `ci:check` 통과 |

## 5. 다음 재개 지점 (Next Action)
1. **브라우저 프로토타입 확인(선택)**: 루트에서 `npm run dev:harness` 실행 후 데모 씬 또는 실제 이미지로 사각 크롭·자동 화살표/라쏘·`R` 가리기·메모·Mode 0 복사 체감 확인.
2. **Slice 1 진입 전 필수 환경 준비**: Windows PC에 Rust toolchain(`rustup`, MSVC Build Tools) 설치 후 새 세션 또는 이어진 대화에서 `rustc --version && cargo --version` 확인 뒤 `apps/desktop` Tauri v2 초기화 및 캡처·4K IPC 실측 착수.
3. **세션 재개 시 안내**: 다음 세션에서 `"docs/STATUS_AND_HANDOFF.md 읽고 Slice 1 이어서 진행해 줘"`라고 지시하면 누락 없이 재개됩니다.

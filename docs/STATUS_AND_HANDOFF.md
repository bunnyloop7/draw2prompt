# draw2prompt v1.0 작업 현황 및 중단·재개 가이드 (STATUS_AND_HANDOFF)

> 이 문서는 작업 중단(사용량 제한·세션 전환 등) 후 누락 없이 이어서 진행하기 위한 **단일 정본 진행 원장**입니다.
> 새 세션 시작 시 이 문서와 `git status -sb` / `git log -n 5 --oneline`만 확인하면 직전 완료 지점과 다음 작업을 바로 파악할 수 있습니다.

## 1. 현재 상태 요약
- **현재 브랜치**: `feat/v1-implementation`
- **현재 단계**: Slice 0 진행 중 (설계 문서 v1.0 최종 확정 완료 → 워크스페이스·`packages/core` 구현 착수)
- **로컬 환경 확인 (2026-12-16)**:
  - `git`: 2.40.1.windows.1 (`user.name=bunnyloop7`)
  - `node`: v24.18.0 / `npm`: 11.16.0 (사용 가능)
  - `rustc` / `cargo`: **미설치** (Slice 0 순수 TS/브라우저 구현·테스트에는 영향 없음. **Slice 1 Tauri v2 Rust 빌드 착수 전 `rustup` + MSVC Build Tools 설치 필요**)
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
- [ ] npm 워크스페이스 및 TypeScript/Vitest 설정 (`package.json`, `tsconfig.base.json`)
- [ ] `schemas/geometry.v1.schema.json` 정본 및 유효성 검증 테스트
- [ ] `packages/core` 구현:
  - [ ] `geometry`: 물리 px 각도·8방위·`cw`/`ccw`·대각선 `length_ratio`·`bbox`·3×3 구도·RDP 단순화
  - [ ] `geometry`: 열린 경로(자동 화살표), 직선·사각형·원·닫힌 라쏘 판별, `raw_points` 보존, `from_ids`/`to_ids` 자동·수동 연결, `redact`
  - [ ] `commands`: UI 명령 레지스트리, 불변 번호 배지, Undo/Redo 이력 스택, 캔버스/편집 입력 모드 & IME/단축키 유틸
  - [ ] `renderer`: 화면/OffscreenCanvas 단일 정본 렌더러 (주석 + 메모 라벨 + `redact` 불투명 마스킹)
  - [ ] `prompt`: Mode 0 포맷터 (`drawprompt-format: 1`, `ko`/`en`, 로컬 코딩/GUI·채팅 VLM/영상 툴 프로파일, 스킬 토글 기본 OFF)
  - [ ] `errors`: 다국어(`ko`/`en`) 오류 코드·문구 카탈로그 초안
- [ ] `apps/browser-harness`: 브라우저 단독 캔버스 프로토타입 (정지 이미지 로드, 사각/전체 크롭, 전 도구·칩·메모·`redact`·Undo/Redo·Mode 0 복사)
- [ ] `scripts/ci`: 비밀값 스캔·라이선스/NOTICE 검사·문서 링크 검사 스크립트
- [ ] 검증 통과: Vitest(픽스처 50건+ 및 스키마 예시 검증) + 빌드 + 무창 스냅샷 검증
- [ ] Slice 0 완료 커밋 생성

### Slice 1 — Windows + macOS Tauri v2 캡처·3모드·IPC 실측 (선행 조건: Rust toolchain 설치)
- [ ] Rust(`rustup`) + Tauri v2 워크스페이스(`apps/desktop`) 초기화 및 `ts-rs` 동기화
- [ ] `settings.json` `schema_version`·원자적 쓰기, 상주 트레이·단일 인스턴스·전역 단축키
- [ ] 오버레이 1창 프리워밍 + 숨김 창 스로틀링 대응 + 잔상 0프레임
- [ ] Windows(GDI/DWM) + macOS(`SCScreenshotManager` 14.0+/권한 상태 머신) 캡처 3모드 + 마지막 선택 기억
- [ ] 4K RGBA 전달 경로 실측 비교(커스텀 스킴 vs `ipc::Response`) 및 클립보드 쓰기·재복사(5분)
- [ ] Windows 11 + M4 Pro MacBook 실기기 검증 기록

### Slice 2 — 상세 에디터 + 국소 에지 스냅 + 단축키·임시 파일
- [ ] 상세 에디터(`E`), 클립보드/정지 이미지 열기, 국소 Sobel 에지 스냅(`alt_held`), 단축키 충돌 처리, 임시 파일 24시간/20건 보관

### Slice 3 — Mode 1 (BYOK/Ollama) + Mode 2 (구독 CLI 5종 Opt-in)
- [ ] Rust `providers`, OS 키체인, 크롭+`redact` 전용 재인코딩, 백그라운드 분석 + `CLIPBOARD_CONFLICT`
- [ ] Mode 1 어댑터 3종 + Mode 2 내장 어댑터 5종(7대 격리 증거·도구 0개·shim 금지·Job Object/PGID)
- [ ] 3계층 검증(`adapter_support`/`connection_status`/`user_consent`) + 무료/실호출 `doctor` + 연결 후 기본 `Enter` 선택 UX

### Slice 4 — `drawprompt` 번들 스킬 + v1.0 통합 검증 및 GitHub 공개
- [ ] `skills/drawprompt/SKILL.md` 및 5종 에이전트 수동 설치 안내
- [ ] 5종 에이전트 실수신 검증 + 20건 KPI 측정
- [ ] Win 미서명 / macOS `ad-hoc 서명·미공증` 배포 빌드 + 설치/권한 문서 + 공개 CI 게이트 통과

## 4. 완료 커밋 및 검증 기록
| 시각 | 커밋 SHA | 범위 | 검증 결과 |
| :--- | :--- | :--- | :--- |
| (대기) | - | docs + LICENSE/NOTICE 초기 커밋 예정 | 정적 확인 완료 |

## 5. 다음 재개 지점 (Next Action)
- **즉시 다음 작업**: 설계 문서·`LICENSE`·`NOTICE` 초기 체크포인트 커밋 후, Slice 0 npm 워크스페이스 + `schemas/geometry.v1.schema.json` + `packages/core` 구현 및 Vitest 검증.

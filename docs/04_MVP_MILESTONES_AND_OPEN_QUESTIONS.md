# 04. v1.0 Implementation Slices, Staged Gates & Decided Ledger

## 1. 구현 전략: v1.0 완성 공개 + 내부 수직 조각 순차 검증

외부 공개는 핵심 기능이 완성된 **v1.0**에 한 번에 진행하되, 내부 개발은 단계별 진입·통과 조건이 명확히 분리된 **Slice 0~4** 순서로 수행한다. 중단·재개 상태는 [docs/STATUS_AND_HANDOFF.md](STATUS_AND_HANDOFF.md)를 단일 정본으로 관리한다.

### Slice 0. 저장소 골격 + `packages/core` 브라우저 캔버스 프로토타입
- Git 초기화, `LICENSE`(Apache-2.0)·`NOTICE`(`https://github.com/bunnyloop7`), npm 워크스페이스(`schemas/`, `packages/core`, `apps/browser-harness`, `skills/drawprompt`, `scripts/ci`) 및 기본 CI 게이트
- `schemas/geometry.v1.schema.json` 정본 및 문서 예시 일치 검증
- `packages/core` 구현:
  - 물리 px 기준 각도(`0°` 오른쪽·시계방향)·8방위·회전 방향(`cw`/`ccw`)·대각선 길이 비율·`bbox [x,y,w,h]`·3×3 구도
  - `semantic`/`semantic_source`, `from_ids`/`to_ids`(면적 최소, 12 논리 px)/`target_source` + 수동 연결 교정, `redact` 불투명 가리기
  - 자동 화살표·사각형·원·닫힌 라쏘 판별 + 즉시 전환 칩(`Tab`), 불변 번호, Undo/Redo, 캔버스/편집 모드 분리, `event.code`, 한글 IME `Enter` 방어
  - 단일 정본 렌더러(주석 + 메모 라벨 + `redact` 베이킹) 및 Mode 0 포맷터(`drawprompt-format: 1`, `en` 기본·`zh`·`ja`·`ko`, 3프로파일, 스킬 토글 기본 OFF)
- `apps/browser-harness` 브라우저 단독 캔버스 프로토타입 (정지 이미지 로드 + 사각/전체 영역 시뮬레이션 + 전체 주석·복사)
- **통과 기준**은 Vitest 픽스처 50건 이상, 문서 JSON 예시 스키마, Playwright headless Chromium과 WebKit 양쪽의 렌더 스냅샷 및 실제 과제 10건 조기 비교 검증(`이미지만 / 이미지+텍스트 / 텍스트만`)이다. 자동 검사와 실사용 검증 결과는 따로 기록한다.

### Slice 1. Windows + macOS 캡처·3모드·IPC 실측 (핵심 OS 검증)
- Tauri v2 데스크톱 앱 초기화(`apps/desktop`, Rust toolchain 필요), `ts-rs` Rust→TS 타입 동기화, `settings.json` `schema_version`·원자적 쓰기, 상주 트레이·단일 인스턴스·기본 전역 단축키
- 오버레이 1창 프리워밍 + 숨김 창 스로틀링 대응(데이터 준비/합성 분리, DWM cloak 또는 투명도 0, 타임아웃·재생성, 잔상 0프레임)
- **캡처 3모드(사각 영역[초기 기본] / 창 영역 호버 크롭 / 화면 전체) + 마지막 선택 기억** (Windows GDI/DWM, macOS `SCScreenshotManager` 14.0+ 및 권한 상태 머신)
- 4K RGBA 전달 경로 실측 비교(커스텀 비동기 스킴 vs `tauri::ipc::Response`), SDR sRGB PNG 내보내기, 클립보드 쓰기(`CF_DIBV5`+`PNG` / `PNG`·`TIFF`) 및 직전 결과 메모리 재복사(5분)
- **통과 기준**: 2절 표에서 최초 필수 단계가 `Slice 1`인 항목 전수 실측 통과.

### Slice 2. 상세 에디터 + 국소 에지 스냅 + 단축키·임시 파일 관리
- 오버레이(`E`) → 상세 에디터 창(도형 선택·수정·삭제, 메모·`from_ids`/`to_ids` 수동 연결 교정, 에지 스냅 슬라이더, 프롬프트 실시간 미리보기)
- 클립보드 이미지 열기(시퀀스 괄호 검증 + 프라이버시 마커 존중) 및 정지 이미지 파일 열기(해상도/메모리 상한·EXIF 회전·애니메이션 첫 프레임)
- 국소 Sobel 에지 스냅(드래그 종료 후 닫힌 라쏘 적용, `50%` 기본, `alt_held` 구간 제외)
- 전역·내부 단축키 설정(실제 등록 기반 충돌 처리), 앱 전용 임시 파일 최소 보관 기간(최근 20건/24시간, 재시작 시 유지) 및 용량 상한 정리
- **통과 기준**: 2절 표에서 최초 필수 단계가 `Slice 2`인 항목 전수 통과.

### Slice 3. Mode 1 (BYOK API / Ollama) + Mode 2 (구독 CLI 5종 Opt-in)
- Rust `providers`, OS 키체인, 크롭+`redact` 전용 재인코딩(외부 픽셀·EXIF·절대 경로 제거), 외부 전송 미리보기·재동의, 분석 중 오버레이 닫기·백그라운드 실행 + 클립보드 시퀀스 변경 감지(`CLIPBOARD_CONFLICT`)
- Mode 1: OpenAI-compatible(Ollama 포함), Gemini, Anthropic, OpenCode Zen·Go 어댑터 + 응답 잘림 거부 + 제공자 고정 + Mode 0 폴백
- Mode 2: 내장 공식 CLI 어댑터 5종(`codex`, `claude`, `agy`, `opencode`, `kiro-cli`) + Windows `.cmd`/`.ps1` shim 금지 + `model_id` 검증 + `stdin` 전달 + 7대 격리 증거(도구 0개·전역 설정/MCP/hooks 미로딩 포함) + OS 프로세스 트리 종료(Job Object / PGID)
- 3계층 검증(`adapter_support` / `connection_status` / `user_consent`) + 무효화 트리거 + 무료/실호출 `doctor` 분리 + 연결 완료 후 기본 `Enter` 백엔드 선택 UX
- `[관측 정보]`(Mode 0 고정) vs `[해석]`(모델 출력) 분리 및 `Shift+Enter` = 오프라인 Mode 0 즉시 복사
- **통과 기준**: 2절 표에서 최초 필수 단계가 `Slice 3`인 항목 전수 통과. 외부 사유로 검증 실패한 개별 CLI는 `Unsupported` 기록.

### Slice 4. `drawprompt` 번들 스킬 + v1.0 통합 검증 및 GitHub 공개
- `skills/drawprompt/SKILL.md`(`drawprompt-format: 1`, 모호·충돌 시 바로 진행 모드에서도 확인 필수) 및 5종 에이전트별 수동 설치·호출 안내 작성
- 5종 에이전트 실제 이미지 읽기(권한 확인 횟수 포함) 및 핵심 KPI(20건 교차 측정) 실측
- Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` 빌드 + 설치·Gatekeeper(macOS 15+ "그래도 열기")·권한 문서 완성
- 공개 품질 CI 게이트 전 항목 통과 후 `https://github.com/bunnyloop7/draw2prompt` v1.0 공개
- **후속 릴리스(반응 확인 후)**: Apple Developer ID 공증·Windows 코드 서명, 자동 스킬 설치기, 다중 모니터 동시 창, 모바일 확장.

---

## 2. 단계별 필수 검증 매트릭스 (선후 관계 분리)

### 2단계 UI·계약 검증의 완료 조건

1단계 확장 계약 `02442cd` 위에 UI를 연결하는 작업은 여러 Slice에 걸쳐 있다. 이 단계에서는 같은 브랜치 커밋의 다음 세 CI 잡이 모두 성공해야 한다.

모델 목록과 키 상태는 6개 API 프리셋과 5개 CLI에서 검증한다. OpenCode Zen·Go 티어와 이미지 지원, 키 변경 시 재잠금, Mode 1의 실호출 검증 필수 조건과 Mode 2의 무료 진단·동의 조건을 구별한다. 4언어 도움말은 호버·키보드 포커스, 현재 단축키, 뷰포트 안쪽 배치와 입력 방해 여부를 검사한다.

| CI 잡 | 확인 범위 |
| --- | --- |
| `ts-and-repo-gates` | 타입·Vitest·빌드·저장소 검사와 Playwright Chromium + WebKit. 하네스와 desktop `mockIPC`에서 캡처·도형·연결·Sobel·가리기 픽셀·IME·Undo/Redo·4언어를 확인하고 데스크톱에서는 핸드셰이크, 3계층 게이트, 진단 승인 순서, 취소·충돌·수동 복사도 검사한다. |
| `rust-windows` | Windows에서 Rust 계약·플랫폼 테스트와 새로 생성한 `ts-rs` 전체 디렉터리 비교 |
| `rust-macos` | macOS에서 같은 Rust 검사와 독립된 `ts-rs` 전체 디렉터리 비교 |

로컬에서도 Rust 빌드와 UI 캡처 시각 검수를 수행한다. Playwright 스냅샷 기준은 물리 캔버스의 크롭 및 불투명 마스크 픽셀이다. OS 실제 합성·권한, 유료 라이브 진단, 실사용 KPI는 아래 별도 실측 항목으로 남긴다. CI 통과로 `main` 통합이나 릴리스를 승인하지 않는다.

### v1.0 실측 및 최종 확인

| 검증 영역 | 세부 항목 (Windows 11 + macOS M4 Pro) | 통과 기준 | 최초 필수 단계 | 최종 확인 |
| :--- | :--- | :--- | :--- | :--- |
| 도형·좌표·메모·IME | 픽스처 50건+, 물리 px 각도·8방위·`from/to`·`redact`·Undo·한글 IME `Enter`·`event.code` | 단위·Chromium/WebKit 스냅샷 통과, 방향 반전·오복사 0건 | **Slice 0** | Slice 4 |
| 조기 제품 가설 | 동일 10건 과제 (`이미지만 / 이미지+텍스트 / 텍스트만`) 비교 | Mode 0 구조화 텍스트 효용 기록 | **Slice 0** | Slice 4 |
| 캡처·3모드·지연·잔상 | 4K/1080p·Retina 각 30회, 10분 유휴·절전 복귀, 사각/창/전체, 전달 경로 2종 | 단축키→편집 `p95 ≤ 500ms`, 전달+디코드 `≤ 100ms`, 잔상 0프레임, 좌표 오차 ≤ 1물리 px | **Slice 1** | Slice 4 |
| HDR·권한·포커스 | SDR sRGB 대조, 전체화면·Spaces, macOS 권한 거부/재시작/철회 | 색 바램 없음, 클릭 없이 반응 또는 복구·대체 경로 동작 | **Slice 1** | Slice 4 |
| Mode 0 복사 성능 | 텍스트 생성 / 4K 주석 PNG 생성·클립보드 (`Enter`/`Shift+Enter`) | 텍스트 `≤ 50ms`, 4K PNG·복사 `≤ 500ms`, `Enter` 시각 피드백 `≤ 50ms` | **Slice 1** | Slice 4 |
| 에디터·스냅·임시 파일 | `E` 에디터, 국소 Sobel(`alt_held`), 클립보드/정지 이미지 열기, 24시간/20건 보관 | 스냅·권한·EXIF 회전·재시작 후 최근 파일 유지 통과 | **Slice 2** | Slice 4 |
| API·CLI·격리·프라이버시 | 크롭 외부·EXIF·경로 제거, 백그라운드 `CLIPBOARD_CONFLICT`, 7대 격리 증거, 프로세스 종료 | 누출·덮어쓰기·고아 프로세스 0건, 3계층 검증·무효화 동작 | **Slice 3** | Slice 4 |
| 5종 에이전트·KPI·배포 | 5종 에이전트 실수신(이미지 읽기·권한 횟수), 20건 KPI, `ad-hoc`/미서명 배포 문서, CI 게이트 | 20건 KPI 기록, CI 전 항목 통과 | **Slice 4** | Slice 4 |

---

## 3. 확정된 설계 결정 원장 (Resolved Decisions)

| 항목 | 최종 확정 | 근거 |
| :--- | :--- | :--- |
| **라이선스 & 출처** | **Apache-2.0 단독 + `NOTICE`** (`https://github.com/bunnyloop7`) | §4(d) 재배포 출처 고지 및 특허 보호 유지(사용자 결과물 강제 없음) |
| **플랫폼 & 공개** | **Windows + macOS 동시 개발 · 완성 시 v1.0 GitHub 공개** | M4 Pro 실기기 보유. 1차 배포는 Win 미서명 / macOS `ad-hoc 서명·미공증` + 안내 문서 |
| **캡처 방식** | **커서 모니터 1대 불투명 고정 창 + 3모드(사각[기본]/창/전체) + 마지막 선택 기억** | 혼합 DPI·Space 리스크 제거, 창 호버 크롭 단일 파이프라인 |
| **Mode 2 (구독 CLI 5종)** | **v1.0 포함 (Opt-in 기본 OFF, 현재 5종 모두 Experimental)** | 무료 진단 통과 또는 유효한 실호출 검증과 동의 후 기본 `Enter` 선택 가능. 7대 격리 증거는 Supported 승격 기준이다. |
| **수동 가리기 & 바로 진행** | **수동 사각형 가리기(`redact`) v1.0 포함 · 모호 시 바로 진행도 확인 필수** | 크롭 외 민감정보 차단, 오독 0건 KPI와 정합성 유지 |
| **코어 & UI 경계** | **React/TS(UI) + 순수 TS 코어(`packages/core`) + Rust(`src-tauri`, `ts-rs`)** | 60fps 캔버스·단일 렌더러·API 키/IPC/프로세스 보안 격리 |

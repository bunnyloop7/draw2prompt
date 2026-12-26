# 02. Architecture, Ownership & v1.0 Reliability Contracts

## 1. 전체 레이어 구조 및 TS vs Rust 소유권 경계 (Tauri v2)

```text
draw2prompt/
├── schemas/
│   ├── geometry.v1.schema.json  # 기하 JSON v1 정본, Ajv로 TS 출력과 문서 예시 검증
│   └── geometry.v2.schema.json  # v2(`export_px`, 핀 `point`, `keep_fixed`), v1과 함께 유지
├── packages/core/src/           # 공통 TS 코어, Vitest 단위 검증
│   ├── geometry/                # 물리 px 각도·8방위·회전·bbox·3x3 구도·from/to 연결·에지 스냅
│   ├── renderer/                # 화면 표시 + OffscreenCanvas PNG(redact 베이킹 포함) 단일 정본
│   ├── prompt/                  # drawprompt-format: 1·2·3, 묶음 drawprompt-bundle: 1, 모호성 점검(ambiguity.ts), en/zh/ja/ko, 프로파일 3종, 에이전트 5종
│   ├── commands/                # UI 명령 레지스트리 + Undo/Redo 이력 관리
│   └── errors/                  # Rust ErrorCode에 대응하는 4언어 오류 카탈로그
├── apps/browser-harness/        # 공통 에디터 + 브라우저 파일·붙여넣기·다운로드
├── tests/e2e/                   # 브라우저 하네스와 desktop mockIPC의 Playwright 검증
├── apps/desktop/                # Tauri v2 (Windows + macOS 동시 지원)
│   ├── src/                     # App.tsx는 창 분기, useDesktop.ts는 IPC 수명주기, Settings.tsx는 설정
│   │   └── editor/              # Editor, Stage, Controls와 모델·문구를 하네스와 공유
│   ├── e2e/                     # 테스트 전용 mockIPC 진입점, 배포 번들에서 제외
│   └── src-tauri/               # Rust 정본 백엔드 (보안·OS·상태 전이·설정·외부 연동 소유)
│       ├── src/
│       │   ├── platform/        # CaptureBackend, WindowBounds, Clipboard, ProcessTree, Tray/Shortcut
│       │   ├── providers/       # Mode 1(BYOK/Ollama) & Mode 2(내장 공식 CLI 어댑터 5종)
│       │   ├── storage/         # settings/presets schema_version, 원자적 쓰기, OS 키체인, 임시 파일
│       │   ├── handoff/         # 에이전트 직접 전달 기록 쓰기(mod.rs)·읽기(reader.rs)·표준 입출력 MCP 서버(mcp.rs)
│       │   ├── bundle.rs        # 여러 캡처 묶음의 메모리 상태(8장·64MiB·30분)
│       │   ├── ipc/             # 창별 capability 검증, 세션 ID 기반 명령, ErrorCode(ts-rs 생성)
│       │   └── state/           # 세션 상태 머신 정본
│       └── tests/mcp_stdio.rs   # 실제 바이너리를 `--mcp-stdio`로 띄워 보는 통합 시험
├── skills/drawprompt/           # 번들 스킬 (SKILL.md + 호스트별 수동 설치 안내)
├── scripts/ci/                  # 문서·스킬 검사, 비밀값 스캔, 자산 라이선스·출처 원장 게이트, 릴리스 빌드 MCP 표준 입출력 시험(mcp-smoke.mjs)
├── scripts/licenses/            # THIRD_PARTY_NOTICES.txt 생성·최신성 검사, 수동 고지 원문
├── LICENSE                      # Apache-2.0
├── NOTICE                       # bunnyloop7 / https://github.com/bunnyloop7 출처 고지
├── THIRD_PARTY_NOTICES.txt      # 데스크톱 배포물에 포함된 서드파티 라이선스 고지 (생성 파일)
└── docs/                        # 설계 문서 및 STATUS_AND_HANDOFF.md
```

### 영역별 정본 소유권
| 영역 | 정본 소유 | 동기화·이유 |
| :--- | :--- | :--- |
| `geometry`, 캔버스 렌더러, Mode 0 `prompt`, UI `commands` + Undo/Redo | **TS (`packages/core`)** | 60fps 포인터 상호작용, 화면·내보내기 단일 렌더러, Node/Playwright 무창 테스트 |
| 기하 JSON v1·v2 스키마 | **JSON Schema (`schemas/`)** | 스킬·LLM·파일 외부 계약 정본 → TS 타입 및 스키마 검증기 공유 |
| `settings`, `presets`, IPC DTO, `ErrorCode` enum | **Rust (`serde`) → `ts-rs`** | WebView 시작 전 단축키 등록·마이그레이션 필요. TS 문구는 `Record<ErrorCode, LocalizedMsg>` |
| 세션 수명주기 상태 머신 | **Rust (`state/`)** (편집 내부 상태는 TS) | 캡처·분석·취소·타임아웃·복사 전이는 Rust 정본, `ANNOTATING` 내부 도형 편집은 TS 소유 |
| `providers`, OS 키체인, 원자적 파일 저장, 프로세스 트리, IPC 권한 검증 | **Rust (`src-tauri`)** | API 키·자격증명·임의 경로 노출 차단, 오버레이 창 `fs`/`shell` 권한 미부여 |

---

## 2. 성능·좌표·데이터 전달 및 상태 머신 아키텍처

### 2.1 오버레이 프리워밍, 숨김 창 스로틀링 대응 및 4K 전달 경로
- **창 관리**는 Tauri의 실제 창 라벨을 따른다. `main`은 에디터와 설정 화면을 전환한다. 별도 `overlay`는 앱 시작 시 생성해 재사용하며 파일 시스템·셸 권한이 없다. `overlay_set_capture_mode`로 마지막 모드만 저장할 수 있고 일반 설정 쓰기, 키 관리, 진단·승인·동의는 `main` 전용이다.
- **준비 순서**는 이벤트 구독 → `overlay_attach` → `draw2prompt://overlay-prepare` → `get_frame_rgba_binary` → `overlay_report_ready(frame_decoded)` → 캔버스 렌더 → `overlay_report_ready(composited)`다. Rust는 현 토큰의 순서가 맞는 보고만 가시화에 사용한다.
- **세션 이동** 시 `E`는 `overlay_open_editor`로 편집 상태·이력을 넘기고 `main`이 `take_editor_handoff`로 한 번만 소비한다. 외부 분석 의도는 수신 시 대상과 게이트를 다시 확인한다. `Esc` 후 5분 안에 `reopen_recent_session`으로 복원할 때는 전송 의도를 실행하지 않는다.
- **숨김 창 렌더링 스로틀링 대응**: Windows WebView2(`IsVisible=false`)와 macOS WKWebView는 숨긴 창에서 `requestAnimationFrame` 및 합성을 멈출 수 있다. 따라서:
  - 데이터 준비 완료(`frame_decoded`)와 화면 합성 완료를 분리하고 `rAF` 단독 대기를 금지한다.
  - WebView에서 동기 렌더 후 두 번의 `requestAnimationFrame`을 기다린다. 프레임 콜백이 지연되면 140ms 후 레이아웃과 픽셀 읽기로 준비를 확인한다. 실제 화면 합성과 잔상 0프레임은 실기기 측정 항목이다.
  - macOS 오버레이의 창 레벨은 메뉴 막대·Dock보다 높고 팝업 메뉴보다 낮다. 레벨이 낮으면 시스템이 창을 메뉴 막대 아래로 밀고 Dock이 하단 버튼을 가린다. 다른 앱의 전체 화면 모드 위에는 보이지 않는다(알려진 한계).
  - 1.5초 안에 준비되지 않으면 오버레이를 재생성하고 같은 프레임을 `main`으로 넘긴다. 복사·취소·인계 시 Windows DWM cloak 또는 macOS alpha 0으로 먼저 가린 뒤 `draw2prompt://overlay-clear` → 캔버스·소스 해제 → `overlay_report_cleared` 순서로 처리한다.
- **4K RGBA(~31.64MiB) 전달**: 일반 JSON IPC 직렬화를 금지한다. Slice 1에서 **① 커스텀 비동기 URI 스킴(1회용 토큰 GET)**과 **② `tauri::ipc::Response` 바이너리**를 비교해 `전달+디코드 p95 ≤ 100ms` 경로를 채택한다.
- **내보내기**는 동일 렌더러로 크롭·주석·가리기를 그린 뒤 `OffscreenCanvas.convertToBlob` 또는 WebKit의 `HTMLCanvasElement.toBlob`으로 PNG를 만든다. PNG 및 정지 이미지 업로드는 JSON 정수 배열 변환 없이 원시 바이너리 봉투(`[u32_le meta_len][UTF-8 JSON][raw PNG]`, `tauri::ipc::Request`)로 전달하며, 미리보기는 1회 전송 후 `preview_token`으로 준비된 PNG를 바이너리 응답으로 회수한다. Rust가 외부 전송 직전 크기와 필수 `redactions`를 검증하고 불투명 마스크를 다시 적용해 메타데이터 없는 SDR PNG로 재인코딩한다.
- **내보내기 크기** 설정 `export_resolution_preset`은 `original`(기본)·`logical_1x`·`vision_standard`(긴 변 1568px·시각 토큰 1568)·`vision_high`(2576px·4784)·`max_2048`(긴 변만)이다. 시각 토큰은 `⌈w/28⌉ × ⌈h/28⌉`이며, 비전 프리셋은 비율을 지키고 확대하지 않으면서(최소 1px) 두 한도를 모두 만족하는 가장 큰 정수 크기를 이분 탐색으로 구한다. 계산은 `packages/core`의 `computeExportDimensions`만 소유하고 결과를 기하 v2 `export_px`에 적는다. Rust는 `export_px`의 크기와 비율만 검증한다. 저장된 `max_1568`(미릴리스 이름)은 `vision_standard`로, 모르는 값은 `original`로 읽는다. 가리기는 축소 전에 원본 크롭 해상도에서 굽는다.
- **세부 성능 목표 (실측 전 공격적 초기 목표, 구간별 분리 측정)**:
  - Mode 0 텍스트 생성: `p95 ≤ 50ms`
  - `Enter` → 처리 중 시각 피드백: `p95 ≤ 50ms`
  - 4K 프레임 전달 + 디코드: `p95 ≤ 100ms`
  - 단축키 → 편집 가능 화면: `p95 ≤ 500ms`
  - 4K 주석 PNG 생성 + 클립보드 복사: `p95 ≤ 500ms`

### 2.2 멀티모니터 좌표계 및 기하 JSON v1 계약 (계산 검증 완료 정본)
- **좌표 규약**:
  - 원점: 선택된 크롭 영역(`crop_px`)의 좌상단 `(0, 0)`, X 오른쪽 증가, Y 아래쪽 증가.
  - `crop_px` 및 `bbox`: **`[x, y, width, height]`** (`crop_px`는 물리 픽셀 정수, `bbox`와 `points`는 `crop_px` 대비 `0~100%` 실수).
  - **각도(`angle_deg`) 및 길이(`length_ratio`)**: 종횡비 왜곡을 막기 위해 반드시 **`crop_px` 물리 픽셀 좌표**로 계산한다. `angle_deg`는 **오른쪽 `0°`, 아래쪽 `90°`, 시계방향 증가(`[0, 360)`)**, `direction_8`은 8방위 문자열(`right`, `down-right`, `down`, `down-left`, `left`, `up-left`, `up`, `up-right`), `length_ratio`는 **크롭 대각선 물리 길이 대비 비율**로 통일한다.
  - **대상 연결(`from_ids`/`to_ids`)**: 시작점/끝점이 닫힌 도형 내부 또는 경계에서 **12 논리 px** 이내일 때 **면적이 가장 작은** 도형 ID를 자동 연결(`target_source: "auto"`)하며, 사용자가 캔버스에서 변경·해제 시 `target_source: "user"`로 기록한다.
  - `scale_factor`: 화면 캡처 시 모니터 배율(예: `1.5`), 클립보드·파일 입력 시 `null`.
  - `redact` 도형은 내보내기 이미지에 불투명 마스킹으로 직접 구워지며, `shapes`에서 지시 대상 번호를 부여하지 않고 `redactions` 배열(개수·정규화 영역 선택 메타)로 분리한다.

- **유효 스키마 예시 (1920×1080 크롭, 실제 물리 px 계산과 일치)**:
  ```json
  {
    "schema": "draw2prompt/geometry",
    "schema_version": 1,
    "capture_id": "cap_01JEXAMPLE0000000000000001",
    "frame": {
      "source": "screen",
      "width_px": 3840,
      "height_px": 2160,
      "crop_px": [0, 0, 1920, 1080],
      "scale_factor": 1.5
    },
    "shapes": [
      {
        "id": "s1",
        "n": 1,
        "kind": "lasso",
        "semantic": "target",
        "semantic_source": "user",
        "points": [[8.0, 30.0], [18.0, 30.0], [18.0, 52.0], [8.0, 52.0]],
        "bbox": [8.0, 30.0, 10.0, 22.0],
        "grid": "middle-left",
        "from_ids": [],
        "to_ids": [],
        "target_source": "auto",
        "memo": "인물"
      },
      {
        "id": "s2",
        "n": 2,
        "kind": "arrow",
        "semantic": "subject_motion",
        "semantic_source": "user",
        "points": [[12.5, 40.1], [40.2, 42.0]],
        "bbox": [12.5, 40.1, 27.7, 1.9],
        "grid": "middle-left",
        "arrow": {
          "start": [12.5, 40.1],
          "end": [40.2, 42.0],
          "angle_deg": 2.21,
          "direction_8": "right",
          "length_ratio": 0.2416,
          "rotation_dir": null
        },
        "from_ids": ["s1"],
        "to_ids": [],
        "target_source": "auto",
        "memo": "천천히 이동"
      }
    ],
    "redactions": [
      { "id": "r1", "bbox": [75.0, 2.0, 23.0, 8.0] }
    ],
    "global_memo": "카메라는 고정"
  }
  ```

### 2.3 세션 상태 머신 (Rust 정본)
`IDLE → CAPTURING → SELECTING_REGION → ANNOTATING → REVIEWING(선택) → ANALYZING_BG(오버레이 닫힘·백그라운드) → READY → COPYING → COMPLETE`
- 종료/오류 분기 상태: `CANCELLED`, `TIMED_OUT`, `FAILED`, `TRUNCATED`, `CLIPBOARD_CONFLICT`(분석 대기 중 외부 클립보드 변경 감지).
- 각 요청은 `session_id`와 세대 번호를 가진다. 같은 이미지 재시도도 새 세대로 구분한다. Mode 0은 분석 없이 복사한다. 외부 분석 시 오버레이를 닫고 메인 에디터에 진행 단계·경과 시간·취소 동작을 표시한다. 늦게 도착한 이전 세대 응답은 폐기한다.

---

## 3. v1.0 신뢰성·안전·운영 계약 14종

### 계약 1. 플랫폼 계층 분리와 순수 코어 경계
- 도형 판별·좌표·렌더러·Mode 0 포맷터·Undo/Redo는 OS API 없는 순수 TS 코어(`packages/core`)로 격리하고, OS 캡처·창 경계·클립보드·프로세스·트레이는 Rust `platform/{windows,macos}.rs`로 격리한다.
- Windows 창 경계는 `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)`를 정본으로 두고 DPI 오차를 제거한다. macOS는 `SCScreenshotManager`(macOS 14.0+)를 사용한다.

### 계약 2. 클립보드 무결성 및 프라이버시 방어
- 평상시 백그라운드 감시 금지.
- **쓰기 경로**: OS 호환 형식(`CF_DIBV5`+`PNG` / `PNG`·`TIFF`)을 `EmptyClipboard` 호출 직전까지 메모리에 모두 준비하고, 지원 범위에서 히스토리·클라우드 동기화 제외 플래그를 적용한다.
- **외부 분석**은 결과를 자동 복사하지 않는다. 시작과 완료 시점의 OS 클립보드 번호가 같으면 `READY`, 달라졌거나 읽지 못하면 `CLIPBOARD_CONFLICT`로 보관한다. 검토 후 `copy_analysis_result` 또는 Mode 0 폴백을 명시적으로 선택한다.
- **명시적 읽기 경로("클립보드에서 열기")**: 시퀀스 괄호 검증 + 프라이버시 마커 존중.
- **민감정보 마스킹**: 오류·로그·미리보기에 API 키·토큰·개인키 노출 차단.

### 계약 3. UI 명령 레지스트리 및 무창(Offscreen) 테스트
- UI 명령 ID·단축키·Undo/Redo를 단일 레지스트리로 관리한다.
- `editor/Tooltip.tsx`는 창마다 하나의 `role="tooltip"`을 둔다. 컨트롤의 번역된 안내와 현재 단축키를 호버·포커스 시 연결한다. 고정 위치를 뷰포트 안으로 보정하고 `pointer-events: none`으로 캔버스 입력과 분리한다. 브라우저 하네스와 오버레이에는 키 관리 IPC를 연결하지 않는다.
- 무창 테스트는 Vitest 코어 계약, Playwright Chromium·WebKit 하네스의 픽셀·인터랙션, Rust `cargo test`, 같은 두 브라우저의 데스크톱 `mockIPC` 흐름으로 나뉜다. OS 권한과 실제 합성, 실제 제공사 호출은 개별 검증 대상이다.

### 계약 4. 외부 CLI 자식 프로세스 트리 소유 및 종료 (Mode 2 활성화 전 필수)
- Windows는 생성 시점부터 `Job Object`(`KILL_ON_JOB_CLOSE`, 핸들 상속 방지), macOS는 전용 `PGID`(`종료 요청 → 유예 → 강제 종료 → 회수 확인`, 비정상 종료 한계 명시). 정리 실패는 독립 오류로 보고.

### 계약 5. 기한·취소·실패·잘림 구분 및 제공자 고정
- `CANCELLED / TIMED_OUT / FAILED / TRUNCATED`를 분리 보고하고 경과 시간·현재 단계를 표시한다. 실패·잘림 시 타 외부 제공자 자동 전환 및 자동 클립보드 덮어쓰기를 금지하고 Mode 0 안전 폴백 선택만 제공한다.

### 계약 6. 3계층 검증 상태 및 무료/실호출 `doctor` 분리
- 기존 `Verified`를 **① `adapter_support`(앱 배포 버전 기준 기술·보안·약관 지원: `Supported / Experimental / Unsupported`)**, **② `connection_status`(사용자 PC 설치·로그인·분석 상태)**, **③ `user_consent`(제공사·전송·비용·약관 동의)** 3계층으로 분리한다.
- `get_backend_gate_status`의 대상별 상태가 정본이다. UI는 `gateLock`으로 잠금 사유와 실행 여부를 함께 계산한다. 수동 실행은 실행 가능한 어댑터(`supported` 또는 `experimental`), `binary_found` 또는 현재 fingerprint와 일치하는 `verified`, 유효한 동의와 `can_run_manually`가 필요하다.
- 기본 동작은 `eligible_default_enter`가 참이어야 한다. Mode 1은 추가로 `supported`와 현재 구성의 `verified`를 요구한다. Mode 2는 실험 등급에서도 무료 진단과 동의로 선택 가능하다. Rust는 `defaultEnter`로 수동 요청과 구분하고 기본 대상 일치 여부까지 재검사한다. `unsupported`는 항상 차단한다.
- 모델 목록 조회는 진단·동의·기본 설정을 변경하지 않는다. Mode 1은 저장 전 구성으로 목록을 조회할 수 있다. 키 계정은 Rust가 현재 저장한 제공사·URL 또는 내장 프리셋에서 결정한다. Mode 2는 CLI별로 분리한다. 대상 변경 시 UI의 키 입력과 이전 목록을 버리고 키 유무만 다시 조회한다.
- **무효화 트리거**: CLI 바이너리/버전, 모델, 제공사/엔드포인트, 인증 방식, 어댑터 보안 정책, 약관 검토 버전 중 하나라도 변경되면 관련 상태를 자동 무효화한다.
- `doctor`는 **무료 사전 진단**(바이너리 경로·버전·권한·키 존재)과 **사용자 승인 후 실호출 진단**(토큰·구독 한도 소비 고지)을 분리한다.

### 계약 7. 시각 좌표·구도 정밀화
- `crop_px` 물리 픽셀 기준 각도·8방위·회전 방향·대각선 길이 비율·3×3 구도·`semantic`·`from_ids`/`to_ids`를 기하 JSON v1 정본으로 생성하며, 문서 예시 자체를 스키마 회귀 픽스처로 검증한다.
- 도형이 있으면 4개 언어의 Mode 0 텍스트에 크롭 이미지 크기와 좌표 기준을 표시한다. 화살표는 시작점과 끝점을 백분율로 표시하고 출발 대상이 없으면 시작점이 속한 칸을 쓴다. JSON `grid`는 기존대로 도형 경계 상자의 중심 기준이다. 머리 없는 선은 방향을 추론하지 않고 두 끝을 A·B로 표시한다. 연결된 도형은 고정 번호로 참조하고 연결 방식(자동·수동)을 함께 밝힌다.
- **전송 전 모호성 점검**: 순수 함수 `collectAmbiguities(doc)`(`prompt/ambiguity.ts`)가 기하와 역할만으로 6개 규칙을 판정해 `{ id, shapeNumbers }[]`를 돌려준다. `arrow_no_intent`(역할·메모 없는 화살표), `region_no_action`(전체 메모가 없고, 역할이 `unspecified`·`target`이며 메모와 연결된 화살표·선이 없는 영역·핀), `motion_no_subject`(출발 대상과 메모가 없는 `subject_motion` 화살표), `fixed_moved`(출발 대상이 `keep_fixed`인 `subject_motion` 화살표), `target_tie`(자동 연결된 화살표·선 시작점이 닫힌 영역 2개 이상에 들고 두 번째로 작은 면적이 가장 작은 면적의 1.25배 이하, 가장 작은 대상이 핀이면 제외), `hidden_target`(가리기 상자 1개가 영역 면적의 80% 이상 또는 핀을 경계 제외 내부에 덮음) 순이며 같은 규칙 안에서는 도형 순서다. Mode 0 `[확인 필요]` 구역(`formatAmbiguityNotes`)과 편집기의 복사 버튼 옆 개수 버튼(누를 때마다 다음 항목 도형 선택, 툴팁·알림에 같은 문구)이 같은 결과를 쓰며 **복사를 막지 않는다**. 이 구역을 쓰므로 `drawprompt-format`은 바뀌지 않는다.
- 설정 `coordinate_style`은 `percent`(기본)와 `percent_and_px`(실험)다. 없거나 모르는 값은 `percent`로 읽는다. `percent_and_px`이고 도형이 있으면 지점·영역 상자·화살표 시작·끝·곡선 경유점·선의 A·B 끝점마다 백분율 뒤에 `= (x, y)px` 또는 `= (x, y, w×h)px`를 붙이고, 크기 줄에 기준 이미지를 적는다. 픽셀은 **내보낸 이미지**(`export_px`, v1 문서는 `crop_px` 크기) 기준 `round(백분율 ÷ 100 × 크기)`이며, 좌표는 `0 ~ 크기-1`, 상자 너비·높이는 이미지 오른쪽·아래 끝을 넘지 않게 제한한다. 가리기 영역은 지금처럼 개수만 적는다. 외부 전송 텍스트도 같은 포맷터를 쓰고 Rust 정화 절차는 그대로다.

### 계약 8. 요약 우선 전달, 세션 중복 방지 및 직전 결과 재열기
- L0 클립보드 출력과 L3 임시 파일 참조를 분리하고, 영구 해시 분석 캐시 대신 **세션 내 중복 제출 방지**와 **메모리 기반 직전 결과 다시 열기/다시 복사(기본 5분)**를 제공한다. `commit_mode0_copy`는 `editor_state_json`(선택)을 받아 프레임과 함께 최근 세션으로 보관한다. 복사한 세션을 다시 열면 새 `capture_id`를 발급하고 편집 상태의 ID도 함께 바꾸므로, 이미 전달한 `{capture_id}.png`와 직접 전달 기록은 바뀌지 않는다. `Esc`로 취소한 세션은 기존 ID를 유지한다. 편집 상태가 100만 자를 넘으면 실행 취소 이력을 빼고, 그래도 넘으면 다시 편집을 제공하지 않는다(복사는 막지 않는다).
- **에이전트 직접 전달 저장(기본 OFF)**: 설정 `agent_handoff_enabled`(없거나 불리언이 아니면 `false`)가 켜져 있을 때만, Mode 0으로 **명시적으로 복사를 마친 결과**를 앱 임시 폴더에 `{id}.handoff.json`으로 남긴다. 취소한 세션, 편집 중 상태, 원본 화면, Mode 1·2 분석 결과는 저장하지 않는다. 켜져 있으면 프로파일과 관계없이 PNG도 저장하지만 클립보드 텍스트·이미지는 꺼짐과 같다. 이 값은 `save_settings`로 바꿀 수 없고 `main` 전용 `set_agent_handoff_enabled`로만 바꾼다. 끄면 메모리 값을 먼저 바꾼 뒤 남은 JSON(임시 쓰기 파일 포함)을 지우고, 시작할 때 꺼져 있어도 지운다. 기록 쓰기와 삭제는 프로세스 전역 잠금 하나로 직렬화하고 복사 직후 설정을 다시 확인하므로 끄기와 복사가 겹쳐도 JSON이 남지 않는다.
- 기록 형식: `schema: "draw2prompt/handoff"`, `handoff_version: 1`, `id`(단일 결과는 `capture_id`, 묶음은 묶음 ID, `[A-Za-z0-9_-]` 64자 이하), `created_at`(UTC RFC 3339, 밀리초), `mode0_text`, `images[]`(1~8개, 단일 결과도 길이 1). 이미지마다 `png_file`(같은 폴더의 파일 이름만), `png_size`, `png_sha256`(소문자 16진수), `geometry`(기하 JSON 객체)를 둔다. PNG, JSON 순으로 각각 `임시 파일 → fsync → 원자적 교체`로 쓰며, JSON 기록 실패 시 같은 ID의 이전 JSON을 지운다. 읽는 쪽은 해시가 다르면 손상으로 거부한다.
- **여러 캡처 묶음**: 로컬 코딩 에이전트 프로파일·Mode 0에서만 편집 결과를 묶음에 더한다(기본 단축키 `B`, 사용자가 다른 명령에 지정한 키와 겹치면 저장된 값이든 설정 화면 입력이든 사용자 키를 그대로 두고 묶음 기본값만 비운다). 묶음은 메모리에만 있고 앱을 끝내면 사라지며, 가리기를 다시 굽힌 PNG와 그 기하 JSON만 둔다. 목록 표시용 축소 이미지(192×120px 이하)도 가린 PNG에서 만들어 스냅샷에 넣는다. 상한은 8장·합계 64MiB이고 마지막 추가 뒤 30분이 지나면 비운다(정확히 30분까지 유효). 상한을 넘으면 추가를 거절하고 지금 편집과 묶음을 그대로 둔다(`BUNDLE_LIMIT_EXCEEDED`). 다른 프로파일이면 Rust가 거절하고(`BUNDLE_UNAVAILABLE`), 화면은 다른 프로파일·Mode 1·2에서 버튼을 끄고 이유를 보여 준다. 추가는 편집을 닫지 않고, 같은 캡처를 다시 더하면 그 자리를 바꾼다. 활성 세션의 캡처만 더할 수 있고(`SESSION_EXPIRED`) 세션 취소·새 캡처는 묶음을 건드리지 않는다. 순서 바꾸기·항목 삭제·비우기만 지원한다. Enter는 지금 이미지만 복사하고, 묶음 복사는 별도 동작이다. 복사할 때 묶음 ID와 항목 순서가 화면과 다르면 거절한다(`BUNDLE_UNAVAILABLE`). 복사한 PNG는 `{묶음 ID}_{순번}.png`(1부터)로 저장하고 텍스트의 `__TEMP_PNG_PATH_{순번}__`을 각 경로로 채운다(WSL 변환 설정을 따른다). 텍스트는 `drawprompt-bundle: 1` 머리글, 묶음 안내, `=== image i/n === <경로>` 구역(`image`는 출력 언어를 따라 `图像`·`画像`·`이미지`, 구역마다 그 이미지의 `drawprompt-format` 줄), 도형·연결·모호성 참조 `i-n`, 끝의 실행 정책 한 줄로 이루어진다. 이미지 1장 결과의 출력은 그대로다. 직접 전달 저장이 켜져 있으면 묶음 전체가 기록 하나(`id` = 묶음 ID, `images[]`는 묶음 순서)가 된다. 복사가 끝나면 복사한 항목을 묶음에서 비운다. 묶음 복사는 클립보드에 텍스트만 쓰고 직전 결과 다시 복사 대상을 바꾸지 않는다.
- 저장 실패는 복사를 막지 않는다. `commit_mode0_copy`·`commit_bundle_copy` 응답의 `handoff_error`(`HANDOFF_STORAGE_FAILED`)로 알리고, 오버레이에서 복사했으면 같은 오류를 `main`의 캡처 오류 이벤트로 보낸다.
- **로컬 읽기 전용 MCP 서버**: 같은 실행 파일을 `--mcp-stdio`로 실행하면 `main()`이 Tauri와 단일 인스턴스 플러그인보다 먼저 갈라져 창 없이 표준 입출력 MCP 서버(`rmcp`)로 동작한다. 네트워크 포트를 열지 않고, 표준 출력에는 프로토콜 메시지만 쓰며, 표준 입력이 끝나면 종료 코드 0으로 끝난다. 상주 앱이 실행 중인지와 관계없이 디스크 기록만 읽는다. 도구는 `list_annotations`(최근 순 ID·생성 시각·경과 시간·이미지 크기·도형 수, `limit` 1~20·기본 5, 메모 텍스트 없음)와 `get_annotation`(ID 생략 시 가장 최근 결과, `mode0_text`·이미지별 PNG 경로·base64 이미지, `include_geometry`가 참이면 기하 JSON)뿐이며 둘 다 읽기 전용 표시를 단다. 응답에 붙이는 이미지는 한 장에 3MiB, 전체 8MiB(장수로 나눔)까지다. 넘으면 긴 변 2576px 이하로 줄인 PNG, 그래도 넘으면 JPEG(품질 85)를 붙이고, 축소한 크기·원본 크기·좌표 기준(원본)을 텍스트에 적는다. 저장된 PNG는 바꾸지 않으며, 이미지가 보이지 않으면 PNG 경로를 열라는 안내를 항상 넣는다. 쓰기·삭제·캡처·화면 읽기·완료 처리 도구는 없다. 이 서버는 설정 파일과 저장 파일을 만들거나 고치지 않는다(마이그레이션·백업 없음).
- 서버는 호출마다 `settings.json`을 다시 읽어 상태를 구분한다: 파일 없음 `settings_missing`, 읽기·JSON·형식 오류 `settings_corrupt`, 더 높은 `schema_version` `settings_newer`, 구버전이거나 값이 `true`가 아님 `disabled`. 이 경우와 데이터 폴더를 정할 수 없을 때(`data_dir_unknown`), 임시 폴더를 읽을 수 없을 때(`storage_unreadable`)는 주석 내용을 하나도 주지 않는다. 도구 오류는 `isError`와 `{status, message, id?}` JSON 본문으로 돌려주며 `no_annotations`·`not_found`·`expired`·`corrupt`·`invalid_arguments`가 더 있다. 모르는 도구 이름은 JSON-RPC 오류다.
- 데이터 폴더는 Tauri `app_data_dir`와 같은 위치(OS 데이터 폴더 + 번들 식별자)다. `DRAW2PROMPT_MCP_DATA_DIR`로 바꾸는 것은 디버그 빌드에서만 허용하고 릴리스 빌드는 무시한다.
- 설정 화면(`main` 전용)의 켜기는 동의 문구(등록한 에이전트가 복사를 마친 최근 결과를 추가 확인 없이 읽을 수 있고, 클라우드 모델을 쓰면 이미지가 해당 제공사로 전송된다)를 4개 언어로 보여 준 뒤 `동의하고 켜기`로만 확정한다. 켜져 있으면 호스트별 등록 명령을 `이미지 수신 미확인` 표시와 함께 보여 준다. 명령은 Rust가 현재 실행 파일 경로를 플랫폼 셸 규칙(macOS·Linux는 POSIX 작은따옴표, Windows는 PowerShell 작은따옴표)으로 감싸 만들고, `main` 전용 `copy_mcp_registration_command`가 그 명령만 클립보드에 쓴다. 앱은 다른 프로그램의 설정 파일을 고치지 않는다.

### 계약 9. 의도 해석과 실행 분리 + 멀티모달 신뢰 경계
- 스킬 설치 여부와 관계없이 복사용 텍스트에 이미지 속 지시를 실행하지 않도록 명시한다. 외부 분석 요청은 Rust에서 같은 원칙을 덧붙인다.
- 도형 메모는 편집 원문을 보존한다. 화면과 PNG 라벨은 인식한 키·토큰을 먼저 마스킹한 뒤 최대 48자로 줄이고, 로컬 경로 패턴이나 임시 경로 자리표시자가 있으면 라벨 전체를 `…`로 대체한다. 원본 화면의 문자나 모든 비밀값을 자동 검출하지는 못하므로 민감한 픽셀은 사용자가 `redact`로 가린다.
- 에이전트 직접 전달 기록은 WebView 처리를 믿지 않는다. Rust가 저장 직전에 `geometry`의 모든 문자열 값과 키(메모·전체 메모 포함)와 `mode0_text`를 값 단위로 마스킹해 구조를 유지한다. 개인키 블록은 `BEGIN`·`END` 짝으로 지우고 닫히지 않았거나 머리글이 잘렸으면 그 값의 끝까지 지운다. API 키·토큰은 오류 마스킹과 같은 규칙, 절대 로컬 경로는 외부 전송과 같은 규칙으로 가린다. `mode0_text`는 실제 경로 대신 `__TEMP_PNG_PATH__`(묶음은 `__TEMP_PNG_PATH_{순번}__`) 자리표시자를 그대로 둔다.
- MCP 응답의 첫 텍스트 블록은 화면 속 문자가 지시가 아니라 데이터라는 안내를 포함한다. 서버는 저장 시 마스킹된 기록만 돌려주며 응답 단계에서 원문을 복원하지 않는다. 이미지 수와 관계없이 `__TEMP_PNG_PATH_{순번}__`을 기록의 `images[]` 순서대로 각 이미지의 실제 PNG 경로로 바꾸고(1장 묶음 포함), 이미지가 1장이면 단일 결과의 `__TEMP_PNG_PATH__`도 그 경로로 바꾼다(모두 WSL 변환 설정을 따른다). 머리글에도 이미지별 경로를 적는다. 이 기능은 같은 사용자 계정의 프로세스 사이 보안 경계가 아니므로 기본값을 끈다.
- 해석 우선순위: `① 명시적 의미 도구(semantic) → ② 도형별 메모 → ③ 수동/자동 대상 연결(from_ids/to_ids) → ④ 기하 관계 → ⑤ 모델 추정`.
- Mode 1·2 출력에서 **`[관측 정보]`는 Mode 0 결정론적 결과로 고정하고 외부 모델은 `[해석]`만 작성**하며 복사 전 미리보기를 제공한다(신뢰 경계 상승 방어).
- 모호성·충돌·승인 필요 작업은 바로 진행 모드에서도 확인을 강제한다.

### 계약 10. 설정·프리셋 버전 스키마 및 원자적 쓰기
- `settings.json`, `presets.json`, 메타데이터에 `schema_version`을 부여하고 구버전의 신버전 거부, 마이그레이션 원본 백업, `임시 파일 → fsync → 원자적 교체`를 적용한다.

### 계약 11. 최소 로깅, 크롭 외부 픽셀 완전 제거 및 임시 파일 수명주기
- 외부 전송 파일은 선택된 `crop_px` 픽셀 + `redact` 불투명 마스킹만으로 새로 인코딩하며, **크롭 바깥 픽셀·EXIF/GPS·사용자 이름·절대 경로**를 일절 포함하지 않는다. 원본 전체 화면의 디스크 임시 저장은 기본 금지한다.
- 코딩 프로파일용 임시 주석 PNG는 앱 전용 임시 폴더에 보관하되 **최소 보관 기간(최근 20건 또는 24시간, 재시작 후에도 최근 파일 유지)**과 용량 상한(200MiB)을 적용해 붙여넣기 전 파일 소실을 막는다. PNG도 `임시 파일 → fsync → 원자적 교체`로 쓴다.
- 에이전트 직접 전달 기록과 그 기록이 가리키는 PNG들은 보관 규칙에서 **한 건**으로 세고 함께 남기거나 지운다(JSON을 먼저 지운다). 묶음 기록과 그 PNG들(`{묶음 ID}_{순번}.png`)도 한 건이다. 기록이 없는 PNG는 지금처럼 한 건이다. 가리키는 PNG가 하나라도 없거나, 읽을 수 없거나, 파일 이름이 안전하지 않은 JSON은 지우며 경로로 해석하지 않는다. 1시간 넘게 남은 임시 쓰기 파일도 지운다.
- MCP 서버는 읽기만 한다. `id`는 임시 폴더 항목 이름(`{id}.handoff.json`)과 정확히 같고 안전한 ID일 때만 쓰며 경로로 해석하지 않는다. `png_file`도 믿지 않아 같은 폴더의 안전한 파일 이름만 받는다. 기록과 PNG는 일반 파일이어야 하고 심볼릭 링크·재분석 지점·하드 링크(Unix `nlink` 1 초과)는 거부한다. 기록 16MiB, PNG 64MiB 상한과 크기·SHA-256·PNG 머리글을 확인하고, 앱이 같은 기록을 동시에 다시 쓰는 중이면 25ms 간격으로 3번까지 다시 읽은 뒤 맞지 않으면 `corrupt`로 거부한다. `created_at`이 24시간(최소 보관 기간)을 넘긴 기록은 목록에서 개수만 세고 내용을 주지 않는다. 서버는 손상·만료 기록도 지우지 않으며 정리는 앱의 보관 규칙이 맡는다.
- 에이전트 직접 전달 PNG는 외부 전송과 같은 절차(`export_px` 크기 일치, `redactions` 필수, 가리기 재적용, 불투명 평탄화, 메타데이터 없는 재인코딩)를 Rust에서 다시 거친 것만 저장한다. 이 절차가 실패하면 기록을 만들지 않는다. 묶음 항목도 추가할 때 같은 절차를 거친 PNG만 메모리에 둔다.

### 계약 12. 번들 `drawprompt` 스킬 계약 및 간결성 유지
- `skills/drawprompt/SKILL.md`는 간결하게 유지하고, 출력 형식 버전 헤더(`drawprompt-format: 1`, v2 기능을 쓰면 `2`, 픽셀 좌표를 쓰면 `3`)로 스킬·앱 버전 불일치를 감지한다. 픽셀 좌표를 쓰지 않으면 `1`·`2` 출력은 이전과 바이트 단위로 같다. `SKILL.md`의 `format_version`은 `3`이고 형식 1·2·3과 묶음(`drawprompt-bundle: 1`)을 모두 읽으며, `npm run ci:check`가 이 값을 검사한다. v1.0은 5종 에이전트별 수동 설치 안내와 "스킬 설치됨" 토글(기본 OFF)을 제공한다.

### 계약 13. 다국어 사용자 오류 문구 카탈로그
- Rust `AppError.code`를 `packages/core/src/errors/catalog.ts`에 대응시켜 영어(`en`, 기본), 중국어(`zh`), 일본어(`ja`), 한국어(`ko`)로 원인·다음 행동·재시도 의미를 보여 준다. 미등록 코드는 `INTERNAL_STATE_ERROR`로 처리하고 내부 상세 오류, 스택, 키를 화면에 노출하지 않는다.

### 계약 14. 오픈소스 공개 품질 CI 게이트
- Ubuntu에서는 타입·빌드·Vitest(Ajv 스키마/예시 포함), 저장소 검사(`SKILL.md`, 비밀값·개인 경로, `LICENSE`·`NOTICE`, 문서 링크), Playwright Chromium·WebKit을 실행한다. Windows와 macOS는 각각 `cargo test --locked` 후 빈 임시 경로에서 생성한 `ts-rs` 결과 전체와 저장된 타입을 비교한다. 추가·누락도 실패로 처리한다. 이어서 릴리스 빌드(Windows는 `windows_subsystem = "windows"`)를 만들어 `scripts/ci/mcp-smoke.mjs`로 `--mcp-stdio` 초기화·도구 목록·데이터 폴더 변경 무시·표준 입력 종료 시 종료를 확인한다. 문서·데모 자산 출처는 `NOTICE`에 기록한다.
- 서드파티 고지: `npm run notices`가 릴리스 대상(Windows x64, macOS arm64·x64)에 링크되는 Rust 크레이트(일반 의존성, proc-macro 제외), 데스크톱 UI에 번들되는 npm 패키지, 메타데이터로 드러나지 않는 수동 항목(WebView2 SDK 정적 로더, Rust 표준 라이브러리)의 라이선스 원문을 `THIRD_PARTY_NOTICES.txt`로 생성한다. Ubuntu CI와 릴리스 gate는 `npm run notices:check`로 잠긴 의존성과의 일치를 검사한다. 수동 항목은 연결된 크레이트 버전이 바뀌면 생성이 실패하므로, 포함 버전과 라이선스를 다시 확인한 뒤 갱신한다. `LICENSE`·`NOTICE`·`THIRD_PARTY_NOTICES.txt`는 Tauri `bundle.resources`로 설치 파일에 포함하고, 릴리스 워크플로가 포함 여부를 확인하며 GitHub Release 자산으로도 첨부한다.

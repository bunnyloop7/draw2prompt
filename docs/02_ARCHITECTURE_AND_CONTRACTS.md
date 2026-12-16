# 02. Architecture, Ownership & v1.0 Reliability Contracts

## 1. 전체 레이어 구조 및 TS vs Rust 소유권 경계 (Tauri v2)

```text
draw2prompt/
├── schemas/
│   └── geometry.v1.schema.json  # 공개 계약 정본 (기하 JSON v1 → TS 타입·검증 생성)
├── packages/core/               # UI·OS 무의존 순수 TS 코어 (Vitest + Playwright 무창 테스트)
│   ├── geometry/                # 물리 px 각도·8방위·회전·bbox·3x3 구도·from/to 연결·에지 스냅
│   ├── renderer/                # 화면 표시 + OffscreenCanvas PNG(redact 베이킹 포함) 단일 정본
│   ├── prompt/                  # Mode 0 포맷터(drawprompt-format: 1, 한/영, 5종 프로파일, VLM 템플릿)
│   ├── commands/                # UI 명령 레지스트리 + Undo/Redo 이력 관리
│   └── errors/                  # ErrorCode(Rust 생성) 기반 locale(ko/en) 오류 문구 카탈로그
├── apps/browser-harness/        # Slice 0 브라우저 단독 캔버스 프로토타입 (packages/core 직접 사용)
├── apps/desktop/                # Tauri v2 (Windows + macOS 동시 지원)
│   ├── src/                     # React + TS(설정·에디터 UI) + 순수 TS 캔버스 컨트롤러
│   └── src-tauri/               # Rust 정본 백엔드 (보안·OS·상태 전이·설정·외부 연동 소유)
│       └── src/
│           ├── platform/        # CaptureBackend, WindowBounds, Clipboard, ProcessTree, Tray/Shortcut
│           ├── providers/       # Mode 1(BYOK/Ollama) & Mode 2(내장 공식 CLI 어댑터 5종)
│           ├── storage/         # settings/presets schema_version, 원자적 쓰기, OS 키체인, 임시 파일
│           ├── ipc/             # 창별 capability 검증, 세션 ID 기반 명령, ErrorCode(ts-rs 생성)
│           └── state/           # 세션 상태 머신 정본
├── skills/drawprompt/           # 번들 스킬 (SKILL.md + 호스트별 수동 설치 안내)
├── scripts/ci/                  # 문서·스킬 검사, 비밀값 스캔, 자산 라이선스·출처 원장 게이트
├── LICENSE                      # Apache-2.0
├── NOTICE                       # bunnyloop7 / https://github.com/bunnyloop7 출처 고지
└── docs/                        # 설계 문서 및 STATUS_AND_HANDOFF.md
```

### 영역별 정본 소유권
| 영역 | 정본 소유 | 동기화·이유 |
| :--- | :--- | :--- |
| `geometry`, 캔버스 렌더러, Mode 0 `prompt`, UI `commands` + Undo/Redo | **TS (`packages/core`)** | 60fps 포인터 상호작용, 화면·내보내기 단일 렌더러, Node/Playwright 무창 테스트 |
| 기하 JSON v1 스키마 | **JSON Schema (`schemas/`)** | 스킬·LLM·파일 외부 계약 정본 → TS 타입 및 스키마 검증기 공유 |
| `settings`, `presets`, IPC DTO, `ErrorCode` enum | **Rust (`serde`) → `ts-rs`** | WebView 시작 전 단축키 등록·마이그레이션 필요. TS 문구는 `Record<ErrorCode, LocalizedMsg>` |
| 세션 수명주기 상태 머신 | **Rust (`state/`)** (편집 내부 상태는 TS) | 캡처·분석·취소·타임아웃·복사 전이는 Rust 정본, `ANNOTATING` 내부 도형 편집은 TS 소유 |
| `providers`, OS 키체인, 원자적 파일 저장, 프로세스 트리, IPC 권한 검증 | **Rust (`src-tauri`)** | API 키·자격증명·임의 경로 노출 차단, 오버레이 창 `fs`/`shell` 권한 미부여 |

---

## 2. 성능·좌표·데이터 전달 및 상태 머신 아키텍처

### 2.1 오버레이 프리워밍, 숨김 창 스로틀링 대응 및 4K 전달 경로
- **창 관리**: 오버레이 창 1개는 앱 시작 시 미리 생성해 재사용하고, 에디터·설정 창은 필요 시 생성·파괴한다.
- **숨김 창 렌더링 스로틀링 대응**: Windows WebView2(`IsVisible=false`)와 macOS WKWebView는 숨긴 창에서 `requestAnimationFrame` 및 합성을 멈출 수 있다. 따라서:
  - 데이터 준비 완료(`frame_decoded`)와 화면 합성 완료를 분리하고 `rAF` 단독 대기를 금지한다.
  - 표시 전환은 **DWM cloak 또는 투명도 0 표시 → 첫 프레임 합성 확인 → 가시화** 방식을 Slice 1에서 실측 비교한다.
  - 준비 응답 타임아웃 시 안전 취소 및 창 재생성 경로를 두며, 숨기기 전 빈 불투명 배경 렌더 및 `ImageBitmap.close()` 완료를 확인해 이전 화면 잔상을 0프레임으로 막는다.
- **4K RGBA(~31.64MiB) 전달**: 일반 JSON IPC 직렬화를 금지한다. Slice 1에서 **① 커스텀 비동기 URI 스킴(1회용 토큰 GET)**과 **② `tauri::ipc::Response` 바이너리**를 비교해 `전달+디코드 p95 ≤ 100ms` 경로를 채택한다.
- **내보내기**: `await offscreenCanvas.convertToBlob({ type: "image/png" })` → `tauri::ipc::Request(InvokeBody::Raw)` → Rust가 클립보드·임시 파일에 기록. 최종 출력 색공간은 외부 AI 도구 호환을 위해 **SDR sRGB PNG**로 통일하며, 리사이즈 축소 시에도 선이 보이도록 최소 선 두께를 보장한다.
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
- 각 요청은 `session_id` + 세대 번호를 가지며, 외부 분석이 시작되면 오버레이를 즉시 닫고 트레이/토스트 진행 표시로 백그라운드 실행한다.

---

## 3. v1.0 신뢰성·안전·운영 계약 14종

### 계약 1. 플랫폼 계층 분리와 순수 코어 경계
- 도형 판별·좌표·렌더러·Mode 0 포맷터·Undo/Redo는 OS API 없는 순수 TS 코어(`packages/core`)로 격리하고, OS 캡처·창 경계·클립보드·프로세스·트레이는 Rust `platform/{windows,macos}.rs`로 격리한다.
- Windows 창 경계는 `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)`를 정본으로 두고 DPI 오차를 제거한다. macOS는 `SCScreenshotManager`(macOS 14.0+)를 사용한다.

### 계약 2. 클립보드 무결성 및 프라이버시 방어
- 평상시 백그라운드 감시 금지.
- **쓰기 경로**: OS 호환 형식(`CF_DIBV5`+`PNG` / `PNG`·`TIFF`)을 `EmptyClipboard` 호출 직전까지 메모리에 모두 준비하고, 지원 범위에서 히스토리·클라우드 동기화 제외 플래그를 적용한다.
- **외부 분석 대기 중 보호**: 분석 시작 시 OS 클립보드 시퀀스 번호를 기록하고 완료 시 재비교해 변경됐으면 자동 덮어쓰기를 중단하고 복사 버튼을 표시한다(`CLIPBOARD_CONFLICT`).
- **명시적 읽기 경로("클립보드에서 열기")**: 시퀀스 괄호 검증 + 프라이버시 마커 존중.
- **민감정보 마스킹**: 오류·로그·미리보기에 API 키·토큰·개인키 노출 차단.

### 계약 3. UI 명령 레지스트리 및 무창(Offscreen) 테스트
- UI 명령 ID·단축키·Undo/Redo를 단일 레지스트리로 관리한다.
- 무창 테스트 계층: L1(Vitest 단위·픽스처·속성 테스트), L2(Playwright headless **Chromium + WebKit** 렌더 스냅샷), L3(`cargo test` + trait mock), L4(`mockIPC`).

### 계약 4. 외부 CLI 자식 프로세스 트리 소유 및 종료 (Mode 2 활성화 전 필수)
- Windows는 생성 시점부터 `Job Object`(`KILL_ON_JOB_CLOSE`, 핸들 상속 방지), macOS는 전용 `PGID`(`종료 요청 → 유예 → 강제 종료 → 회수 확인`, 비정상 종료 한계 명시). 정리 실패는 독립 오류로 보고.

### 계약 5. 기한·취소·실패·잘림 구분 및 제공자 고정
- `CANCELLED / TIMED_OUT / FAILED / TRUNCATED`를 분리 보고하고 경과 시간·현재 단계를 표시한다. 실패·잘림 시 타 외부 제공자 자동 전환 및 자동 클립보드 덮어쓰기를 금지하고 Mode 0 안전 폴백 선택만 제공한다.

### 계약 6. 3계층 검증 상태 및 무료/실호출 `doctor` 분리
- 기존 `Verified`를 **① `adapter_support`(앱 배포 버전 기준 기술·보안·약관 지원: `Supported / Experimental / Unsupported`)**, **② `connection_status`(사용자 PC 설치·로그인·분석 상태)**, **③ `user_consent`(제공사·전송·비용·약관 동의)** 3계층으로 분리한다.
- 기본 `Enter` 활성화는 3조건이 모두 충족된 경우에만 허용한다.
- **무효화 트리거**: CLI 바이너리/버전, 모델, 제공사/엔드포인트, 인증 방식, 어댑터 보안 정책, 약관 검토 버전 중 하나라도 변경되면 관련 상태를 자동 무효화한다.
- `doctor`는 **무료 사전 진단**(바이너리 경로·버전·권한·키 존재)과 **사용자 승인 후 실호출 진단**(토큰·구독 한도 소비 고지)을 분리한다.

### 계약 7. 시각 좌표·구도 정밀화
- `crop_px` 물리 픽셀 기준 각도·8방위·회전 방향·대각선 길이 비율·3×3 구도·`semantic`·`from_ids`/`to_ids`를 기하 JSON v1 정본으로 생성하며, 문서 예시 자체를 스키마 회귀 픽스처로 검증한다.

### 계약 8. 요약 우선 전달, 세션 중복 방지 및 직전 결과 재열기
- L0 클립보드 출력과 L3 임시 파일 참조를 분리하고, 영구 해시 분석 캐시 대신 **세션 내 중복 제출 방지**와 **메모리 기반 직전 결과 다시 열기/다시 복사(기본 5분)**를 제공한다.

### 계약 9. 의도 해석과 실행 분리 + 멀티모달 신뢰 경계
- 해석 우선순위: `① 명시적 의미 도구(semantic) → ② 도형별 메모 → ③ 수동/자동 대상 연결(from_ids/to_ids) → ④ 기하 관계 → ⑤ 모델 추정`.
- Mode 1·2 출력에서 **`[관측 정보]`는 Mode 0 결정론적 결과로 고정하고 외부 모델은 `[해석]`만 작성**하며 복사 전 미리보기를 제공한다(신뢰 경계 상승 방어).
- 모호성·충돌·승인 필요 작업은 바로 진행 모드에서도 확인을 강제한다.

### 계약 10. 설정·프리셋 버전 스키마 및 원자적 쓰기
- `settings.json`, `presets.json`, 메타데이터에 `schema_version`을 부여하고 구버전의 신버전 거부, 마이그레이션 원본 백업, `임시 파일 → fsync → 원자적 교체`를 적용한다.

### 계약 11. 최소 로깅, 크롭 외부 픽셀 완전 제거 및 임시 파일 수명주기
- 외부 전송 파일은 선택된 `crop_px` 픽셀 + `redact` 불투명 마스킹만으로 새로 인코딩하며, **크롭 바깥 픽셀·EXIF/GPS·사용자 이름·절대 경로**를 일절 포함하지 않는다. 원본 전체 화면의 디스크 임시 저장은 기본 금지한다.
- 코딩 프로파일용 임시 주석 PNG는 앱 전용 임시 폴더에 보관하되 **최소 보관 기간(최근 20건 또는 24시간, 재시작 후에도 최근 파일 유지)**과 용량 상한을 적용해 붙여넣기 전 파일 소실을 막는다.

### 계약 12. 번들 `drawprompt` 스킬 계약 및 간결성 유지
- `skills/drawprompt/SKILL.md`는 간결하게 유지하고, 출력 형식 버전 헤더(`drawprompt-format: 1`)로 스킬·앱 버전 불일치를 감지한다. v1.0은 5종 에이전트별 수동 설치 안내와 "스킬 설치됨" 토글(기본 OFF)을 제공한다.

### 계약 13. 다국어(`ko`/`en`) 사용자 오류 문구 카탈로그
- Rust `ErrorCode`와 TS `Record<ErrorCode, { ko, en }>`로 macOS 화면녹화 권한 상태 머신, 단축키 충돌, 미검증 CLI, 응답 잘림, 클립보드 충돌 등을 스택트레이스 없이 `원인 / 다음 행동 / 재시도 의미` 3요소로 안내한다.

### 계약 14. 오픈소스 공개 품질 CI 게이트
- Vitest + Playwright(Chromium·WebKit) + `cargo test`, `ts-rs`/JSON Schema diff, `SKILL.md` 검사, 비밀값 스캔, `LICENSE`(Apache-2.0)·`NOTICE`·자산 출처 원장 검사, 개인 경로 혼입 검사를 CI에서 자동 실행한다.

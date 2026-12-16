# draw2prompt

화면 캡처나 사진 위에 **무엇을 어떻게 바꿀지** 그리면, draw2prompt가 코딩 에이전트나 영상·이미지 생성 도구에 전달할 지시문과 주석 이미지를 만듭니다.

## 눈밭에 뛰어드는 여우의 움직임 그리기

**“카메라는 고정. 여우가 착지할 때 눈가루가 튀게 해 주세요.”**

붉은여우의 윤곽을 라쏘로 따라 그리고 코끝에서 착지할 곳까지 화살표를 긋습니다. 마지막으로 위 문장을 메모에 적습니다.

![붉은여우의 윤곽을 파란색으로 따라 그리고 눈밭을 향해 주황색 화살표를 그린 뒤 메모를 입력하고 PNG를 저장하는 모습](docs/assets/demo-workflow.gif)

[전체 작업 영상 · 12초 MP4](docs/assets/demo-workflow.mp4) · [작업 화면](docs/assets/demo-workspace.png) · [저장한 주석 PNG](docs/assets/demo-annotated-export.png)

브라우저 버전의 **영상·이미지 툴** 프로파일에서 화살표의 시작점이 여우에 자동으로 연결됩니다. 아래는 Mode 0에서 만든 지시문의 일부입니다.

```text
- 1) [대상 지정 / 라쏘] 위치: 중앙 (13.3%, 24.4%, 45.0%×32.7%) · 메모: "붉은여우"
- 2) [피사체 이동 / 화살표] 1번 대상에서 오른쪽 아래(46.72°, 대각선 대비 20.1%) 지시 · 메모: "눈 속으로 다이빙"
[전체 메모] 카메라는 고정. 여우가 착지할 때 눈가루가 튀게 해 주세요.
```

사진 제공 [NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [이용 조건](NOTICE)

## 지원 환경

- **1차 타깃 플랫폼**: Windows + macOS 동시 지원 (Tauri v2 · React/TypeScript · Rust)
- **주력 코딩 에이전트 5종**: Codex, Claude Code, Antigravity, OpenCode, Kiro
- **프라이버시 기본값**: 오프라인 **Mode 0** 기본(외부 전송 OFF), 수동 사각형 가리기(`redact`), BYOK API 키 OS 키체인 저장, 구독 CLI 5종 Opt-in(연결·검증·동의 후 기본 `Enter` 선택 가능)
- **라이선스**: **Apache-2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE) · https://github.com/bunnyloop7)

---

## ✨ 핵심 기능

- **캡처 3모드 + 마지막 선택 기억**: 사각 영역 드래그(최초 기본) · 창 영역 호버 크롭 · 화면 전체 전환 지원.
- **도형 자동 판별 + 즉시 전환**: 열린 경로는 끝점 자동 화살표, 닫힌 경로는 사각형·원·라쏘 자동 판별(`Tab`으로 손실 없이 즉시 전환, 물리 px 기준 정확한 각도·8방위·길이 비율 계산).
- **불변 번호 배지 & 명시적 대상 연결**: 도형 삭제 시 번호 재부여를 막아 메모 상호 참조를 보호하며, 화살표 시작/도착 대상(`from_ids`/`to_ids`)을 자동 연결하고 수동 교정할 수 있습니다.
- **수동 민감 영역 가리기 (`R`)**: 크롭으로 가리기 어려운 메신저·API 키 영역을 불투명 박스로 픽셀에 직접 베이킹합니다.
- **한글 IME 안전 UX**: `event.code` 기반 단축키와 `isComposing || keyCode === 229` 가드로 한글 조합 중 `Enter` 오복사를 방지합니다.
- **3단 백엔드 구조**:
  - **Mode 0 (기본)**: 무료·오프라인 즉시 변환 (`drawprompt-format: 1`, 한국어/영어, 스킬 미설치 환경 자기완결 텍스트 기본).
  - **Mode 1 (BYOK API / Ollama)**: OpenAI-compatible(Ollama 포함), Gemini, Anthropic 어댑터 + OS 키체인 격리.
  - **Mode 2 (구독 CLI 5종 Opt-in)**: Codex, Claude Code, Antigravity, OpenCode, Kiro — OAuth/auth 추출 금지, `.cmd`/`.ps1` shim 차단, 연결·검증·동의 통과 후 기본 `Enter` 백엔드 선택 가능.

---

## 🚀 빠른 시작 (Development)

```powershell
npm ci
npm test
npm run dev:harness
```

Tauri v2 데스크톱 앱 실행 (Node.js 22+ 및 Rust stable 필요):

```powershell
npm run dev:desktop
```

자세한 서명 상태, macOS Gatekeeper / 화면 녹화 권한 안내는 [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md)를 참고하세요.

---

## 📚 문서 목차

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — 제품 목표, KPI, 캡처 3모드·캔버스 입력/IME/Undo·수동 가리기·출력 프로파일
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 성능·상태 머신, TS 코어 vs Rust 소유권, 기하 JSON v1 규격 및 계약 14종
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 3단 백엔드(Mode 0 / Mode 1 / Mode 2), 보안 격리, `프로파일 × Mode` 출력 표
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 내부 수직 조각 순서(Slice 0~4), 단계별 실기기 통과 기준, 확정 결정 원장
5. [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) — Windows/macOS 설치·서명 상태·화면 녹화 권한 복구 안내
6. [skills/drawprompt/INSTALL_GUIDE.md](skills/drawprompt/INSTALL_GUIDE.md) — 5종 코딩 에이전트 번들 스킬 수동 설치 안내
7. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — 작업 현황, 자동 검증 결과 및 중단·재개 가이드

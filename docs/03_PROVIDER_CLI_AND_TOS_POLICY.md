# 03. Provider / Local CLI Policy, Privacy & Output Matrix

## 1. 3단 백엔드 구조 및 기본 `Enter` 선택 규칙

| 모드 | 이름 | 최초 기본값 | 기본 `Enter` 선택 조건 | 약관·프라이버시·비용 특성 |
| :--- | :--- | :--- | :--- | :--- |
| **Mode 0** | **규칙 기반 즉시 변환** | **기본값 (항상 활성)** | 설치 직후 기본 | 무료·완전 오프라인·외부 화면 전송 없음 |
| **Mode 1** | **BYOK API / Ollama** | 비활성 | `adapter_support` + `connection_status` + `user_consent` 충족 후 선택 가능 | 공식 API(OS 키체인)/로컬 Ollama. 무료 티어 약관(예: Gemini 무료 티어 기밀 제한) 및 Ollama 클라우드 모델 구분 고지 필수 |
| **Mode 2** | **Local CLI (구독 CLI 5종)** | **Opt-in (기본 OFF)** | `adapter_support` + `connection_status` + `user_consent` 충족 후 선택 가능 | 공식 CLI 단발 호출 전용. OAuth/auth 추출 금지·약관 확인 필수. 외부 사유로 검증 실패한 CLI는 `Unsupported` 처리(타 기능·v1.0 공개 비차단) |

### 1.1 진단, 동의, 실행의 구분

- Mode 1에서 제공사, URL, `model_id`, 로컬 여부와 제한 시간을 저장한다. 원격은 HTTPS, HTTP는 루프백에서만 허용한다. URL의 자격 증명·쿼리·프래그먼트는 거부한다. 키는 제공사와 엔드포인트별 OS 키체인에 저장하고 키를 변경하면 검증과 동의를 초기화한다.
- Mode 2에서 내장 CLI와 선택적 `model_id`를 지정한다. 앱의 현재 어댑터 표에서 Claude Code는 `Experimental`, Codex·Antigravity·OpenCode·Kiro는 `Unsupported`다. 설치 확인 성공만으로 등급을 올리지 않는다. 따라서 이 버전에서 기본 `Enter`가 가능한 Mode 2 어댑터는 없다.
- 무료 진단은 모델을 호출하지 않는다. API 설정·키 유무와 로컬 서버 연결 또는 CLI 경로·버전을 확인한다. 실호출 검토 버튼이 `request_doctor_approval`로 대상에 묶인 2분짜리 일회용 승인을 요청한다. 토큰·구독 한도 고지 후 사용자가 별도 승인 버튼을 눌러야 `run_doctor_live`로 합성 이미지를 한 번 보낸다. 이 진단은 사용자 캡처 전송에 동의한 것으로 간주하지 않는다.
- 수동 분석에는 `supported` 또는 `experimental`, 무료 진단 통과(`binary_found`) 또는 유효한 `verified`, 대상·모델·정책 버전이 맞는 동의가 필요하다. 기본 `Enter`는 `supported`와 현재 fingerprint가 일치하는 `verified` 및 유효한 동의가 모두 필요하다. UI에서 선택과 실행을 제한하고 Rust가 실행 전에 다시 확인한다.

---

## 2. 보안·격리 및 Local CLI 연동 정책

### 2.1 절대 금지 원칙 (기술적 가드레일)
1. **토큰·세션 비접근 및 키체인 격리**: OAuth 토큰, `auth.json`, 브라우저 쿠키 추출·중계를 전면 금지한다. Mode 1 BYOK 키는 OS 키체인에만 저장한다.
2. **임의 코드 실행 및 `Custom` CLI 금지**: 실행 파일 식별과 인수 조립은 Rust 내장 어댑터가 소유한다. `presets.json`은 허용된 `adapter_id`, 검증된 `model_id`, 타임아웃 등 데이터만 담는다.
3. **Windows `.cmd`/`.ps1` shim 실행 금지 & 인수 주입 방어**:
   - Windows `.cmd`/`.ps1` shim은 `cmd.exe` 인자 재해석 위험이 있으므로 실행을 금지한다. 네이티브 `.exe` 또는 `node.exe + 엔트리 스크립트`로 직접 해석하며, 해석 불가 시 `Unsupported` 처리한다.
   - `model_id`는 허용 문자 정규식(`^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$`, `-` 시작 금지)으로 검증하고 `--model=<id>` 형식을 우선한다.
   - 사용자 메모와 프롬프트는 `argv`가 아니라 `stdin`으로 전달한다.
4. **도구 0개 원칙 + 전역 설정/MCP/hooks 격리**:
   - 작업 폴더 격리만으로는 `claude -p`/`codex exec`의 사용자 전역 지침·MCP 서버·hooks·플러그인 로딩을 막을 수 없다.
   - 이미지를 직접 첨부하고 **도구를 0개(완전 비활성)**로 실행하며 사용자 전역 설정·MCP·hooks를 불러오지 않는 어댑터만 `Supported`로 승격한다. (`--allowedTools "Read"`처럼 도구가 열려 있는 경로는 `Supported` 불가)
5. **신뢰 경계 고정**: Mode 1·2 결과에서도 **`[관측 정보]`는 Mode 0 결정론적 결과로만 채우고 외부 모델은 `[해석]`만 생성**하며, 복사 전 미리보기를 제공한다.
6. **무인 반복 루프 금지**: 사용자의 명시적 캡처 확정 동작당 1회만 실행한다.

### 2.2 구독 CLI 어댑터 5종 검증 게이트 (7대 증거)

어댑터 `adapter_support = Supported` 승격에는 아래 **7개 증거**가 필요하다:
`① 공식 비대화형 인터페이스 · ② 약관·인증 경계 고지 · ③ Win/macOS 실측 버전 · ④ 이미지 직접 전달 성공 · ⑤ 도구 0개(실행 차단) 실측 · ⑥ 취소·타임아웃·프로세스 종료 실측 · ⑦ 사용자 전역 설정·MCP·hooks 미로딩 실측`

| 대상 CLI | 비대화형 인터페이스 | 이미지 전달 및 주요 리스크 (2026-12 조사 기준) |
| :--- | :--- | :--- |
| **Codex (`codex`)** | `codex exec` | `--image` 지원. 빈 임시 디렉터리에서 Git 요구 조건 우회 안전성, 복수 설치 경로 고정, 전역 설정·MCP 미로딩 실측 필요 |
| **Claude Code (`claude`)** | `claude -p` | 제3자 앱의 `claude -p` 호출은 약관 회색지대·구독 한도 차감 주의 고지 필수. `--allowedTools "Read"`는 도구 차단이 아니므로 도구 0개 + 전역 설정/hooks 차단 플래그 실측 필수 |
| **Antigravity (`agy`)** | `agy -p --output-format json` | non-TTY 서브프로세스 stdout 누락(#76)·무한 대기(#318) 및 headless 이미지 전달 실측 필수. 제3자 호출 약관 확인 필요 |
| **OpenCode (`opencode`)** | `opencode run` | `--file` 지원. 외부 디렉터리·전역 설정·도구 차단 및 `.cmd`/`.ps1` shim 대신 직접 실행 경로 확인 필요 |
| **Kiro (`kiro-cli`)** | `kiro-cli chat --no-interactive` | 이미지 바이너리 전달 가능 여부, 도구 차단, AWS 서비스 약관상 개인/무료 계정 콘텐츠 보존 조건 고지 확인 필요 |

### 2.3 외부 전송 및 구독 CLI 1회 고지·동의 요건 (`user_consent`)
Mode 1(로컬 서버 포함)과 Mode 2 모두 최초 전송 전 동의가 필요하다. 대상·모델·정책 버전이 바뀌면 동의 유효성을 다시 검사한다.
1. 크롭·가리기(`redact`) 후의 전송 PNG와 프롬프트를 미리 보여 주고 제공사·모델·엔드포인트 또는 CLI를 표시한다. 로컬 경로와 `__TEMP_PNG_PATH__`는 외부 요청 및 미리보기에 포함하지 않는다. 외부 전송용 PNG는 Rust가 마스크를 불투명하게 다시 적용해 메타데이터 없이 인코딩한다.
2. `draw2prompt`는 OAuth/auth 로그인 정보를 읽거나 중계하지 않으며, 사용자가 직접 로그인해 둔 공식 CLI를 캡처 확정당 1회 실행함을 안내한다.
3. 각 제공사의 최신 약관·구독 한도·개인정보 처리 정책을 사용자가 직접 확인하고 사용해야 함을 명시한다.
4. `doctor` 실호출 진단은 토큰·구독 한도를 소비할 수 있음을 사전 고지하고 별도 승인을 받는다.
5. `adapter_support` + `connection_status` + `user_consent` 3조건 충족 후에만 기본 `Enter` 분석 백엔드 선택을 활성화한다.

---

## 3. 통합 출력 매트릭스 (`프로파일 × Mode`)

오버레이 상단에 현재 활성 프로파일, `Enter` 동작, 외부 전송 대상(OFF / 모델명)을 항상 표시한다.

| 출력 프로파일 | Mode 0 (기본 / 오프라인) — `Enter` | Mode 0 — `Shift+Enter` | Mode 1 · Mode 2 (연결 후 기본 선택 시) — `Enter` | Mode 1 · Mode 2 — `Shift+Enter` |
| :--- | :--- | :--- | :--- | :--- |
| **로컬 코딩 에이전트** (Codex, Claude Code, Antigravity, OpenCode, Kiro 터미널/IDE) | Mode 0 구조화 텍스트(`drawprompt-format: 1`, 스킬 토글 ON 시 호스트 접두어) + 임시 주석 PNG 경로(WSL 옵션) | 주석 이미지(메모 라벨 포함) | 분석 결과(Mode 0 `[관측 정보]` 고정 + 모델 `[해석]`, 스킬 토글 ON 시 접두어) + PNG 경로 | 외부 호출 없이 Mode 0 즉시 복사 |
| **GUI / 웹 에이전트 · 채팅 VLM** | 주석 이미지(도형별 메모 라벨 렌더링, 기본 ON) | Mode 0 구조화 텍스트 (채팅 VLM 영상 프롬프트 변환 템플릿 포함) | 분석 결과 텍스트 + 필요 시 주석 이미지 재복사 버튼 | 외부 호출 없이 Mode 0 주석 이미지 즉시 복사 |
| **외부 AI 영상·이미지 생성 툴** | 채팅 VLM 변환용 Mode 0 구조화 텍스트 (무비용 중간안) | 주석 이미지 | 접두어·파일 경로를 제외한 순수 자연어 프롬프트 텍스트(4언어 선택) | 외부 호출 없이 Mode 0 텍스트 즉시 복사 |

### 3.1 Mode 0 표준 출력 형식 예시 (`drawprompt-format: 1`, 스킬 토글 OFF 기본)
```text
drawprompt-format: 1
[언어] ko
[참고 이미지] C:\Users\<user>\AppData\Local\draw2prompt\tmp\cap_01JEXAMPLE.png
[작업 요청] 아래 주석 이미지와 관측된 기하 정보를 바탕으로 수정 의도를 해석해 주세요. 모호한 항목은 먼저 확인한 뒤 진행하세요.
[관측 정보]
- 1) [대상 지정 / 라쏘] 위치: 좌중단 (8.0%, 30.0%, 10.0%×22.0%) · 메모: "인물"
- 2) [피사체 이동 / 화살표] 1번 대상에서 오른쪽(2.21°, 대각선 대비 24.2%)으로 이동 · 메모: "천천히 이동"
[전체 메모] 카메라는 고정
[가려진 영역] 민감 정보 보호를 위해 1개 영역이 가려졌습니다.
[실행 조건] 대상·행동이 모호하거나 충돌하면 실행 전 반드시 확인합니다.
```
- **스킬 설치됨 토글 ON 시**: 첫 줄 위에 호스트별 호출 접두어(Claude Code `/drawprompt`, Codex `$drawprompt`, 기타 에이전트 확인된 형식)를 추가한다.
- 기본 출력은 영어(`en`)다. 중국어 간체(`zh`), 일본어(`ja`), 한국어(`ko`)에서도 동일한 구조로 라벨·실행 정책·오류 안내를 표시한다.
- Mode 1·2 결과는 정상 완료 시에도 검토 후 복사한다. 분석 중 클립보드가 변경됐거나 변경 여부를 확인할 수 없으면 `CLIPBOARD_CONFLICT`로 보관한다. 수동 복사 전에는 기존 클립보드를 그대로 둔다.
- **분석 실패·취소·`CLIPBOARD_CONFLICT` 시**: 기존 클립보드를 자동 덮어쓰지 않고, 작업·결과를 보존한 채 수동 복사 또는 Mode 0 폴백 버튼을 제공한다.

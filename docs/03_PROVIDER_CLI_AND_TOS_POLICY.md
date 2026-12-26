# 03. Provider / Local CLI Policy, Privacy & Output Matrix

## 1. 3단 백엔드 구조 및 기본 `Enter` 선택 규칙

| 모드 | 이름 | 최초 기본값 | 기본 `Enter` 선택 조건 | 약관·프라이버시·비용 특성 |
| :--- | :--- | :--- | :--- | :--- |
| **Mode 0** | **규칙 기반 즉시 변환** | **기본값 (항상 활성)** | 설치 직후 기본 | 무료·완전 오프라인·외부 화면 전송 없음 |
| **Mode 1** | **BYOK API / Ollama** | 비활성 | `adapter_support` + `connection_status` + `user_consent` 충족 후 선택 가능 | 공식 API(OS 키체인)/로컬 Ollama/OpenCode Zen·Go. 무료 티어 약관(예: Gemini 무료 티어 기밀 제한) 및 Ollama 클라우드 모델·OpenCode 무료 모델 구분 고지 필수 |
| **Mode 2** | **Local CLI (구독 CLI 4종)** | **Opt-in (기본 OFF)** | `adapter_support` + `connection_status` + `user_consent` 충족 후 선택 가능 | 공식 CLI 단발 호출 전용. OAuth/auth 추출 금지·약관 확인 필수. 4종(Codex·Claude Code·Antigravity·OpenCode) 모두 `Experimental`(격리 실행). Kiro는 직접 이미지 첨부 플래그가 없어 Mode 0 전용. 격리 플래그가 사라지거나 검증 실패한 CLI는 실행을 거부한다 |

### 1.1 진단, 동의, 실행의 구분

- Mode 1에서 제공사, URL, `model_id`, 로컬 여부와 제한 시간을 저장한다. 원격은 HTTPS, HTTP는 루프백에서만 허용한다. URL의 자격 증명·쿼리·프래그먼트는 거부한다. 키는 제공사와 엔드포인트별 OS 키체인에 저장하고 키를 변경하면 검증과 동의를 초기화한다.
- Mode 2에서 내장 CLI와 선택적 `model_id`를 지정한다. 앱의 현재 어댑터 표에서 4종(Codex·Claude Code·Antigravity·OpenCode)이 `Experimental`이다. Kiro(`kiro-cli`)는 직접 이미지 첨부 플래그가 없고 `--trust-tools=fs_read`가 샌드박스 밖 경로까지 허용하므로 Mode 2에서 제외하고 Mode 0(오프라인 복사)으로만 지원한다. 각 CLI의 `--help`에 격리 플래그가 있는지 확인한 뒤 §2.2의 인수로만 실행한다. `Supported` 승격은 여전히 7대 증거가 필요하며 설치 확인만으로 등급을 올리지 않는다.
- 무료 진단은 모델을 호출하지 않는다. API 설정·키 유무와 로컬 서버 연결 또는 CLI 경로·버전·도움말의 격리 플래그를 확인한다. 실호출 검토 버튼이 `request_doctor_approval`로 대상에 묶인 2분짜리 일회용 승인을 요청한다. 토큰·구독 한도 고지 후 사용자가 별도 승인 버튼을 눌러야 `run_doctor_live`로 합성 이미지를 한 번 보낸다. 이 진단은 사용자 캡처 전송에 동의한 것으로 간주하지 않는다.
- 수동 분석에는 `supported` 또는 `experimental`, 무료 진단 통과(`binary_found`) 또는 유효한 `verified`, 대상·모델·정책 버전이 맞는 동의가 필요하다. 기본 `Enter` 조건은 모드별로 다르다.
  - Mode 1: `supported`, 현재 fingerprint가 일치하는 `verified`, 유효한 동의가 모두 필요하다.
  - Mode 2: 실행 가능한 어댑터(`supported`/`experimental`), 무료 진단 통과(`binary_found`) 또는 fingerprint가 일치하는 `verified`, 유효한 동의가 모두 필요하다. 실호출 `doctor`는 선택 사항이다. 사용자가 진단 후 동의한 CLI만 기본 `Enter`로 고를 수 있다.
  - UI에서 선택과 실행을 제한하고 Rust가 실행 전에 다시 확인한다. CLI 키를 저장하거나 지우면 그 CLI의 진단·동의를 초기화하고, 그 CLI가 기본 `Enter`였다면 Mode 0으로 되돌린다.

### 1.2 Mode 1 제공사·프리셋·모델 목록

| 프리셋 | `provider_kind` | 엔드포인트 | 모델 ID | 모델 목록(무료, 생성 호출 없음) |
| :--- | :--- | :--- | :--- | :--- |
| Ollama (로컬) | `openai_compatible` | `http://127.0.0.1:11434/v1/chat/completions` | 자유 | `/v1/models`, 실패 시 `/api/tags`(티어 `local`) |
| OpenAI | `openai_compatible` | `https://api.openai.com/v1/chat/completions` | 자유 | `/v1/models`(키가 있으면 Bearer) |
| Google Gemini | `gemini` | `https://generativelanguage.googleapis.com/v1beta` | 자유 | `/v1beta/models`(`generateContent` 지원 모델만, 키 필수) |
| Anthropic | `anthropic` | `https://api.anthropic.com/v1/messages` | 자유 | `/v1/models`(키 필수) |
| OpenCode Zen | `opencode` | `https://opencode.ai/zen/v1/chat/completions` | `opencode/<id>` | `/zen/v1/models`(공개 카탈로그, 티어 `zen`/`zen_free`) |
| OpenCode Go | `opencode_go` | `https://opencode.ai/zen/go/v1/chat/completions` | `opencode-go/<id>` | `/zen/go/v1/models`(공개 카탈로그, 티어 `go`/`go_free`) |

- `get_mode1_provider_presets`가 위 표를 돌려준다. `list_mode1_models`는 저장된 설정 또는 입력 설정으로 목록을 받아 `ModelListResult { source, models[{id, name, tier, supports_image}], notes }`로 돌려준다. `model_id` 정규식을 통과하지 못한 항목은 버린다.
- **첫 연결 순서**는 프리셋 선택 → 필요한 키 저장 → 모델 불러오기 → 모델 선택 또는 직접 입력 → 설정 저장이다. `has_mode1_api_key`·`save_mode1_api_key`·`clear_mode1_api_key`는 선택 인수 `presetId`가 있으면 Rust 내장 프리셋으로 계정을 정한다. 알 수 없는 ID는 거부한다. 인수가 없으면 종전처럼 저장된 설정을 쓴다. 사용자 지정 주소는 모델 ID와 함께 먼저 저장한다. 키를 먼저 등록해도 활성 대상은 바뀌지 않는다.
- 목록에서 `supports_image`의 참·거짓·정보 없음을 구별한다. 정보 없음은 이미지 지원을 보장하지 않는다. 목록이 비어도 ID를 입력할 수 있다. 진단·실호출·전송 동의는 별도 동작이다.
- OpenCode Zen과 Go는 같은 키 체계라도 다른 제공사로 취급한다. `opencode/` 모델을 Go에, `opencode-go/` 모델을 Zen에 쓰면 저장과 진단 단계에서 거부한다. 무료 모델은 `_free` 티어로 구분한다.
- OpenCode 호출은 카탈로그의 모델별 API를 따른다. `chat-completions` 모델은 `<base>/chat/completions`(Bearer), Anthropic 계열 `messages` 모델은 `<base>/messages`(`x-api-key`)로 보낸다(Go 예: `https://opencode.ai/zen/go/v1/messages`). `responses`·`generate-content` 전용 모델은 목록에서 빼고 호출을 거부한다. 이미지 입력 여부는 `supports_image`로 표시하며 이미지 입력이 없는 모델은 호출을 거부한다. 카탈로그를 받지 못하면 `chat/completions`로 시도한다.
- 무료 진단과 전송 미리보기는 같은 공개 카탈로그를 키 없이 조회한다(모델 호출 없음). 카탈로그를 받지 못했거나 카탈로그에 입력 형식 정보가 없으면 "이미지 지원 미확인" 경고만 보여 주고 막지 않는다. 카탈로그가 모델을 제외하면(목록에 없음·이미지 미지원·호출할 수 없는 API) 진단이 `failed`가 된다.

---

## 2. 보안·격리 및 Local CLI 연동 정책

### 2.1 절대 금지 원칙 (기술적 가드레일)
1. **토큰·세션 비접근 및 키체인 격리**: OAuth 토큰, `auth.json`, 브라우저 쿠키 추출·중계를 전면 금지한다. Mode 1 BYOK 키와 Mode 2 CLI별 API 키는 OS 키체인에만 저장한다. Mode 2 키는 저장된 경우에만 그 CLI 자신의 키 환경변수(§2.2)에 주입하고, 다른 CLI 변수나 `argv`에는 넣지 않는다. 키가 없으면 사용자가 직접 로그인해 둔 CLI 인증을 그대로 쓴다.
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

### 2.2 구독 CLI 어댑터 4종 검증 게이트 (7대 증거)

어댑터 `adapter_support = Supported` 승격에는 아래 **7개 증거**가 필요하다:
`① 공식 비대화형 인터페이스 · ② 약관·인증 경계 고지 · ③ Win/macOS 실측 버전 · ④ 이미지 직접 전달 성공 · ⑤ 도구 0개(실행 차단) 실측 · ⑥ 취소·타임아웃·프로세스 종료 실측 · ⑦ 사용자 전역 설정·MCP·hooks 미로딩 실측`

모든 CLI는 빈 임시 샌드박스(`draw2prompt_cli_<uuid>`)를 작업 폴더로 실행한다. 사용자 프롬프트와 메모는 `argv`에 넣지 않는다(`codex`·`claude`·`opencode`는 `stdin`, `agy`는 샌드박스 안 `prompt.txt`). Claude Code를 뺀 CLI는 재정화·재인코딩한 PNG를 샌드박스의 `input.png`로 쓴다. 실행이 끝나면 프로세스 트리 종료를 확인하고 샌드박스를 지운다. 아래 인수는 2026-12-17 Windows 설치본의 `--help` 및 저비용 실호출 프로브로 확인했다(`codex-cli 0.178.0`, Claude Code `2.1.345`, `agy 1.5.32`, `opencode 1.19.6`).

| 대상 CLI | 실행 인수 (`model_id`는 선택, `--model=<id>`) | 이미지 전달 | 키 환경변수 | 모델 목록(무료) | 남은 한계 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Codex (`codex`)** | `exec --json --color never --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check --disable <shell_tool·unified_exec·apps·plugins·hooks·memories·browser_use·computer_use·in_app_browser> --image=input.png` | `--image` 첨부 | `CODEX_API_KEY`, `OPENAI_API_KEY` | 키 있으면 OpenAI `/v1/models`, 없으면 `codex debug models` | 인증 유지를 위해 `CODEX_HOME`을 바꾸지 않아 전역 `AGENTS.md`가 읽힐 수 있다. `unified_exec`은 비활성 요청이 받아들여지나 `features list`에 켜짐으로 남는다. JSONL의 도구 item(`command_execution`, `file_change`, `mcp_tool_call`, `web_search`, `web_fetch`, `fetch`, `read_url`, `http_request`, `*_call` 등)·오류 이벤트·형식 없는 item이 보이면 결과를 버린다 |
| **Claude Code (`claude`)** | `-p --input-format stream-json --output-format stream-json --verbose --tools "" --strict-mcp-config --safe-mode --disable-slash-commands --no-session-persistence` | `stdin` 이미지 블록 | `ANTHROPIC_API_KEY` | 키 있으면 Anthropic `/v1/models`, 없으면 별칭(`sonnet`·`opus`·`haiku`) | 제3자 앱 호출은 약관 회색지대·구독 한도 차감 고지 필수. `init` 이벤트 도구·MCP 0개와 `assistant` 메시지의 `tool_use` 부재를 매 실행 확인한다. `--no-session-persistence`로 요청과 이미지를 로컬 대화 기록에 남기지 않는다(2026-12-26 macOS 2.1.352 실호출로 확인) |
| **Antigravity (`agy`)** | `--sandbox --disable-slash-commands --output-format=json -p "<고정 안전 안내>"` (`prompt.txt`·`input.png`는 빈 샌드박스에 배치) | 샌드박스 `input.png` 참조 | `GEMINI_API_KEY` | `agy models` | `--sandbox` 안에서 `prompt.txt`와 `input.png`를 읽어 JSON(`status`/`response`)으로 답한다. JSON 출력에 개별 도구 호출 목록이 포함되지 않으므로 도구 미사용을 구조적으로 증명할 수 없다(동의 화면에 명시). 기록을 끄는 옵션이 없어 요청과 이미지(가리기 적용본)가 `agy`의 로컬 대화 기록에 남는다. `agy conversations clean`으로 대화를 지워도 첨부 이미지 폴더는 남았다(2026-12-26 macOS 1.6.1) |
| **OpenCode (`opencode`)** | 1.x는 `run --pure --format json --file=input.png`, 2.6.4는 `run --standalone --agent=draw2prompt --title=draw2prompt --format json --file=input.png` | `--file` 첨부 | `OPENCODE_API_KEY` | 1.x는 제공사별 상세 조회, 2.6.4는 `models --standalone` 결과에서 Zen과 Go만 추출 | 1.x는 `XDG_CONFIG_HOME` 분리 및 `OPENCODE_CONFIG_CONTENT` 권한 거부, 2.6.4는 아래 전용 정책을 검증한다 |

- **OpenCode 2.6.4**는 매번 전용 서버와 임시 세션 DB를 쓴다. CLI가 시스템 메시지에 작업·임시 경로를 자동으로 덧붙이므로 Windows에서는 사용자 프로필 밖의 `ProgramData` 아래 소유자 전용 폴더를, macOS에서는 `/private/tmp` 아래 권한 `0700` 폴더를 사용한다. 무작위 임시 경로와 운영체제 정보는 CLI가 추가할 수 있다.
- `XDG_CONFIG_HOME`과 임시 경로를 분리하고 프로젝트 설정 탐색을 끈다. 모든 권한을 기본 설정과 전용 에이전트 양쪽에서 거부하고 도구·MCP·플러그인·스킬·웹 검색 정책도 거부한다. 공유·스냅샷·업데이트는 끈다. 제공사 로그인은 유지한다. `debug config --standalone` 결과가 생성한 문서와 일치하고 다른 설정 출처가 없을 때만 이미지·키를 전달한다.
- 2.6.4는 JSON의 시작·텍스트·추론·정상 종료만 허용한다. 도구 요청은 거부된 경우도 포함해 결과를 폐기한다. 1.x는 명시적으로 거부된 도구 요청만 허용한다. 알 수 없는 버전이나 격리 검증 실패 시 옵션을 줄이거나 다른 버전으로 재시도하지 않는다. 2.6.4 목록은 가격이나 이미지 지원을 알려 주지 않아 무료 여부와 이미지 지원을 추정하지 않는다.
- **Kiro (`kiro-cli`) 제외 사유**: 직접 이미지 첨부 CLI 플래그가 없고, `--trust-tools=fs_read`를 켜면 작업 폴더 밖의 임의 로컬 파일까지 프롬프트 인젝션으로 읽힐 수 있어 Mode 2에서 제외했다(Mode 0 오프라인 복사 호스트로는 유지). 향후 `kiro-cli`가 직접 이미지 첨부 또는 구조적 도구 차단을 지원하면 재검토한다.
- `save_mode2_api_key`·`clear_mode2_api_key`·`has_mode2_api_key`는 CLI별 키체인 항목(`mode2:<host>`)을 다룬다. `list_mode2_models`는 키가 있는 Codex·Claude는 공식 API를, 그 밖에는 CLI 목록 명령을 쓰고, 실패하면 별칭 또는 빈 목록과 사유를 돌려준다. 목록 명령도 샌드박스·환경변수 허용목록·Job Object/PGID 종료를 그대로 적용한다.
- 설정에서 OpenCode는 Zen(`zen`, `zen_free`)과 Go(`go`, `go_free`)로 그룹을 나누고 필터를 제공한다. 필터만 바꿔서는 선택한 모델이 바뀌지 않는다. 목록에서 선택하면 전체 ID가 입력되고, 직접 수정하거나 비워 CLI 기본 모델을 사용할 수 있다. 키 입력란을 비워도 저장된 키는 유지된다. CLI 로그인으로 돌아가려면 저장한 키를 삭제하고 다시 진단·동의한다.
- Mode 1과 Mode 2 모두 키 저장·삭제 시 설정에 키 존재 여부(`api_key_stored`), 세대(`api_key_generation`), 비밀이 아닌 SHA-256 다이제스트 접두어(`api_key_digest`)를 먼저 기록·저장한 뒤 키체인을 바꾼다. 설정을 저장하지 못하면 키체인을 건드리지 않는다. 세 값이 지문에 들어가므로 OS 키체인에서 키 값만 외부 교체돼도 무료 진단 및 실행·실호출 직전 검사에서 이전 `verified`와 동의가 즉시 무효가 된다.
- `update_mode2_config`와 `save_settings`는 CLI를 바꾸면서 모델을 그대로 두면 이전 CLI의 모델을 비운다(CLI 기본 모델). OpenCode 모델 ID는 `provider/model`이며 2.6.4는 `provider/model#variant`도 실행한다. 예를 들어 `opencode-go/deepseek-v4.1-flash#high`로 추론 수준을 지정한다. 모델 ID 전체가 동의와 검증의 기준이다.
- 실호출 진단(`run_doctor_live`, Mode 1·2 공통)은 빨강·초록·파랑 중 무작위로 고른 색 사각형의 합성 PNG를 보낸다. 응답이 그 색(영어 단어·4언어 색 이름; 영어 부정 구문 제외, CJK 한자 복합어 오탐 방지)을 말하고 다른 탐침 색을 긍정하지 않을 때만 `verified`로 둔다. 그 밖에는 `failed`로 두고 사유와 응답 앞부분(120자)을 근거로 남겨 설정 화면에 보여 준다.
- 무료 진단(`diagnose_cli_fast`, `diagnose_cli` 예제 포함)은 `--version` 뒤에 각 CLI의 도움말(Codex `exec --help`, OpenCode `run --help`, 그 밖은 `--help`)에 위 격리 플래그가 모두 있는지 확인하고, 하나라도 없으면 `failed`로 둔다. 실행 직전 설치 재확인도 같은 진단을 다시 하므로 격리 플래그가 사라진 버전으로는 실행하지 않는다.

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

# `drawprompt` 번들 스킬 수동 설치 및 에이전트별 사용 안내 (v1.0)

`draw2prompt`는 스킬을 설치하지 않은 상태에서도 바로 사용할 수 있도록 기본값으로 **"스킬 설치됨" 토글을 OFF(자기완결 텍스트 출력)**로 둡니다.
아래 안내에 따라 사용 중인 코딩 에이전트에 `skills/drawprompt/SKILL.md`를 설치한 뒤, 설정에서 해당 프로파일의 **"스킬 설치됨"** 토글을 켜면 에이전트별 호출 접두어가 자동으로 붙습니다.

## 에이전트 5종별 호출 형식 및 설치 위치 참고

| 에이전트 | 호출 접두어 (스킬 ON 시) | 설치 방법 요약 |
| :--- | :--- | :--- |
| **Claude Code** | `/drawprompt` | 프로젝트 `.claude/skills/drawprompt/SKILL.md` 또는 사용자 `~/.claude/skills/drawprompt/SKILL.md`에 `SKILL.md` 복사 |
| **Codex (CLI / IDE)** | `$drawprompt` | Codex 스킬 디렉터리(프로젝트 또는 사용자 스킬 폴더)에 `drawprompt/SKILL.md` 배치 후 `$drawprompt` 또는 `/skills`로 호출 |
| **Antigravity (`agy`)** | `/drawprompt` | 워크스페이스 `.agents/skills/drawprompt/SKILL.md` 또는 전역 스킬 폴더에 복사 |
| **OpenCode** | `/drawprompt` | OpenCode 스킬/명령 설정 경로에 `drawprompt/SKILL.md` 배치 (환경별 버전에 따라 확인 필요) |
| **Kiro** | `/drawprompt` | Kiro 프로젝트 지침/스킬 경로에 `drawprompt/SKILL.md` 배치 (환경별 버전에 따라 확인 필요) |

> **안전 안내**: `draw2prompt` v1.0은 사용자의 에이전트 설정 폴더를 자동으로 덮어쓰지 않습니다. 기존 스킬 파일이 있다면 백업한 뒤 수동으로 추가하세요.

## 에이전트 연결(MCP) 등록과 제거 (v1.2, 미릴리스)

스킬 없이도 에이전트가 최근 복사 결과를 직접 읽게 하는 선택 기능입니다. 게시된 설치 파일에는 없고 `work/1.2.0` 소스로 빌드한 앱에만 있으며 기본값은 꺼짐입니다. 켜기·끄기와 macOS·Windows 주의 사항은 [설치·권한 안내 §4](../../docs/INSTALL_AND_PERMISSIONS.md)에 있습니다.

1. 앱의 **설정 → 에이전트 연결 (MCP)**에서 동의하고 켭니다.
2. 설정 화면의 등록 명령을 **복사**해 터미널에서 실행합니다. `<앱>`은 앱이 채워 주는 실행 파일 절대 경로입니다.
3. 아래 확인 명령으로 저장된 실행 파일이 `<앱>`이고 인수가 `--mcp-stdio` 하나인지 봅니다.
4. 그만 쓰려면 제거 명령을 실행하고 앱에서도 기능을 끕니다.

| 에이전트 | 등록(앱이 복사해 주는 형식) | 확인 | 제거 |
| :--- | :--- | :--- | :--- |
| **Codex** | `codex mcp add draw2prompt -- <앱> --mcp-stdio` | `codex mcp get draw2prompt` | `codex mcp remove draw2prompt` |
| **Claude Code** | `claude mcp add --scope user draw2prompt -- <앱> --mcp-stdio` | `claude mcp get draw2prompt` | `claude mcp remove --scope user draw2prompt` |
| **Antigravity (`agy`)** | `agy mcp add draw2prompt -- <앱> --mcp-stdio` | `agy mcp --help`로 확인 | `agy mcp --help`로 확인 |
| **OpenCode** | `opencode mcp add --global draw2prompt -- <앱> --mcp-stdio` | `opencode mcp list` | `opencode mcp --help`로 확인 |
| **Kiro** | `kiro-cli mcp add --name draw2prompt --scope global --command <앱> --args=--mcp-stdio` | `kiro-cli mcp list` | `kiro-cli mcp remove --name draw2prompt --scope global` |

> 등록 형식은 macOS 설치본의 각 CLI 도움말로 확인했지만 실제로 등록해 보지는 않았습니다. 확인·제거 명령은 앱이 쓰지 않는 형식이므로 각 CLI의 `mcp --help`로 먼저 확인하세요. 각 에이전트가 이미지를 모델에 넘기는지는 아직 확인하지 않았습니다.

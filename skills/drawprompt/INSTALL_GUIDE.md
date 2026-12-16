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

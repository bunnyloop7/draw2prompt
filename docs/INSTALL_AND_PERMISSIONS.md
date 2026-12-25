# Install, Signing Status & OS Permissions (`draw2prompt` v1.0)

[English](#english) · [한국어](#한국어)

---

## English

### 1. Installer Signing Status (GitHub v1.0 Release)
- **Windows (`draw2prompt-windows-x64-setup.exe`)**: NSIS x64 installer, unsigned open-source build. Windows SmartScreen may show a warning on first run — choose **More info → Run anyway**, or build from source.
- **macOS (`draw2prompt-macos-universal.dmg`)**: Apple Silicon & Intel Universal DMG, **ad-hoc signed / not notarized** (Apple Developer ID notarization is planned for a follow-up release after community feedback).
  - Minimum supported OS: **macOS 14.0+** (`SCScreenshotManager`).
  - Real-device verified on Apple Silicon M4 Pro.
- **Integrity Verification**: Verify installer SHA-256 checksums using `SHA256SUMS.txt` attached to each [GitHub Release](https://github.com/bunnyloop7/draw2prompt/releases).

### 2. macOS Gatekeeper & Screen Recording Permissions
1. **First Launch (macOS 15+ Sequoia and newer)**:
   - macOS 15+ removed the Control-click shortcut to bypass Gatekeeper for unnotarized apps.
   - When the security dialog appears, open **System Settings → Privacy & Security**, scroll down to `draw2prompt`, and click **Open Anyway**.
2. **Screen Recording Permission & Recovery**:
   - On the first screen capture, macOS prompts for **Screen Recording** access. After granting it, **quit and relaunch `draw2prompt`** so macOS applies the permission.
   - Even without Screen Recording permission, **Open Image File** and **Open Clipboard Image** continue to work normally.
   - Because the build is ad-hoc signed, updating over an existing `.app` can reset TCC permission state. If capture fails after updating, toggle `draw2prompt` off and back on (or remove and re-add it) under **System Settings → Privacy & Security → Screen & System Audio Recording**.

### 3. Build from Source
- Requirements: Node.js 22+, Rust stable (`rustup`), and platform Tauri v2 build tools (Windows: Visual Studio C++ Build Tools; macOS: Xcode Command Line Tools).
- From the repository root, run `npm ci`, `npm test`, `npm run build`, and `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`, then build with `npm --workspace @draw2prompt/desktop run tauri -- build`.

### 4. Agent Access via MCP (v1.2, unreleased)
This feature is not in the published installers. It is available only in builds from the `work/1.2.0` source. It is off by default.
1. **Turn on**: open **Settings → Agent access (MCP)**, read the notice and choose **Agree and turn on**. From then on, each Mode 0 result you copy is also stored in the app's temporary folder (`<app data>/tmp`, where `<app data>` is `~/Library/Application Support/io.github.bunnyloop7.draw2prompt` on macOS and `%APPDATA%\io.github.bunnyloop7.draw2prompt` on Windows) as a redacted PNG and a masked `*.handoff.json` record.
2. **Register**: Settings lists one registration command per agent with a **Copy** button. Run the command in a terminal. draw2prompt never edits other programs' settings.
   - macOS: move `draw2prompt.app` to `/Applications`, quit it, launch it from `/Applications`, and only then copy the command. A command copied while the app runs from the disk image or Downloads can contain a temporary path.
   - Windows (PowerShell): after registering, check that the agent stored `--mcp-stdio` as the argument. A PowerShell `.ps1` launcher may drop `--` (not yet confirmed). See [R2 in the release checklist](06_V1_2_RELEASE_CHECKLIST.md).
3. **Use**: copy a result in draw2prompt, then ask the agent to fetch the latest draw2prompt annotation. It offers two read-only tools, `list_annotations` and `get_annotation`. Whether each agent passes the image on to its model has not been confirmed yet.
4. **Turn off**: clear **Agent access (MCP)** in Settings. The stored records are deleted at once.
5. **Remove the registration**: in the agent, for example `codex mcp remove draw2prompt`, `claude mcp remove --scope user draw2prompt` or `kiro-cli mcp remove --name draw2prompt --scope global`. For Antigravity and OpenCode, check the remove command with `agy mcp --help` or `opencode mcp --help`.

---

## 한국어

### 1. 배포 빌드 서명 상태 및 설치 파일 (GitHub v1.0 1차 배포 기준)
- **Windows (`draw2prompt-windows-x64-setup.exe`)**: NSIS x64 설치 파일, 미서명 오픈소스 빌드 (SmartScreen 경고가 표시될 수 있으며, "추가 정보 → 실행" 또는 소스에서 직접 빌드해 사용할 수 있습니다).
- **macOS (`draw2prompt-macos-universal.dmg`)**: Apple Silicon & Intel 통합 Universal DMG, `ad-hoc 서명·미공증` 빌드 (Apple Developer ID 공증은 커뮤니티 반응 확인 후 후속 릴리스에서 도입 예정).
  - 최소 지원 목표: macOS 14.0+ (`SCScreenshotManager` 기반) / 실기기 검증: Apple Silicon M4 Pro.
- **무결성 검증**: 각 [GitHub Release](https://github.com/bunnyloop7/draw2prompt/releases)에 포함된 `SHA256SUMS.txt`로 설치 파일의 SHA-256 체크섬을 확인할 수 있습니다.

### 2. macOS Gatekeeper 및 화면 녹화 권한 안내
1. **최초 실행 (macOS 15+ Sequoia 기준)**:
   - macOS 15부터는 Control-클릭으로 미공증 앱을 바로 여는 옵션이 제거되었습니다.
   - 앱 실행 시 보안 경고가 뜨면 `시스템 설정 → 개인정보 보호 및 보안` 하단에서 `draw2prompt` 옆 **그래도 열기(Open Anyway)**를 선택해 허용하세요.
2. **화면 녹화 권한 상태 및 복구**:
   - 최초 캡처 요청 시 macOS가 화면 녹화 권한을 요청합니다. 허용 후 적용을 위해 **앱을 종료했다가 다시 실행**해야 할 수 있습니다.
   - 권한을 거부하거나 철회한 상태에서도 **파일 열기 / 클립보드 이미지 열기** 기능은 정상 동작합니다.
   - `ad-hoc 서명` 특성상 새 버전으로 덮어쓴 뒤 화면 녹화 권한이 초기화되면, `시스템 설정 → 개인정보 보호 및 보안 → 화면 및 시스템 오디오 녹음`에서 `draw2prompt`를 껐다가 다시 켜거나 삭제 후 재추가하세요.

### 3. 소스에서 직접 빌드
- 필수 도구: Node.js 22+, Rust stable (`rustup`), OS별 Tauri v2 기본 빌드 도구(Windows: Visual Studio C++ Build Tools / macOS: Xcode Command Line Tools).
- 저장소 루트에서 `npm ci`, `npm test`, `npm run build`, `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`으로 검증 후 Tauri 번들을 빌드할 수 있습니다.

### 4. 에이전트 연결 (MCP, v1.2 미릴리스)
게시된 설치 파일에는 없고 `work/1.2.0` 소스로 빌드한 앱에만 있는 기능입니다. 기본값은 꺼짐입니다.
1. **켜기**: **설정 → 에이전트 연결 (MCP)**에서 안내를 읽고 **동의하고 켜기**를 누르세요. 이후 Mode 0으로 복사한 결과는 앱 임시 폴더(`<앱 데이터>/tmp`, `<앱 데이터>`는 macOS `~/Library/Application Support/io.github.bunnyloop7.draw2prompt`, Windows `%APPDATA%\io.github.bunnyloop7.draw2prompt`)에 가리기를 적용한 PNG와 마스킹한 `*.handoff.json` 기록으로도 남습니다.
2. **등록**: 설정 화면에 에이전트별 등록 명령과 **복사** 버튼이 있습니다. 명령을 터미널에서 실행하세요. draw2prompt는 다른 프로그램의 설정을 고치지 않습니다.
   - macOS: `draw2prompt.app`을 `/Applications`(응용 프로그램)로 옮기고 앱을 종료한 뒤, 응용 프로그램 폴더에서 다시 실행하고 나서 명령을 복사하세요. 디스크 이미지나 다운로드 폴더에서 실행한 상태로 복사하면 임시 경로가 들어갈 수 있습니다.
   - Windows(PowerShell): 등록 후 에이전트에 저장된 인수가 `--mcp-stdio`인지 확인하세요. PowerShell `.ps1` 실행기가 `--`를 빼먹을 수 있습니다(미확인). [릴리스 전 점검표 R2](06_V1_2_RELEASE_CHECKLIST.md)를 참고하세요.
3. **사용**: draw2prompt에서 결과를 복사한 뒤 에이전트에게 가장 최근 draw2prompt 주석을 가져오라고 요청하세요. 읽기 전용 도구 `list_annotations`, `get_annotation` 두 개만 제공합니다. 각 에이전트가 이미지를 모델에 넘기는지는 아직 확인하지 않았습니다.
4. **끄기**: 설정에서 **에이전트 연결 (MCP)** 선택을 해제하세요. 저장된 기록을 바로 지웁니다.
5. **등록 제거**: 에이전트 쪽에서 예를 들어 `codex mcp remove draw2prompt`, `claude mcp remove --scope user draw2prompt`, `kiro-cli mcp remove --name draw2prompt --scope global`을 실행하세요. Antigravity와 OpenCode는 `agy mcp --help`, `opencode mcp --help`로 제거 명령을 먼저 확인하세요.

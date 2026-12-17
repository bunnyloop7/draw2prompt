# 설치, 서명 상태 및 OS 권한 안내 (`draw2prompt` v1.0)

## 1. 배포 빌드 서명 상태 및 설치 파일 (GitHub v1.0 1차 배포 기준)
- **Windows (`draw2prompt-windows-x64-setup.exe`)**: NSIS x64 설치 파일, 미서명 오픈소스 빌드 (SmartScreen 경고가 표시될 수 있으며, "추가 정보 → 실행" 또는 소스에서 직접 빌드해 사용할 수 있습니다).
- **macOS (`draw2prompt-macos-universal.dmg`)**: Apple Silicon & Intel 통합 Universal DMG, `ad-hoc 서명·미공증` 빌드 (Apple Developer ID 공증은 커뮤니티 반응 확인 후 후속 릴리스에서 도입 예정).
  - 최소 지원 목표: macOS 14.0+ (`SCScreenshotManager` 기반) / 실기기 검증: Apple Silicon M4 Pro (macOS 15+).
- **무결성 검증**: 각 GitHub Release에 포함된 `SHA256SUMS.txt`로 설치 파일의 SHA-256 체크섬을 확인할 수 있습니다.

## 2. macOS Gatekeeper 및 화면 녹화 권한 안내
1. **최초 실행 (macOS 15+ Sequoia 기준)**:
   - macOS 15부터는 Control-클릭으로 미공증 앱을 바로 여는 옵션이 제거되었습니다.
   - 앱 실행 시 보안 경고가 뜨면 `시스템 설정 → 개인정보 보호 및 보안` 하단에서 `draw2prompt` 옆 **그래도 열기(Open Anyway)**를 선택해 허용하세요.
2. **화면 녹화 권한 상태 및 복구**:
   - 최초 캡처 요청 시 macOS가 화면 녹화 권한을 요청합니다. 허용 후 적용을 위해 **앱을 종료했다가 다시 실행**해야 할 수 있습니다.
   - 권한을 거부하거나 철회한 상태에서도 **파일 열기 / 클립보드 이미지 열기** 기능은 정상 동작합니다.
   - `ad-hoc 서명` 특성상 새 버전으로 덮어쓴 뒤 화면 녹화 권한이 초기화되면, `시스템 설정 → 개인정보 보호 및 보안 → 화면 및 시스템 오디오 녹음`에서 `draw2prompt`를 껐다가 다시 켜거나 삭제 후 재추가하세요.

## 3. 소스에서 직접 빌드
- 필수 도구: Node.js 22+, Rust stable (`rustup`), OS별 Tauri v2 기본 빌드 도구(Windows: Visual Studio C++ Build Tools / macOS: Xcode Command Line Tools).
- 저장소 루트에서 `npm ci`, `npm run test`, `npm run build` 및 `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`으로 검증 후 Tauri 번들을 빌드할 수 있습니다.

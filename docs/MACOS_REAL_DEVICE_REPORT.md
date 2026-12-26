# macOS 실기기 검증 리포트 (`draw2prompt` v1.0)

> 이 문서는 Windows PC 및 GitHub Actions CI에서 검증할 수 없는 Apple Silicon macOS 실기기 동작을 **제품 코드 수정 없이** 검증한 결과다.
> 공개 저장소 보안 원칙에 따라 개인 홈 경로(`/Users/<user>` 치환), 호스트명·시리얼, 인증 토큰/API 키, 개인 화면 내용·창 제목·스크린샷은 일절 포함하지 않았다.

## 1. 검증 기준 및 실기기 환경

| 항목 | 값 |
| --- | --- |
| 검증 일시 | 2026-12-17 |
| 대상 브랜치 | `feat/v1-implementation` (`origin/feat/v1-implementation` 동기화 완료) |
| 검증 기준 커밋 SHA | `dfaee37e4e8a154957417c4bd1a16d764a3beb42` (`ci(release): use macos-15 runner for macOS Universal DMG build`) |
| 운영체제 | macOS `27.2` (Build `26B5112a`) |
| 칩 / 아키텍처 | Apple M4 Pro (`arm64`, Apple Silicon) |
| 디스플레이 | Built-in Liquid Retina XDR Display (`3024 × 1964` Retina, Main Display, `scale_factor = 2`) |
| Xcode Command Line Tools | `/Library/Developer/CommandLineTools` (`com.apple.pkg.CLTools_Executables` `27.0.0.0.1788430756`, `Apple clang 21.0.0` / `clang-2100.3.34.2`) |
| Rust 툴체인 | `rustc 1.100.1 (20ddd0171 2026-11-25)` / `cargo 1.100.1 (3acc79c0c 2026-11-05)` / `rustup 1.29.3 (edbc831ce 2026-11-02)` |
| 설치된 Rust 타깃 | `aarch64-apple-darwin`, `x86_64-apple-darwin` |
| Node.js / npm | `node v26.8.2` / `npm 11.19.1` |
| 유료 LLM 호출 여부 | 없음 (라이브 `doctor` 및 외부 모델 API 미호출) |

## 2. 항목별 판정 요약

| # | 검증 항목 | 판정 | 핵심 요약 |
| --- | --- | --- | --- |
| 1 | 저장소 동기화 및 환경 확인 | **실행 통과** | `feat/v1-implementation` `dfaee37` 최신화 및 M4 Pro 환경 기록 완료 |
| 2 | Rust 단위 + PGID 프로세스 트리 테스트 | **실행 통과** | 134/134 통과 (`PGID` 타임아웃/취소 트리 종료 포함, `ts-rs` 48개 파일 일치) |
| 2-1 | macOS 실클립보드 (`NSPasteboard` 텍스트/PNG + `TransientType`) | **실행 통과** | 단, `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1` 단독 실행 시 스킵되는 결함 확인 → `CI=1`로 실실행 검증 통과 |
| 3 | TS / Core / 빌드 / 저장소 게이트 (`npm ci`, `typecheck`, Vitest, `build`, `ci:check`) | **실행 통과** | 3개 워크스페이스 타입체크·빌드, Vitest 5파일 81/81, `ci:check` 통과 |
| 4 | macOS Universal `.dmg` 실빌드 및 메타데이터 검증 | **실행 통과** | 11.31 MiB DMG `hdiutil verify` VALID, `lipo` `x86_64 arm64`, `LSMinimumSystemVersion=14.0` 확인 (단, `codesign`이 `adhoc,linker-signed` 상태 — §4 결함 참고) |
| 5 | 빌드된 `draw2prompt.app` 실행·단일 인스턴스·TCC·Retina `SCScreenshotManager` 캡처 | **실행 통과** | 크래시 없음, 단일 인스턴스 통과, 권한 미허용 시 `ScreenPermissionDenied`→`ScreenPermissionRestartRequired` 분기 및 허용 후 `3024×1964` (`scale_factor=2`, 251~254ms) 실캡처 확인 |
| 5-1 | macOS 수동 GUI 인터랙션 (Spaces 전환, 10분 유휴/절전 복귀, 한글 IME, 오버레이 잔상) | **일부 확인** (2026-12-26, v1.2) | 한글 IME 통과, 10분 유휴 뒤 캡처 통과. 다른 앱의 전체 화면 모드 위에는 오버레이가 보이지 않음. 시스템 절전 복귀와 다중 모니터는 미확인. 결과는 [06 점검표](06_V1_2_RELEASE_CHECKLIST.md) |
| 6 | 설치된 CLI 무료 진단 (`diagnose_cli`, 모델 호출 없음) | **환경 제한** | 명령은 종료 코드 `0`으로 정상 수행(Kiro 제외 및 4종 미설치 감지 정상)했으나, 이 기기에 `codex`·`claude`·`agy`·`opencode`가 미설치되어 설치본 버전·격리 플래그 실측 불가 |

## 3. 항목별 상세 검증 결과 및 핵심 로그 요약

### 3.1 저장소 동기화 (`feat/v1-implementation`)
- 명령: `git fetch origin && git pull --ff-only origin feat/v1-implementation`
- 결과: 이미 최신 커밋 `dfaee37e4e8a154957417c4bd1a16d764a3beb42`과 동기화된 상태 확인.
- 참고: 체크아웃된 워킹 트리에서 10개 텍스트 파일(`NOTICE`, `README.md`, `apps/desktop/index.html`, `docs/assets/**/prompt.txt`, `packages/core/src/i18n/ui.ts`)이 내용 변경 없이 줄바꿈(CRLF/LF) 차이만으로 수정(`M`) 표시됨(`git diff --ignore-cr-at-eol --stat` 결과 빈 출력). 제품 파일은 일절 수정·스테이징하지 않음.

### 3.2 TS / Core / 저장소 게이트
- 명령: `npm ci && npm run typecheck && npm test -- --maxWorkers=1 && npm run build && npm run ci:check`
- 결과: **실행 통과** (종료 코드 `0`)
  - `npm ci`: 119개 패키지 설치 완료 (`1s`).
  - `npm run typecheck`: `@draw2prompt/core`, `@draw2prompt/browser-harness`, `@draw2prompt/desktop` 모두 오류 0.
  - `npm test -- --maxWorkers=1` (Vitest `v3.2.7`): 5개 테스트 파일, **81/81 통과** (`601ms`).
    - `session.mode0.test.ts` (9), `contracts.test.ts` (10), `classify.fixtures.test.ts` (55), `geometry.schema.test.ts` (3), `edgeSnap.render.test.ts` (4).
  - `npm run build`: 3개 워크스페이스 빌드 통과 (`browser-harness` `324ms`, `desktop` `348ms`).
  - `npm run ci:check`: `CI repository checks PASSED (LICENSE, NOTICE, schema, secrets, personal paths, markdown links, bundle/icons, release workflow).`

### 3.3 Rust 단위 + macOS 실클립보드·PGID 테스트
- 1차 명령(요청 원문):
  ```sh
  DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1 cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -- --test-threads=1
  ```
  - 결과: **134 passed; 0 failed; 0 ignored** (`4.38s`, macOS 플랫폼 기준).
  - PGID·프로세스 트리 테스트 통과 항목:
    - `platform::tests::managed_process_kills_grandchildren_on_timeout_and_verifies_tree_gone ... ok`
    - `platform::tests::managed_process_honours_cancel_flag ... ok`
    - `platform::tests::managed_process_round_trips_large_stdin_through_concurrent_pipes ... ok`
    - `platform::tests::managed_process_truncates_runaway_output ... ok`
    - `platform::tests::maps_macos_permission_preflight_to_error_codes ... ok`
  - **중요 발견**: `--nocapture`로 재확인한 결과 `platform::tests::clipboard_round_trip_with_privacy_markers_on_ci`는 `std::env::var_os("CI").is_none()`만 검사해, `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1` 단독 실행 시 `skipped: real clipboard test runs only on CI`를 출력하고 본문을 실행하지 않은 채 `ok`로 반환됨.
- 2차 명령(실클립보드 본문 실행 검증):
  ```sh
  CI=1 cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml clipboard_round_trip_with_privacy_markers_on_ci -- --test-threads=1 --nocapture
  ```
  - 결과: **실행 통과** (`1 passed; 0 failed; 0.01s`, skip 메시지 없음).
  - 실제 macOS `NSPasteboard`에서 텍스트 왕복(`changeCount` 증가, `org.nspasteboard.TransientType` 마커 확인) 및 3×2 PNG 쓰기/읽기 픽셀 일치 왕복 통과 확인.
- 추가 확인 (`ts-rs` 생성 타입 macOS 일치):
  - `TS_RS_EXPORT_DIR` 격리 디렉터리로 `export_bindings` 실행 후 `git diff --no-index --ignore-cr-at-eol --exit-code -- apps/desktop/src/types/generated ...` 결과 **48개 파일 100% 일치**.
- 컴파일 경고: macOS 빌드에서 `src/platform/macos.rs` 경고 2건 발생(`CGBitmapInfo::ByteOrder32Big` deprecated, `clipboard_has_transient_marker` non-test dead_code).

### 3.4 macOS Universal `.dmg` 실빌드 및 메타데이터 검증
- 명령:
  ```sh
  npm --workspace @draw2prompt/desktop run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked
  ```
- 결과: **실행 통과** (`2m26s`, 산출물 `draw2prompt_1.0.0_universal.dmg`, `11.31 MiB`)
  - SHA-256: `4f35ae75ef5c1addae063695cec3ba60169f4959dcef9e3bac9e04cdb64ddf3d`
- 메타데이터 및 무결성 검증 결과:
  - `hdiutil verify`: **VALID** (`CRC32 $A79B3BA5`, MBR/GPT/Apple_HFS 체크섬 모두 통과).
  - DMG 내부 구성: `draw2prompt.app`, `Applications -> /Applications`, `.VolumeIcon.icns`, `.DS_Store`.
  - `lipo -info draw2prompt.app/Contents/MacOS/draw2prompt`:
    - `Architectures in the fat file: ... are: x86_64 arm64` (Mach-O 64-bit universal binary 2아키텍처 확인).
  - `Info.plist`:
    - `LSMinimumSystemVersion == "14.0"` (통과)
    - `CFBundleIdentifier == "io.github.bunnyloop7.draw2prompt"`
    - `CFBundleShortVersionString == "1.0.0"`, `CFBundleVersion == "1.0.0"`
    - `NSHighResolutionCapable == true`
    - `CFBundleIconFile == "icon.icns"`
  - `codesign -dv --verbose=4 draw2prompt.app`:
    - `Format=app bundle with Mach-O universal (x86_64 arm64)`
    - `Identifier=draw2prompt`
    - `CodeDirectory v=20400 ... flags=0x20002(adhoc,linker-signed)`
    - `Signature=adhoc`
    - `Info.plist=not bound`
    - `TeamIdentifier=not set`
    - `Sealed Resources=none`
    - `Internal requirements=none`
  - `codesign --verify --deep --strict --verbose=2 draw2prompt.app`:
    - 실패: `code object is not signed at all`
  - `spctl -a -t exec -vv draw2prompt.app`:
    - `rejected` (`source=no usable signature`, 미공증 오픈소스 배포 예상 동작이나 링커 서명만 존재)

### 3.5 실기기 실행·단일 인스턴스·권한·Retina `SCScreenshotManager` 캡처
- **앱 실행 및 크래시 여부**:
  - DMG에서 추출한 `draw2prompt.app/Contents/MacOS/draw2prompt` 실행 시 정상 기동·상주 확인(`kill -0` 생존, `~/Library/Logs/DiagnosticReports` 내 `draw2prompt` 크래시 리포트 0건).
  - stderr 참고 로그: `sandbox_extension_issue_file_to_process failed for .../draw2prompt.app: 1 (Operation not permitted)` (임시 경로 비샌드박스 실행 시 WKWebView 로그, 동작·종료 영향 없음).
- **단일 인스턴스 (`tauri-plugin-single-instance`)**:
  - 1차 프로세스 실행 상태에서 2차 프로세스 실행 시, 2차 프로세스가 `exit_code=0`으로 즉시 종료되고 1차 프로세스 1개만 유지됨 확인.
- **화면 녹화 권한(TCC) 분기 및 `SCScreenshotManager` 실캡처**:
  - 저장소 외부 임시 프로브에서 `draw2prompt_lib::platform::capture_monitor_at_cursor()`를 직접 호출해 실제 macOS 백엔드(`src/platform/macos.rs`) 동작 검증(스크린샷 파일 미저장, 창 제목 미출력).
  - **(A) 권한 미허용 상태 (`CGPreflightScreenCaptureAccess == False`)**:
    - 1차 호출: `ERR elapsed_ms=34 code=ScreenPermissionDenied detail=allow draw2prompt under System Settings > Privacy & Security > Screen Recording`
    - 2차 호출(동일 프로세스): `ERR elapsed_ms=0 code=ScreenPermissionRestartRequired detail=Screen Recording permission changes apply after relaunching draw2prompt`
    - 의도된 `SCREEN_PERMISSION_DENIED` → `SCREEN_PERMISSION_RESTART_REQUIRED` 분기 실기기 확인 완료.
  - **(B) 권한 허용 상태 (`CGPreflightScreenCaptureAccess == True`)**:
    - 1차 호출: `OK elapsed_ms=254 width_px=3024 height_px=1964 origin=(0, 0) scale_factor=2 rgba_len=23756544 expected_len=23756544 alpha_all_255=true non_zero_rgb=true windows_count=1`
    - 2차 호출: `OK elapsed_ms=251 width_px=3024 height_px=1964 origin=(0, 0) scale_factor=2 rgba_len=23756544 expected_len=23756544 alpha_all_255=true non_zero_rgb=true windows_count=1`
    - 3차 호출: `OK elapsed_ms=253 width_px=3024 height_px=1964 origin=(0, 0) scale_factor=2 rgba_len=23756544 expected_len=23756544 alpha_all_255=true non_zero_rgb=true windows_count=1`
    - Built-in Liquid Retina XDR 물리 해상도(`3024 × 1964`), `pointPixelScale = 2.0`, 불투명 sRGB RGBA8 바이트 수(`3024 × 1964 × 4 = 23,756,544`), `SCScreenshotManager` 오류 코드 0, 실측 캡처 지연 `251~254ms` (debug 빌드 기준) 확인 완료.
- **미검증 항목 (`사용자 확인 필요`)**:
  - 다중 모니터 혼합 배율(4K 외장 + 내장 Retina)과 시스템 절전 복귀 뒤 캡처 지연은 아직 확인하지 않았다.
  - 2026-12-26(v1.2, 3024×1964)에 캡처 시작부터 오버레이 표시까지를 쟀다. 연속 30회는 중앙값 155ms, p95 165ms, 최댓값 360ms(첫 회)였다. 10분 유휴 뒤에는 화면이 켜져 있던 3회가 135·182·298ms였고, 298ms는 화면이 꺼졌다 켜진 뒤의 첫 캡처다. 단축키가 앱에 전달되는 시간은 포함하지 않는다. 유휴 표본이 3회라 p95는 판정하지 않는다. 나머지 2회는 화면이 꺼진 시간대와 겹쳐 캡처되지 않았다.

### 3.6 설치된 CLI 무료 진단 (모델 호출 없음)
- 명령:
  ```sh
  cargo run --locked --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml
  ```
- 결과: **환경 제한** (프로세스 종료 코드 `0`, 기본 셸 및 로그인 셸 `zsh -lc` `PATH` 모두 동일)
  - `Codex` (`codex`): `Experimental` / `Failed` / `official CLI 'codex' not found on PATH`
  - `ClaudeCode` (`claude`): `Experimental` / `Failed` / `official CLI 'claude' not found on PATH`
  - `Antigravity` (`agy`): `Experimental` / `Failed` / `official CLI 'agy' not found on PATH`
  - `Opencode` (`opencode`): `Experimental` / `Failed` / `official CLI 'opencode' not found on PATH`
  - Kiro(`kiro-cli`)는 2차 감사 수정대로 `ALL_CLI_HOSTS`에서 정상 제외됨 확인.
  - 이 macOS 기기에는 Mode 2 대상 CLI 4종이 설치되어 있지 않아 설치본 `--version` 및 도움말 격리 플래그 실측은 수행하지 못함.

## 4. 발견 결함 및 권장 수정 방향 (후속 조치용)

| 우선순위 | 항목 | 발견 내용 | 권장 수정 방향 |
| --- | --- | --- | --- |
| **P1** | macOS `.app` 번들 ad-hoc 서명 불완전 | `tauri build --target universal-apple-darwin --bundles dmg` 산출물이 링커 서명(`flags=0x20002(adhoc,linker-signed)`, `Identifier=draw2prompt`, `Info.plist=not bound`, `Sealed Resources=none`)만 보유해 `codesign --verify --deep --strict`가 `code object is not signed at all`로 실패함. TCC 화면 녹화 권한 및 Apple Keychain(`keyring`) 신뢰 유지에 악영향 우려. | `.github/workflows/release.yml`의 macOS 빌드 단계에서 `APPLE_SIGNING_IDENTITY="-"` 적용 또는 `.app` 번들에 `codesign --force --deep --sign -` 적용 후 DMG를 생성하도록 보완하고, `Info.plist`에 `NSScreenCaptureUsageDescription` 추가 검토. |
| **P2** | 실클립보드 테스트 환경변수 분기 불일치 | `apps/desktop/src-tauri/src/platform/mod.rs:749`가 `CI`만 확인해 `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1` 단독 지정 시 본문이 스킵되며, `write_clipboard_png` 이후에는 `macos::clipboard_has_transient_marker()` 재단언이 없음. | `CI` 또는 `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1` 중 하나라도 있으면 실행하도록 조건을 확장하고, PNG 쓰기 후 macOS `TransientType` 마커 단언을 추가. |
| **P2** | macOS GUI `.app` 실행 시 CLI 경로 탐색 제한 | `apps/desktop/src-tauri/src/providers/cli.rs:263`의 `search_dirs()`가 `PATH`와 `$HOME/.local/bin`만 탐색. macOS에서 Finder/Dock으로 실행된 `.app`은 `/opt/homebrew/bin`·`/usr/local/bin` 등이 `PATH`에 포함되지 않음. | `#[cfg(target_os = "macos")]` 분기에서 `/opt/homebrew/bin`, `/usr/local/bin` 등 표준 설치 경로를 `search_dirs()` 후보에 추가. |
| **P3** | macOS 전용 Rust 컴파일 경고 2건 | `apps/desktop/src-tauri/src/platform/macos.rs:150` (`CGBitmapInfo::ByteOrder32Big` deprecated), `:288` (`clipboard_has_transient_marker` non-test `dead_code`). | deprecated 상수를 `CGImageByteOrderInfo::Order32Big` 등으로 교체하고 `clipboard_has_transient_marker`에 `#[cfg(test)]` 추가. |
| **참고** | Windows/macOS 줄바꿈(CRLF/LF) 불일치 | `.gitattributes` 부재로 macOS 체크아웃 직후 10개 텍스트 파일이 줄바꿈 차이만으로 `git status`에 `M`으로 표시됨. | 저장소 루트에 `.gitattributes`(`* text=auto eol=lf` 등) 도입 및 정규화 커밋 검토. |

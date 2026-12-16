# draw2prompt

화면 캡처 위에 화살표·도형·누끼(라쏘)·민감 영역 가리기·짧은 메모를 드래그해 **코딩 에이전트 지시(`drawprompt`)**나 **AI 영상·이미지 생성 프롬프트**로 바꿔 주는 경량 크로스플랫폼 오픈소스 도구입니다.

- **현재 단계**: v1.0 최종 설계 확정 · Slice 0 구현 진행 중 ([작업 현황 및 재개 가이드](docs/STATUS_AND_HANDOFF.md))
- **1차 타깃 플랫폼**: Windows + macOS 동시 지원 (Tauri v2, 향후 모바일 iOS·Android 확장 대비 TS 코어·Rust 플랫폼 분리)
- **배포 성격**: 완성 시 **v1.0**으로 GitHub 오픈소스 공개 배포 (Windows 미서명 / macOS Apple Silicon `ad-hoc 서명·미공증` 빌드 + 설치·권한 안내 제공, 반응 확인 후 코드 서명·공증 릴리스 별도 진행)
- **라이선스**: **Apache-2.0** (`NOTICE` 파일에 원저작자 및 GitHub 출처 고지: https://github.com/bunnyloop7)

## 문서 목차

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — 제품 목표, KPI, 캡처 3모드·캔버스 입력/IME/Undo·수동 가리기·출력 프로파일·비범위
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 성능·상태 머신, TS 코어 vs Rust 소유권, 기하 JSON v1 규격 및 계약 14종
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 3단 백엔드(Mode 0 기본 / Mode 1 BYOK·Ollama / Mode 2 구독 CLI 5종), 보안 격리, `프로파일 × Mode` 출력 표
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 내부 수직 조각 순서(Slice 0~4), 단계별 실기기 통과 기준, 확정 설계 결정 원장
5. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — 중단·재개 대비 실시간 작업 기록, 검증 상태 및 다음 작업 체크리스트

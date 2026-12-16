# draw2prompt

[English](#english) · [中文](#中文) · [日本語](#日本語) · [한국어](#한국어)

---

## English

Draw **what to change and how** directly on a screenshot or photo, and `draw2prompt` turns your annotations into structured instructions and an annotated image ready for coding agents or AI video/image generation tools.

### Sketching a Fox Diving into Snow

**“Keep the camera fixed. Make snow powder spray up when the fox lands.”**

Trace the red fox with a lasso, draw an arrow from its nose to the landing spot, and add the one-line global note above.

![Tracing a red fox in blue, drawing an orange motion arrow into the snow, adding a global note, and exporting the annotated PNG](docs/assets/demo-workflow.gif)

[Full Workflow Video · 12s MP4](docs/assets/demo-workflow.mp4) · [Workspace Screenshot](docs/assets/demo-workspace.png) · [Exported Annotated PNG](docs/assets/demo-annotated-export.png)

In the browser harness’s **Video / Image Tool** profile, the arrow’s start point automatically links to the fox. Below is an excerpt of the Mode 0 output (`en` default):

```text
- 1) [target / lasso] region: center (13.3%, 24.4%, 45.0%x32.7%) | memo: "red fox"
- 2) [subject motion / arrow] from #1 down-right (46.72deg, 20.1% of diagonal) | memo: "dive into snow"
[Global Note] Keep the camera fixed. Make snow powder spray up when the fox lands.
```

Photo credit: [NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [License & Terms](NOTICE)

### Supported Environment

- **Primary Target Platforms**: Windows + macOS (Tauri v2 · React/TypeScript · Rust)
- **Languages (UI & Output)**: **English (default)**, **中文 (`zh`)**, **日本語 (`ja`)**, **한국어 (`ko`)** — instant switching in both the desktop app and browser harness
- **Primary 5 Coding Agents**: Codex, Claude Code, Antigravity, OpenCode, Kiro
- **Privacy Defaults**: Offline **Mode 0** by default (external transfer OFF), manual opaque rectangle redaction (`redact`), BYOK API keys stored in the OS keychain, 5 subscription CLIs opt-in (selectable as default `Enter` backend only after connect · verify · consent)
- **License**: **Apache-2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE) · https://github.com/bunnyloop7)

### Key Features

- **Multilingual UI & Prompt Output (`en` default · `zh` · `ja` · `ko`)**: Switch the entire editor UI, Mode 0 structured prompt output (`drawprompt-format: 1`), and error catalog between English (default), Chinese, Japanese, and Korean.
- **3 Capture Modes + Remembers Last Choice**: Rectangular region drag (initial default) · Window hover crop · Fullscreen instant switch.
- **Auto Shape Detection + Instant Switching**: Open strokes auto-become arrows; closed strokes auto-classify into rectangle, ellipse, or lasso (`Tab` cycles losslessly; exact angle, 8-way direction, and length ratio computed in physical pixels).
- **Immutable Number Badges & Explicit Target Linking**: Deleting shapes never renumbers remaining items, protecting memo cross-references; arrow start/end targets (`from_ids`/`to_ids`) auto-link and can be manually overridden.
- **Manual Sensitive Area Redaction (`R`)**: Bake opaque redaction boxes directly into the image pixels to hide chat windows or API keys that cropping cannot exclude.
- **CJK / IME-Safe UX**: Physical `event.code` shortcuts and `isComposing || keyCode === 229` guards prevent accidental `Enter` submission during CJK IME composition.
- **3-Tier Backend Architecture**:
  - **Mode 0 (Default)**: Free, offline instant conversion (`drawprompt-format: 1`, `en`/`zh`/`ja`/`ko`, self-contained text by default even without installed skills).
  - **Mode 1 (BYOK API / Ollama)**: OpenAI-compatible (including Ollama), Gemini, and Anthropic adapters with OS keychain credential isolation.
  - **Mode 2 (5 Subscription CLIs Opt-in)**: Codex, Claude Code, Antigravity, OpenCode, Kiro — no OAuth/auth extraction, `.cmd`/`.ps1` shims blocked, enabled as default `Enter` only after connection, verification, and consent.

### Quick Start (Development)

```powershell
npm ci
npm test
npm run dev:harness
```

Run the Tauri v2 desktop app (requires Node.js 22+ and Rust stable):

```powershell
npm run dev:desktop
```

For signing status, macOS Gatekeeper, and Screen Recording permission instructions, see [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md).

### Documentation

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — Product goals, KPIs, 3 capture modes, canvas/IME/Undo, manual redaction, output profiles
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 performance & state machine, TS core vs Rust ownership, Geometry JSON v1 & 14 contracts
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 3-tier backends (Mode 0 / Mode 1 / Mode 2), security isolation, `Profile × Mode` output matrix
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 vertical slices (Slice 0–4), acceptance criteria, decision ledger
5. [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) — Windows/macOS install, signing status, screen recording permission recovery
6. [skills/drawprompt/INSTALL_GUIDE.md](skills/drawprompt/INSTALL_GUIDE.md) — Manual skill installation guide for the 5 primary coding agents
7. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — Progress ledger, verification results, and handoff guide

---

## 中文

在屏幕截图或照片上直接画出**要修改什么以及如何修改**，`draw2prompt` 会将其转换为可直接交给编程代理或 AI 视频/图像生成工具的结构化指令与标注图像。

### 绘制跃入雪地的红狐动作

**“保持镜头固定。狐狸落地时溅起雪花。”**

用套索沿红狐轮廓勾勒目标，再从鼻尖向落点画出箭头，最后在底部输入上述全局备注。

![用蓝色套索勾勒红狐轮廓、向雪地画出橙色运动箭头、输入备注并导出标注 PNG 的演示](docs/assets/demo-workflow.gif)

[完整操作视频 · 12 秒 MP4](docs/assets/demo-workflow.mp4) · [工作区截图](docs/assets/demo-workspace.png) · [导出的标注 PNG](docs/assets/demo-annotated-export.png)

在浏览器原型的**视频·图像工具**配置中，箭头起点会自动关联到红狐目标。下方为 Mode 0 生成的部分指令示例（`zh`）：

```text
- 1) [目标区域 / 套索] 位置：中央 (13.3%, 24.4%, 45.0%×32.7%) · 备注："红狐"
- 2) [主体移动 / 箭头] 从 #1 出发向右下（46.72°，占对角线 20.1%） · 备注："跃入雪中"
[全局备注] 保持镜头固定。狐狸落地时溅起雪花。
```

照片来源：[NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [使用条款](NOTICE)

### 支持环境

- **主要目标平台**：Windows + macOS 双平台支持（Tauri v2 · React/TypeScript · Rust）
- **支持语言（界面与输出）**：**English（默认）**、**中文 (`zh`)**、**日本語 (`ja`)**、**한국어 (`ko`)** — 桌面端与浏览器原型均支持即时切换
- **主力 5 款编程代理**：Codex、Claude Code、Antigravity、OpenCode、Kiro
- **默认隐私策略**：默认离线 **Mode 0**（关闭外部传输）、手动不透明矩形遮挡（`redact`）、BYOK API 密钥保存在系统钥匙串、5 款订阅 CLI 可选启用（需完成连接·验证·同意后才可设为默认 `Enter` 后端）
- **开源协议**：**Apache-2.0**（[LICENSE](LICENSE)、[NOTICE](NOTICE) · https://github.com/bunnyloop7）

### 核心功能

- **4 语言界面与提示词输出（默认 `en` · `zh` · `ja` · `ko`）**：编辑器界面、Mode 0 结构化提示词（`drawprompt-format: 1`）与错误提示目录均完整支持英文（默认）、中文、日文、韩文。
- **3 种截图模式 + 记住上次选择**：矩形区域拖动（初始默认）· 窗口悬停裁剪 · 全屏即时切换。
- **图形自动识别 + 无损切换**：开放路径自动识别为箭头，闭合路径自动区分矩形、椭圆与套索（按 `Tab` 无损循环切换，基于物理像素精确计算角度、8 方向与长度比例）。
- **不可变编号徽章与显式目标关联**：删除图形时不重排剩余编号以保护备注引用；箭头起点/终点（`from_ids`/`to_ids`）支持自动关联与手动修正。
- **手动敏感区域遮挡（`R`）**：将不透明遮挡框直接烘焙进图像像素，隐藏无法通过裁剪去除的聊天窗口或 API 密钥。
- **CJK 输入法安全交互**：基于物理键位 `event.code` 的快捷键与 `isComposing || keyCode === 229` 保护机制，防止中文/日文/韩文组字期间按 `Enter` 误触发复制。
- **三层后端架构**：
  - **Mode 0（默认）**：免费离线即时转换（`drawprompt-format: 1`，支持 `en`/`zh`/`ja`/`ko`，未安装技能时默认输出自包含文本）。
  - **Mode 1（BYOK API / Ollama）**：支持 OpenAI 兼容接口（含 Ollama）、Gemini、Anthropic，并通过系统钥匙串隔离凭据。
  - **Mode 2（5 款订阅 CLI 可选）**：Codex、Claude Code、Antigravity、OpenCode、Kiro — 禁止提取 OAuth/auth 令牌，拦截 `.cmd`/`.ps1` shim，通过连接·验证·同意后才可设为默认 `Enter` 后端。

### 快速开始（Development）

```powershell
npm ci
npm test
npm run dev:harness
```

运行 Tauri v2 桌面端应用（需要 Node.js 22+ 和 Rust stable）：

```powershell
npm run dev:desktop
```

关于签名状态、macOS Gatekeeper 与屏幕录制权限说明，请参阅 [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md)。

### 文档索引

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — 产品目标、KPI、3 种截图模式、画布/IME/撤销、手动遮挡与输出配置
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 性能与状态机、TS 核心与 Rust 职责边界、Geometry JSON v1 及 14 项契约
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 三层后端（Mode 0 / Mode 1 / Mode 2）、安全隔离、`配置 × Mode` 输出矩阵
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 垂直切片顺序（Slice 0–4）、实机验收标准与决策记录
5. [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) — Windows/macOS 安装、签名状态与屏幕录制权限恢复指南
6. [skills/drawprompt/INSTALL_GUIDE.md](skills/drawprompt/INSTALL_GUIDE.md) — 5 款主力编程代理的内置技能手动安装指南
7. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — 当前进度、自动验证结果与交接指南

---

## 日本語

スクリーンショットや写真の上に**何をどう変えたいか**を直接描くだけで、`draw2prompt` がコーディングエージェントや AI 動画・画像生成ツールに渡せる構造化プロンプトと注釈付き画像を生成します。

### 雪原に飛び込むキツネの動きを描く

**「カメラは固定。キツネが着地するときに雪しぶきが舞うようにしてください。」**

アカギツネの輪郭を投げ縄で囲み、鼻先から着地点へ矢印を引いて、最後に上の全体メモを入力します。

![アカギツネの輪郭を青でなぞり、雪原へオレンジの矢印を描いてメモを入力し PNG を保存する様子](docs/assets/demo-workflow.gif)

[フル操作動画 · 12秒 MP4](docs/assets/demo-workflow.mp4) · [ワークスペース画面](docs/assets/demo-workspace.png) · [保存した注釈付き PNG](docs/assets/demo-annotated-export.png)

ブラウザ版の**動画・画像ツール**プロファイルでは、矢印の始点がキツネに自動リンクされます。以下は Mode 0 が出力したプロンプトの一部です（`ja`）：

```text
- 1) [対象指定 / 投げ縄] 位置: 中央 (13.3%, 24.4%, 45.0%×32.7%) ・メモ: "アカギツネ"
- 2) [被写体移動 / 矢印] #1から右下方向（46.72°、対角線比 20.1%）を指示 ・メモ: "雪の中へダイブ"
[全体メモ] カメラは固定。キツネが着地するときに雪しぶきが舞うようにしてください。
```

写真提供：[NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [利用条件](NOTICE)

### 対応環境

- **主要ターゲットプラットフォーム**：Windows + macOS 同時対応（Tauri v2 · React/TypeScript · Rust）
- **対応言語（UI・出力）**：**English（既定）**、**中文 (`zh`)**、**日本語 (`ja`)**、**한국어 (`ko`)** — デスクトップ版・ブラウザ版の両方で即時切替可能
- **主要コーディングエージェント 5種**：Codex、Claude Code、Antigravity、OpenCode、Kiro
- **プライバシー既定値**：オフライン **Mode 0** が既定（外部送信 OFF）、手動不透明マスク（`redact`）、BYOK API キーの OS キーチェーン保存、サブスクリプション CLI 5種 Opt-in（接続・検証・同意後にのみ標準 `Enter` バックエンドとして選択可能）
- **ライセンス**：**Apache-2.0**（[LICENSE](LICENSE)、[NOTICE](NOTICE) · https://github.com/bunnyloop7）

### 主な機能

- **4言語 UI・プロンプト出力（既定 `en` · `zh` · `ja` · `ko`）**：エディター UI、Mode 0 構造化テキスト（`drawprompt-format: 1`）、エラーカタログを英語（既定）・中国語・日本語・韓国語で切り替え可能。
- **3つのキャプチャモード＋前回選択の記憶**：矩形ドラッグ（初期既定）· ウィンドウホバー切り抜き · 全画面をワンクリック切替。
- **図形自動判別＋即時切替**：開いた線は自動で矢印、閉じた線は矩形・楕円・投げ縄を自動判別（`Tab` で劣化なく切替、物理 px 基準で正確な角度・8方位・長さ比率を算出）。
- **不変番号バッジ＆明示的な対象リンク**：図形を削除しても番号を振り直さずメモの相互参照を保護し、矢印の始点/終点（`from_ids`/`to_ids`）を自動接続および手動補正できます。
- **手動機密領域マスク（`R`）**：トリミングだけでは隠せないチャットや API キー領域を不透明ボックスとして画像ピクセルに直接焼き込みます。
- **CJK / IME 安全 UX**：物理キー `event.code` ベースのショートカットと `isComposing || keyCode === 229` ガードにより、日本語・中国語・韓国語 IME 変換中の `Enter` 誤確定を防ぎます。
- **3層バックエンド構成**：
  - **Mode 0（既定）**：無料・オフライン即時変換（`drawprompt-format: 1`、`en`/`zh`/`ja`/`ko` 対応、スキル未導入環境でも自己完結テキストを出力）。
  - **Mode 1（BYOK API / Ollama）**：OpenAI 互換（Ollama 含む）・Gemini・Anthropic アダプター＋OS キーチェーン隔離。
  - **Mode 2（サブスクリプション CLI 5種 Opt-in）**：Codex、Claude Code、Antigravity、OpenCode、Kiro — OAuth/auth 抽出禁止、`.cmd`/`.ps1` shim 遮断、接続・検証・同意通過後にのみ標準 `Enter` として有効化可能。

### クイックスタート（Development）

```powershell
npm ci
npm test
npm run dev:harness
```

Tauri v2 デスクトップアプリの起動（Node.js 22+ および Rust stable が必要）：

```powershell
npm run dev:desktop
```

署名状況、macOS Gatekeeper、画面収録権限の案内は [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) をご覧ください。

### ドキュメント一覧

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — 製品目標、KPI、3キャプチャモード、キャンバス/IME/Undo、手動マスク、出力プロファイル
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 性能・状態遷移、TS コア vs Rust 所有権、Geometry JSON v1 と契約 14種
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 3層バックエンド（Mode 0 / Mode 1 / Mode 2）、セキュリティ隔離、`プロファイル × Mode` 出力表
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 垂直スライス順序（Slice 0〜4）、実機合格基準、確定決定台帳
5. [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) — Windows/macOS インストール・署名状態・画面収録権限の復旧案内
6. [skills/drawprompt/INSTALL_GUIDE.md](skills/drawprompt/INSTALL_GUIDE.md) — 主要 5種コーディングエージェント向け同梱スキルの手動インストール手順
7. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — 作業状況、自動検証結果および引き継ぎガイド

---

## 한국어

화면 캡처나 사진 위에 **무엇을 어떻게 바꿀지** 그리면, `draw2prompt`가 코딩 에이전트나 영상·이미지 생성 도구에 전달할 지시문과 주석 이미지를 만듭니다.

### 눈밭에 뛰어드는 여우의 움직임 그리기

**“카메라는 고정. 여우가 착지할 때 눈가루가 튀게 해 주세요.”**

붉은여우의 윤곽을 라쏘로 따라 그리고 코끝에서 착지할 곳까지 화살표를 긋습니다. 마지막으로 위 문장을 메모에 적습니다.

![붉은여우의 윤곽을 파란색으로 따라 그리고 눈밭을 향해 주황색 화살표를 그린 뒤 메모를 입력하고 PNG를 저장하는 모습](docs/assets/demo-workflow.gif)

[전체 작업 영상 · 12초 MP4](docs/assets/demo-workflow.mp4) · [작업 화면](docs/assets/demo-workspace.png) · [저장한 주석 PNG](docs/assets/demo-annotated-export.png)

브라우저 버전의 **영상·이미지 툴** 프로파일에서 화살표의 시작점이 여우에 자동으로 연결됩니다. 아래는 Mode 0에서 만든 지시문의 일부입니다(`ko`):

```text
- 1) [대상 지정 / 라쏘] 위치: 중앙 (13.3%, 24.4%, 45.0%×32.7%) · 메모: "붉은여우"
- 2) [피사체 이동 / 화살표] 1번 대상에서 오른쪽 아래(46.72°, 대각선 대비 20.1%) 지시 · 메모: "눈 속으로 다이빙"
[전체 메모] 카메라는 고정. 여우가 착지할 때 눈가루가 튀게 해 주세요.
```

사진 제공 [NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [이용 조건](NOTICE)

### 지원 환경

- **1차 타깃 플랫폼**: Windows + macOS 동시 지원 (Tauri v2 · React/TypeScript · Rust)
- **지원 언어 (UI 및 출력)**: **English (기본)**, **中文 (`zh`)**, **日本語 (`ja`)**, **한국어 (`ko`)** — 데스크톱 앱과 브라우저 하네스 모두 즉시 전환 지원
- **주력 코딩 에이전트 5종**: Codex, Claude Code, Antigravity, OpenCode, Kiro
- **프라이버시 기본값**: 오프라인 **Mode 0** 기본(외부 전송 OFF), 수동 사각형 가리기(`redact`), BYOK API 키 OS 키체인 저장, 구독 CLI 5종 Opt-in(연결·검증·동의 후 기본 `Enter` 선택 가능)
- **라이선스**: **Apache-2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE) · https://github.com/bunnyloop7)

### 핵심 기능

- **4개 언어 UI & 프롬프트 출력 (`en` 기본 · `zh` · `ja` · `ko`)**: 에디터 UI, Mode 0 구조화 프롬프트(`drawprompt-format: 1`), 오류 카탈로그를 영어(기본)·중국어·일본어·한국어로 전환할 수 있습니다.
- **캡처 3모드 + 마지막 선택 기억**: 사각 영역 드래그(최초 기본) · 창 영역 호버 크롭 · 화면 전체 전환 지원.
- **도형 자동 판별 + 즉시 전환**: 열린 경로는 끝점 자동 화살표, 닫힌 경로는 사각형·원·라쏘 자동 판별(`Tab`으로 손실 없이 즉시 전환, 물리 px 기준 정확한 각도·8방위·길이 비율 계산).
- **불변 번호 배지 & 명시적 대상 연결**: 도형 삭제 시 번호 재부여를 막아 메모 상호 참조를 보호하며, 화살표 시작/도착 대상(`from_ids`/`to_ids`)을 자동 연결하고 수동 교정할 수 있습니다.
- **수동 민감 영역 가리기 (`R`)**: 크롭으로 가리기 어려운 메신저·API 키 영역을 불투명 박스로 픽셀에 직접 베이킹합니다.
- **한글/CJK IME 안전 UX**: `event.code` 기반 단축키와 `isComposing || keyCode === 229` 가드로 한글·중국어·일본어 조합 중 `Enter` 오복사를 방지합니다.
- **3단 백엔드 구조**:
  - **Mode 0 (기본)**: 무료·오프라인 즉시 변환 (`drawprompt-format: 1`, `en`/`zh`/`ja`/`ko`, 스킬 미설치 환경 자기완결 텍스트 기본).
  - **Mode 1 (BYOK API / Ollama)**: OpenAI-compatible(Ollama 포함), Gemini, Anthropic 어댑터 + OS 키체인 격리.
  - **Mode 2 (구독 CLI 5종 Opt-in)**: Codex, Claude Code, Antigravity, OpenCode, Kiro — OAuth/auth 추출 금지, `.cmd`/`.ps1` shim 차단, 연결·검증·동의 통과 후 기본 `Enter` 백엔드 선택 가능.

### 빠른 시작 (Development)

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

### 문서 목차

1. [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) — 제품 목표, KPI, 캡처 3모드·캔버스 입력/IME/Undo·수동 가리기·출력 프로파일
2. [docs/02_ARCHITECTURE_AND_CONTRACTS.md](docs/02_ARCHITECTURE_AND_CONTRACTS.md) — Tauri v2 성능·상태 머신, TS 코어 vs Rust 소유권, 기하 JSON v1 규격 및 계약 14종
3. [docs/03_PROVIDER_CLI_AND_TOS_POLICY.md](docs/03_PROVIDER_CLI_AND_TOS_POLICY.md) — 3단 백엔드(Mode 0 / Mode 1 / Mode 2), 보안 격리, `프로파일 × Mode` 출력 표
4. [docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md](docs/04_MVP_MILESTONES_AND_OPEN_QUESTIONS.md) — v1.0 내부 수직 조각 순서(Slice 0~4), 단계별 실기기 통과 기준, 확정 결정 원장
5. [docs/INSTALL_AND_PERMISSIONS.md](docs/INSTALL_AND_PERMISSIONS.md) — Windows/macOS 설치·서명 상태·화면 녹화 권한 복구 안내
6. [skills/drawprompt/INSTALL_GUIDE.md](skills/drawprompt/INSTALL_GUIDE.md) — 5종 코딩 에이전트 번들 스킬 수동 설치 안내
7. [docs/STATUS_AND_HANDOFF.md](docs/STATUS_AND_HANDOFF.md) — 작업 현황, 자동 검증 결과 및 중단·재개 가이드

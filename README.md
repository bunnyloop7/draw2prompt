# draw2prompt

[English](#english) · [中文](#中文) · [日本語](#日本語) · [한국어](#한국어)

---

## English

Draw **what to change and how** directly on a screenshot or photo, and `draw2prompt` turns your annotations into structured instructions and an annotated image ready for coding agents or AI video/image generation tools.

### Two arrows, one fox

Pause the [original clip](docs/assets/fox-original.mp4) at **1.00 s** and open that frame in the Windows app. Lasso the fox. The first arrow shows how to lift its tail. The second marks where its nose should land.

![Draw two motion arrows on the paused frame, copy the prompt and watch the first Blender render](docs/assets/fox-workflow.gif)

[Watch the demo and comparison](docs/assets/fox-workflow.mp4) · [First render](docs/assets/fox-result.mp4) · [Annotated frame](docs/assets/fox-frame.png) · [Copied prompt](docs/assets/fox-prompt.txt) · [Geometry](docs/assets/fox-geometry.json)

We pasted the timing and camera note into draw2prompt and clicked **Primary Copy**. A fresh Codex session received the original Blender scene, the Mode 0 text and its annotated PNG. We withheld the previous conversation, demo, edit code and geometry JSON.

The video combines an automated recording of the Windows app with playback of the agent’s first Blender render. We kept the animation unchanged. At landing (2.33 s), the projected center of the nose was **1.7 px** from the arrow tip in the 960×540 frame. Only the local image path has been replaced in the published prompt.

<details>
<summary>Mode 0 · English text copied from the app</summary>

```text
drawprompt-format: 1
[Language] en
[Reference Image] fox-frame.png
[Task] Interpret the visual edit intent from the annotated image and observed geometry below. Confirm any ambiguous or conflicting details before acting.
[Observed Geometry]
- 1) [target / lasso] region: center (17.3%, 38.9%, 36.7%x38.0%) | memo: "Red fox"
- 2) [subject motion / arrow] from #1 up-left (245.72deg, 17.0% of diagonal) | memo: "Lift tail"
- 3) [subject motion / arrow] from #1 down-right (30.83deg, 19.9% of diagonal) | memo: "Pounce — nose here"
[Global Note] At 1s, lift tail, then pounce. Snow spray. Fixed camera.
[Execution Policy] Always confirm when target or action is ambiguous/conflicting, and operate strictly within the host agent's existing approval policy.
```

</details>

Fox adapted from the Khronos glTF samples · PixelMannen, tomkranis, AsoboStudio, scurest · [Credits and licenses](NOTICE)

<details>
<summary>Photo example · Marking the tail and the landing spot</summary>

**The tail flicks up as the fox dives down into the snow.**

Trace the fox once with the lasso (#1). Draw from the tail toward the upper left (#2, `Lift tail`), then from the nose toward the landing spot at the lower right (#3, `Dive into snow`). Keep the camera fixed and ask for powder to fly up on impact.

![A lasso around the fox and two arrows showing the tail lift and the landing spot](docs/assets/demo-workflow.gif)

[Workflow · 9s MP4](docs/assets/demo-workflow.mp4) · [Workspace](docs/assets/demo-workspace.png) · [Annotated PNG](docs/assets/demo-annotated-export.png)

Both arrows link to #1. The notes distinguish a change in pose from a change in position. To move the fox without changing its pose, draw only the second arrow and write “Keep the pose. Move the whole fox to the arrow tip.”

<details>
<summary>Mode 0 output in the browser’s Video / Image Tool profile</summary>

```text
- 1) [target / lasso] region: center (13.3%, 24.5%, 45.0%x32.7%) | memo: "Red fox"
- 2) [subject motion / arrow] from #1 up-left (241.21deg, 15.1% of diagonal) | memo: "Lift tail"
- 3) [subject motion / arrow] from #1 down-right (46.72deg, 20.1% of diagonal) | memo: "Dive into snow"
[Global Note] Fixed camera. Spray powder snow on landing.
```

</details>

Photo credit: [NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [License & Terms](NOTICE)

</details>

### Four tasks, four first attempts

We recorded the Windows app and gave each task to a fresh Codex session. Each received the original file or source code, the Mode 0 text and its annotated PNG. No previous conversation, example result or separate geometry JSON was supplied. The clips pair the recorded steps with the first output from each session.

| UI development | Demo recording |
| --- | --- |
| ![UI development](docs/assets/cases/ui/preview.gif)<br>We moved **Export PNG** below the palette in Orbit, a small curve editor built for these examples. The downloaded PNG matched the canvas byte for byte.<br>[Full video](docs/assets/cases/ui/workflow.mp4) · [Result](docs/assets/cases/ui/result.mp4) · [Prompt](docs/assets/cases/ui/prompt.txt) · [Annotation](docs/assets/cases/ui/annotated.png) | ![Demo recording](docs/assets/cases/demo/preview.gif)<br>The script selected **Knot**, dragged **Twist** to 75%, then clicked **Sunset**. The nine-second recording ends with a two-second hold.<br>[Full video](docs/assets/cases/demo/workflow.mp4) · [Result](docs/assets/cases/demo/result.mp4) · [Prompt](docs/assets/cases/demo/prompt.txt) · [Annotation](docs/assets/cases/demo/annotated.png) |

| Photo editing | Bug fix |
| --- | --- |
| ![Photo editing](docs/assets/cases/photo/preview.gif)<br>The fox moved right, but its center landed at about 65% of the image width. The arrow pointed to 72%. Some grass changed too.<br>[Full video](docs/assets/cases/photo/workflow.mp4) · [Result](docs/assets/cases/photo/result.mp4) · [Prompt](docs/assets/cases/photo/prompt.txt) · [Annotation](docs/assets/cases/photo/annotated.png)<br>[Photo](docs/assets/cases/photo/result.png) · [Image tool request](docs/assets/cases/photo/editor-request.txt) | ![Bug fix](docs/assets/cases/bug/preview.gif)<br>Typing the same keys produced `Movefoxright` in the Windows app and `Move fox right` in a patched test copy. The patch is confined to that copy.<br>[Full video](docs/assets/cases/bug/workflow.mp4) · [Result](docs/assets/cases/bug/result.mp4) · [Prompt](docs/assets/cases/bug/prompt.txt) · [Annotation](docs/assets/cases/bug/annotated.png) |

The UI task used the text shown in the app preview. The other three used **Primary Copy**. Published prompts use a relative PNG path. For the photo, the agent interpreted the arrow and sent a separate request to the image editor.

Photo and bug examples · [NPS / Neal Herbert](NOTICE)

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

### 用两支箭头标出红狐的动作和落点

将[原视频](docs/assets/fox-original.mp4)暂停在 **1.00 秒**，用 Windows 桌面应用打开这一帧。用套索圈住红狐，第一支箭头标出尾巴上扬的方向，第二支箭头指向鼻尖落地的位置。

![在暂停画面上画两支箭头，复制指令并查看 Blender 首次渲染的结果](docs/assets/fox-workflow.gif)

[操作录像与前后对比](docs/assets/fox-workflow.mp4) · [首次渲染](docs/assets/fox-result.mp4) · [标注画面](docs/assets/fox-frame.png) · [复制的指令](docs/assets/fox-prompt.txt) · [几何数据](docs/assets/fox-geometry.json)

粘贴时间和镜头要求后，点击 **Primary Copy**。新的 Codex 会话收到了原始 Blender 场景、Mode 0 文本及其引用的标注 PNG。我们没有提供之前的对话、演示、修改代码或几何 JSON。

视频将 Windows 应用的自动化操作录像与智能体编写代码后在 Blender 中首次渲染的结果剪辑在一起，动画未再调整。落地时（2.33 秒），鼻子中心在 960×540 画面上的投影与箭头尖端相距 **1.7 像素**。公开的指令只替换了本地图片路径。

<details>
<summary>Mode 0 · 从应用复制的英文文本</summary>

```text
drawprompt-format: 1
[Language] en
[Reference Image] fox-frame.png
[Task] Interpret the visual edit intent from the annotated image and observed geometry below. Confirm any ambiguous or conflicting details before acting.
[Observed Geometry]
- 1) [target / lasso] region: center (17.3%, 38.9%, 36.7%x38.0%) | memo: "Red fox"
- 2) [subject motion / arrow] from #1 up-left (245.72deg, 17.0% of diagonal) | memo: "Lift tail"
- 3) [subject motion / arrow] from #1 down-right (30.83deg, 19.9% of diagonal) | memo: "Pounce — nose here"
[Global Note] At 1s, lift tail, then pounce. Snow spray. Fixed camera.
[Execution Policy] Always confirm when target or action is ambiguous/conflicting, and operate strictly within the host agent's existing approval policy.
```

</details>

红狐改编自 Khronos glTF 示例 · PixelMannen, tomkranis, AsoboStudio, scurest · [署名与许可](NOTICE)

<details>
<summary>照片示例 · 标注尾巴动作和落点</summary>

**尾巴向上扬，红狐向右下方扑进雪里。**

用套索圈出红狐（#1）。从尾巴向左上方画箭头（#2，`Lift tail`），再从鼻尖向右下方的落点画箭头（#3，`Dive into snow`）。在全局备注中写明固定镜头，落地时扬起雪粉。

![用套索圈出红狐，分别画出尾巴上扬和身体扑入雪地的路线](docs/assets/demo-workflow.gif)

[操作演示 · 9 秒 MP4](docs/assets/demo-workflow.mp4) · [工作区截图](docs/assets/demo-workspace.png) · [标注 PNG](docs/assets/demo-annotated-export.png)

两支箭头都关联到 #1。备注分别说明局部动作和整体位移。如果只想调整位置，只画第二支箭头，注明“保持姿势不变，将整只红狐移至箭头所指的位置”。

<details>
<summary>浏览器版视频·图像工具的 Mode 0 输出节选（保留英文备注）</summary>

```text
- 1) [目标区域 / 套索] 位置：中央 (13.3%, 24.5%, 45.0%×32.7%) · 备注："Red fox"
- 2) [主体移动 / 箭头] 从 #1 出发向左上（241.21°，占对角线 15.1%） · 备注："Lift tail"
- 3) [主体移动 / 箭头] 从 #1 出发向右下（46.72°，占对角线 20.1%） · 备注："Dive into snow"
[全局备注] Fixed camera. Spray powder snow on landing.
```

</details>

照片来源：[NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [使用条款](NOTICE)

</details>

### 四个任务，四次首次尝试

我们录下了 Windows 应用的实际操作，并为每个任务单独开启一个 Codex 会话。每个会话只收到原始文件或源代码、Mode 0 指令及标注 PNG。没有提供先前的对话、示例结果或额外的坐标 JSON。视频将操作录像与各会话的首次结果剪辑在一起。

| 界面开发 | 自动录制演示 |
| --- | --- |
| ![界面开发](docs/assets/cases/ui/preview.gif)<br>在为演示编写的曲线编辑器 Orbit 中，将 **Export PNG** 移到调色板下方。下载的 PNG 与画布导出的数据逐字节一致。<br>[完整录像](docs/assets/cases/ui/workflow.mp4) · [结果视频](docs/assets/cases/ui/result.mp4) · [指令](docs/assets/cases/ui/prompt.txt) · [标注图](docs/assets/cases/ui/annotated.png) | ![自动录制演示](docs/assets/cases/demo/preview.gif)<br>脚本选择 **Knot**，把 **Twist** 拖到 75%，再点击 **Sunset**。录像长 9 秒，最后停留 2 秒。<br>[完整录像](docs/assets/cases/demo/workflow.mp4) · [结果视频](docs/assets/cases/demo/result.mp4) · [指令](docs/assets/cases/demo/prompt.txt) · [标注图](docs/assets/cases/demo/annotated.png) |

| 照片编辑 | 修复输入错误 |
| --- | --- |
| ![照片编辑](docs/assets/cases/photo/preview.gif)<br>红狐向右移动，但其中心约在画面宽度的 65% 处，箭头指向 72% 处。部分草丛也发生了变化。<br>[完整录像](docs/assets/cases/photo/workflow.mp4) · [结果视频](docs/assets/cases/photo/result.mp4) · [指令](docs/assets/cases/photo/prompt.txt) · [标注图](docs/assets/cases/photo/annotated.png)<br>[结果照片](docs/assets/cases/photo/result.png) · [图片编辑请求](docs/assets/cases/photo/editor-request.txt) | ![修复输入错误](docs/assets/cases/bug/preview.gif)<br>输入相同的按键，Windows 应用显示 `Movefoxright`，打补丁的测试副本显示 `Move fox right`。修复仅应用于测试副本。<br>[完整录像](docs/assets/cases/bug/workflow.mp4) · [结果视频](docs/assets/cases/bug/result.mp4) · [指令](docs/assets/cases/bug/prompt.txt) · [标注图](docs/assets/cases/bug/annotated.png) |

界面任务使用应用预览中的文本，其他三个任务使用 **Primary Copy** 复制的文本。公开的指令将 PNG 路径改为相对路径。照片任务中，智能体解读箭头后向图片编辑工具发送了单独的请求。

照片编辑与错误修复示例 · [NPS / Neal Herbert](NOTICE)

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

### 2 本の矢印でしっぽの動きと着地点を伝える

[元の動画](docs/assets/fox-original.mp4)を **1.00 秒**で止め、そのフレームを Windows 版アプリで開きます。投げ縄でキツネを囲み、1 本目の矢印でしっぽを上げる方向、2 本目で鼻先の着地点を示します。

![静止画に矢印を描き、指示をコピーして Blender の初回レンダリングを見る](docs/assets/fox-workflow.gif)

[操作録画と前後の比較](docs/assets/fox-workflow.mp4) · [初回レンダリング](docs/assets/fox-result.mp4) · [注釈付き画像](docs/assets/fox-frame.png) · [コピーした指示](docs/assets/fox-prompt.txt) · [座標データ](docs/assets/fox-geometry.json)

動きのタイミングとカメラの指示を貼り付け、**Primary Copy** を押しました。新しい Codex セッションに渡したのは元の Blender シーン、Mode 0 のテキスト、参照先の注釈付き PNG です。以前の会話やデモ、編集コード、座標 JSON は渡していません。

動画では Windows 版アプリを自動操作した録画に、エージェントがコードを書いて Blender で初めてレンダリングした映像をそのままつなぎました。着地時（2.33 秒）、960×540 の画面に投影した鼻の中心と矢印の先端との距離は **1.7 ピクセル**でした。公開した指示は画像のローカルパスだけを置き換えました。

<details>
<summary>Mode 0 · アプリからコピーした英語の指示</summary>

```text
drawprompt-format: 1
[Language] en
[Reference Image] fox-frame.png
[Task] Interpret the visual edit intent from the annotated image and observed geometry below. Confirm any ambiguous or conflicting details before acting.
[Observed Geometry]
- 1) [target / lasso] region: center (17.3%, 38.9%, 36.7%x38.0%) | memo: "Red fox"
- 2) [subject motion / arrow] from #1 up-left (245.72deg, 17.0% of diagonal) | memo: "Lift tail"
- 3) [subject motion / arrow] from #1 down-right (30.83deg, 19.9% of diagonal) | memo: "Pounce — nose here"
[Global Note] At 1s, lift tail, then pounce. Snow spray. Fixed camera.
[Execution Policy] Always confirm when target or action is ambiguous/conflicting, and operate strictly within the host agent's existing approval policy.
```

</details>

Khronos glTF サンプルのキツネを改変 · PixelMannen, tomkranis, AsoboStudio, scurest · [クレジットとライセンス](NOTICE)

<details>
<summary>写真の例 · しっぽの動きと着地点を示す</summary>

**しっぽを跳ね上げながら、キツネが右下の雪に飛び込む。**

投げ縄でキツネを囲みます（#1）。しっぽから左上へ矢印を引き（#2、`Lift tail`）、鼻先から右下の着地点へもう一本引きます（#3、`Dive into snow`）。全体メモには、カメラを固定して着地時に雪しぶきを上げるように書きます。

![キツネを投げ縄で囲み、しっぽの動きと着地点を二本の矢印で指定する操作](docs/assets/demo-workflow.gif)

[操作動画 · 9秒 MP4](docs/assets/demo-workflow.mp4) · [作業画面](docs/assets/demo-workspace.png) · [注釈付き PNG](docs/assets/demo-annotated-export.png)

どちらの矢印も #1 にリンクされます。メモで体の一部の動きと全身の移動を区別します。位置だけを変えたいときは、二本目の矢印だけを引き、「姿勢を保ったまま、キツネ全体を矢印の先に移動」と書きます。

<details>
<summary>ブラウザ版の動画・画像ツールでの Mode 0 出力例（入力したメモは英語のままです）</summary>

```text
- 1) [対象指定 / 投げ縄] 位置: 中央 (13.3%, 24.5%, 45.0%×32.7%) ・メモ: "Red fox"
- 2) [被写体移動 / 矢印] #1から左上方向（241.21°、対角線比 15.1%）を指示 ・メモ: "Lift tail"
- 3) [被写体移動 / 矢印] #1から右下方向（46.72°、対角線比 20.1%）を指示 ・メモ: "Dive into snow"
[全体メモ] Fixed camera. Spray powder snow on landing.
```

</details>

写真提供：[NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [利用条件](NOTICE)

</details>

### 4 つの作業と最初の結果

Windows 版の操作を録画し、作業ごとに新しい Codex セッションを開きました。渡したのは元のファイルまたはソースコード、Mode 0 の指示、注釈付き PNG です。以前の会話、完成例、座標 JSON は渡していません。動画では操作の録画と各セッションの最初の結果をつないでいます。

| UI 開発 | デモの自動録画 |
| --- | --- |
| ![UI 開発](docs/assets/cases/ui/preview.gif)<br>この例のために作った曲線エディター Orbit で、**Export PNG** をパレットの下に移動しました。ダウンロードした PNG はキャンバスの出力とバイト単位で一致しました。<br>[全編](docs/assets/cases/ui/workflow.mp4) · [結果の動画](docs/assets/cases/ui/result.mp4) · [指示文](docs/assets/cases/ui/prompt.txt) · [注釈画像](docs/assets/cases/ui/annotated.png) | ![デモの自動録画](docs/assets/cases/demo/preview.gif)<br>スクリプトが **Knot** を選び、**Twist** を 75% までドラッグして **Sunset** をクリックしました。録画は 9 秒間で、最後の 2 秒間は結果を表示します。<br>[全編](docs/assets/cases/demo/workflow.mp4) · [結果の動画](docs/assets/cases/demo/result.mp4) · [指示文](docs/assets/cases/demo/prompt.txt) · [注釈画像](docs/assets/cases/demo/annotated.png) |

| 写真編集 | 入力不具合の修正 |
| --- | --- |
| ![写真編集](docs/assets/cases/photo/preview.gif)<br>キツネは右に移動しましたが、中心は画面幅の約 65% の位置でした。矢印の先は 72% です。草の形も一部変わりました。<br>[全編](docs/assets/cases/photo/workflow.mp4) · [結果の動画](docs/assets/cases/photo/result.mp4) · [指示文](docs/assets/cases/photo/prompt.txt) · [注釈画像](docs/assets/cases/photo/annotated.png)<br>[編集後の写真](docs/assets/cases/photo/result.png) · [画像編集ツールへの指示](docs/assets/cases/photo/editor-request.txt) | ![入力不具合の修正](docs/assets/cases/bug/preview.gif)<br>同じキー操作で、Windows 版には `Movefoxright`、修正したテスト用コピーには `Move fox right` と表示されました。修正はテスト用コピーだけに適用しました。<br>[全編](docs/assets/cases/bug/workflow.mp4) · [結果の動画](docs/assets/cases/bug/result.mp4) · [指示文](docs/assets/cases/bug/prompt.txt) · [注釈画像](docs/assets/cases/bug/annotated.png) |

UI の例にはアプリのプレビューに表示された文を、ほかの 3 例には **Primary Copy** の出力を使いました。公開用に PNG のパスを相対パスにしました。写真の例では、エージェントが矢印を読み取り、画像編集ツールに別途指示を送りました。

写真編集と不具合修正の例 · [NPS / Neal Herbert](NOTICE)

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

### 화살표 두 개로 꼬리 동작과 착지점 지정하기

[원본 영상](docs/assets/fox-original.mp4)을 **1.00초**에서 멈추고 그 프레임을 Windows 앱에서 엽니다. 라쏘로 여우를 감싼 뒤 첫 화살표로 꼬리를 들어 올릴 방향을, 두 번째 화살표로 코끝이 닿을 지점을 표시합니다.

![정지 화면에 두 화살표를 그리고 지시문을 복사한 뒤 Blender 첫 렌더 결과를 보는 과정](docs/assets/fox-workflow.gif)

[실제 조작 영상과 전후 비교](docs/assets/fox-workflow.mp4) · [첫 결과 영상](docs/assets/fox-result.mp4) · [주석 이미지](docs/assets/fox-frame.png) · [복사한 지시문](docs/assets/fox-prompt.txt) · [좌표 데이터](docs/assets/fox-geometry.json)

동작 시점과 카메라 지시를 전체 메모에 붙여넣고 **Primary Copy**를 눌렀습니다. 새 Codex 세션에 전달한 자료는 원본 Blender 장면, Mode 0 지시문, 지시문이 가리키는 주석 PNG입니다. 이전 대화와 시연 영상, 편집 코드, 좌표 JSON은 전달하지 않았습니다.

Windows 앱을 자동 조작한 녹화와 코딩 에이전트가 Blender에서 구현한 첫 결과를 이어 붙였습니다. 동작은 다시 손보지 않았습니다. 착지 시점(2.33초)에 960×540 화면에 투영한 코 중심과 화살표 끝의 거리는 **1.7px**이었습니다. 공개한 지시문은 로컬 이미지 경로만 바꿨습니다.

<details>
<summary>Mode 0 · 앱에서 복사한 영어 지시문</summary>

```text
drawprompt-format: 1
[Language] en
[Reference Image] fox-frame.png
[Task] Interpret the visual edit intent from the annotated image and observed geometry below. Confirm any ambiguous or conflicting details before acting.
[Observed Geometry]
- 1) [target / lasso] region: center (17.3%, 38.9%, 36.7%x38.0%) | memo: "Red fox"
- 2) [subject motion / arrow] from #1 up-left (245.72deg, 17.0% of diagonal) | memo: "Lift tail"
- 3) [subject motion / arrow] from #1 down-right (30.83deg, 19.9% of diagonal) | memo: "Pounce — nose here"
[Global Note] At 1s, lift tail, then pounce. Snow spray. Fixed camera.
[Execution Policy] Always confirm when target or action is ambiguous/conflicting, and operate strictly within the host agent's existing approval policy.
```

</details>

Khronos glTF 샘플 여우 모델 수정 · PixelMannen, tomkranis, AsoboStudio, scurest · [제작자와 이용 조건](NOTICE)

<details>
<summary>사진 예시 · 꼬리 동작과 착지점 표시하기</summary>

**여우가 꼬리를 치켜들며 오른쪽 아래 눈밭에 뛰어듭니다.**

라쏘로 여우를 한 번만 감쌉니다(#1). 꼬리 끝에서 왼쪽 위로 화살표를 그려 `Lift tail`(#2), 코끝에서 오른쪽 아래 착지점까지 그려 `Dive into snow`(#3)라고 적습니다. 전체 메모에는 카메라를 고정하고 착지할 때 눈가루가 튀도록 요청합니다.

![여우의 윤곽을 따라 그린 뒤 꼬리 동작과 착지 위치를 화살표 두 개로 지정하는 과정](docs/assets/demo-workflow.gif)

[작업 영상 · 9초 MP4](docs/assets/demo-workflow.mp4) · [작업 화면](docs/assets/demo-workspace.png) · [주석 PNG](docs/assets/demo-annotated-export.png)

두 화살표가 모두 여우 #1에 연결됩니다. 어느 부위를 움직일지, 몸 전체를 어디로 옮길지는 메모로 구분합니다. **위치만 바꾸려면** 두 번째 화살표만 그리고 “자세는 그대로 두고 여우 전체를 화살표 끝으로 옮겨 주세요”라고 적습니다.

<details>
<summary>브라우저 버전 영상·이미지 툴의 Mode 0 출력 일부입니다. 직접 입력한 영어 메모는 그대로 유지됩니다.</summary>

```text
- 1) [대상 지정 / 라쏘] 위치: 중앙 (13.3%, 24.5%, 45.0%×32.7%) · 메모: "Red fox"
- 2) [피사체 이동 / 화살표] 1번 대상에서 왼쪽 위(241.21°, 대각선 대비 15.1%) 지시 · 메모: "Lift tail"
- 3) [피사체 이동 / 화살표] 1번 대상에서 오른쪽 아래(46.72°, 대각선 대비 20.1%) 지시 · 메모: "Dive into snow"
[전체 메모] Fixed camera. Spray powder snow on landing.
```

</details>

사진 제공 [NPS / Neal Herbert, *Hunting fox, Hayden Valley*](https://commons.wikimedia.org/wiki/File:Hunting_fox%2C_Hayden_Valley_%2832953742594%29.jpg) · [이용 조건](NOTICE)

</details>

### 네 가지 작업의 첫 결과

Windows 앱을 자동 조작해 녹화하고 작업마다 새 Codex 세션을 열었습니다. 각 세션에 전달한 자료는 원본 파일이나 소스 코드, Mode 0 지시문, 주석 PNG입니다. 이전 대화, 완성 예시, 별도 좌표 JSON은 전달하지 않았습니다. 영상은 앱 조작 녹화와 각 세션의 첫 결과를 이어 붙였습니다.

| UI 개발 | 시연 자동 녹화 |
| --- | --- |
| ![UI 개발](docs/assets/cases/ui/preview.gif)<br>예제용으로 만든 곡선 편집기 Orbit에서 **Export PNG** 버튼을 팔레트 아래로 옮겼습니다. 내려받은 PNG는 캔버스 출력과 바이트 단위로 일치했습니다.<br>[전체 영상](docs/assets/cases/ui/workflow.mp4) · [결과 영상](docs/assets/cases/ui/result.mp4) · [지시문](docs/assets/cases/ui/prompt.txt) · [주석 PNG](docs/assets/cases/ui/annotated.png) | ![시연 자동 녹화](docs/assets/cases/demo/preview.gif)<br>스크립트가 **Knot**을 선택하고 **Twist**를 75%까지 드래그한 뒤 **Sunset**을 눌렀습니다. 9초 녹화의 마지막 2초는 결과 화면입니다.<br>[전체 영상](docs/assets/cases/demo/workflow.mp4) · [결과 영상](docs/assets/cases/demo/result.mp4) · [지시문](docs/assets/cases/demo/prompt.txt) · [주석 PNG](docs/assets/cases/demo/annotated.png) |

| 사진 편집 | 입력 버그 수정 |
| --- | --- |
| ![사진 편집](docs/assets/cases/photo/preview.gif)<br>여우가 오른쪽으로 이동했지만 중심은 화면 너비의 약 65% 지점에 멈췄습니다. 화살표 끝은 72% 지점이었고 주변 풀도 일부 달라졌습니다.<br>[전체 영상](docs/assets/cases/photo/workflow.mp4) · [결과 영상](docs/assets/cases/photo/result.mp4) · [지시문](docs/assets/cases/photo/prompt.txt) · [주석 PNG](docs/assets/cases/photo/annotated.png)<br>[편집 사진](docs/assets/cases/photo/result.png) · [이미지 도구에 보낸 요청](docs/assets/cases/photo/editor-request.txt) | ![입력 버그 수정](docs/assets/cases/bug/preview.gif)<br>같은 키를 입력했을 때 Windows 앱은 `Movefoxright`, 수정한 테스트 복사본은 `Move fox right`로 표시했습니다. 수정은 테스트 복사본에만 적용했습니다.<br>[전체 영상](docs/assets/cases/bug/workflow.mp4) · [결과 영상](docs/assets/cases/bug/result.mp4) · [지시문](docs/assets/cases/bug/prompt.txt) · [주석 PNG](docs/assets/cases/bug/annotated.png) |

UI 사례에는 앱 미리보기 원문을, 나머지 세 사례에는 **Primary Copy** 출력을 썼습니다. 공개용 지시문의 PNG 경로는 상대 경로로 바꿨습니다. 사진은 에이전트가 화살표를 해석해 이미지 편집 도구에 별도로 요청했습니다.

사진 편집과 버그 수정 사례 · [NPS / Neal Herbert](NOTICE)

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

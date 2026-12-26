# draw2prompt

[English](#english) · [中文](#中文) · [日本語](#日本語) · [한국어](#한국어)

[![Buy me a coffee](https://img.shields.io/badge/Buy_me_a_coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/bunnyloop)

> Circle the target, draw an arrow, copy a structured prompt + annotated PNG for your coding agent — offline by default.

![Draw two motion arrows on a paused frame, copy the prompt, and watch the coding agent edit the scene](docs/assets/fox-workflow.gif)

### Download

| Platform | Installer | Notes |
| --- | --- | --- |
| **Windows (x64)** | [**draw2prompt-windows-x64-setup.exe**](https://github.com/bunnyloop7/draw2prompt/releases/latest/download/draw2prompt-windows-x64-setup.exe) | Windows 10/11 · Unsigned (*More info → Run anyway* on SmartScreen) |
| **macOS 14.0+ (Universal)** | [**draw2prompt-macos-universal.dmg**](https://github.com/bunnyloop7/draw2prompt/releases/latest/download/draw2prompt-macos-universal.dmg) | Apple Silicon & Intel · Ad-hoc signed ([Gatekeeper guide](docs/INSTALL_AND_PERMISSIONS.md)) |

[All Releases & `SHA256SUMS.txt`](https://github.com/bunnyloop7/draw2prompt/releases) · [Install & Permissions Guide](docs/INSTALL_AND_PERMISSIONS.md)

---

## English

> Inspired by xQc's rolling motion prompt.

“Move the fox a little to the right.” How far is a little? **Circle the fox and draw an arrow to the spot you mean.** `draw2prompt` turns those marks and your notes into a structured prompt and an annotated PNG for a coding agent.

1. Pause a video at the moment you want to change and capture that frame. You can also capture an app window or open a photo.
2. Circle the target and draw an arrow to show direction or destination. Add a short note for timing or constraints, such as “Start at 1 s. Keep the camera still.”
3. With the default settings (Mode 0, local coding agent), click **Primary Copy** and paste the prompt into your agent. Attach the annotated PNG if the agent cannot open the path in the prompt. Give it access to the original file or code you want it to edit.

The prompt records which target each arrow belongs to, its direction and length, and your notes. The PNG shows the exact points you drew on.

[Animation](#example-en-animation) · [UI development](#example-en-ui) · [Demo recording](#example-en-demo) · [Photo editing](#example-en-photo) · [Bug fix](#example-en-bug)

<a name="example-en-animation"></a>

### Two arrows, one fox

Use two arrows when **one part of a character moves and the whole character changes position**. Here the fox raises its tail before it pounces.

Pause the [original clip](docs/assets/fox-original.mp4) at **1.00 s**, capture the frame and lasso the fox once. Draw up and left from the tail and write `Lift tail`. Draw from the nose to the landing spot and write `Pounce — nose here`. We specified the timing, snow spray and fixed camera in the global note and supplied the original Blender scene.

![Draw two motion arrows on the paused frame, copy the prompt and watch the first Blender render](docs/assets/fox-workflow.gif)

[Watch the demo and comparison](docs/assets/fox-workflow.mp4) · [First render](docs/assets/fox-result.mp4) · [Annotated frame](docs/assets/fox-frame.png) · [Copied prompt](docs/assets/fox-prompt.txt) · [Geometry](docs/assets/fox-geometry.json)

The prompt links both arrows to the fox (`#1`). The agent could see where each arrow started in the PNG and used the notes to animate the tail joints first, then move the whole fox in Blender. At landing (2.33 s), the projected center of the nose was **1.7 px** from the arrow tip in the 960×540 frame.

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

This short clip shows how to describe the same movement on a still photo for an image or video tool.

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

### Four more ways to use draw2prompt

<a name="example-en-ui"></a>

#### UI development

“Move the button down” leaves the destination open to interpretation. In Orbit, a curve editor built for these examples, we circled **Export PNG** and drew an arrow to the space below the palette. The note specified a full-width coral button that still downloads a PNG.

![UI development](docs/assets/cases/ui/preview.gif)

[Full video](docs/assets/cases/ui/workflow.mp4) · [Result](docs/assets/cases/ui/result.mp4) · [Prompt](docs/assets/cases/ui/prompt.txt) · [Annotation](docs/assets/cases/ui/annotated.png)

The agent changed the HTML and CSS. Clicking the relocated button downloaded a PNG that matched the canvas output byte for byte.

<a name="example-en-demo"></a>

#### Demo recording

For a product tour or tutorial, mark the controls in the order you want to use them. In Orbit we marked **① Click Knot → ② Slowly drag Twist to 75% → ③ Click Sunset** and asked for a two-second hold at the end.

![Demo recording](docs/assets/cases/demo/preview.gif)

[Full video](docs/assets/cases/demo/workflow.mp4) · [Result](docs/assets/cases/demo/result.mp4) · [Prompt](docs/assets/cases/demo/prompt.txt) · [Annotation](docs/assets/cases/demo/annotated.png)

We ran the script the agent wrote and recorded the actual clicks and drag. The nine-second clip includes the final two-second hold.

<a name="example-en-photo"></a>

#### Photo editing

To change the composition while keeping the pose, mark which part of the subject should reach the arrow tip. We circled the fox and drew **from its center to the new center**. We asked to keep its size and pose and fill the old spot with snow.

![Photo editing](docs/assets/cases/photo/preview.gif)

[Full video](docs/assets/cases/photo/workflow.mp4) · [Result](docs/assets/cases/photo/result.mp4) · [Prompt](docs/assets/cases/photo/prompt.txt) · [Annotation](docs/assets/cases/photo/annotated.png) · [Photo](docs/assets/cases/photo/result.png) · [Image tool request](docs/assets/cases/photo/editor-request.txt)

The agent interpreted the arrow and sent a request to the image editor. The fox moved right, but its center landed about 65% across the frame. The target was 72%. Some grass changed too.

<a name="example-en-bug"></a>

#### Bug fix

If you know where a bug appears but not which code handles it, circle the affected control. We marked the **global note** field in `draw2prompt` and explained that typing `Move fox right` produced `Movefoxright`.

![Bug fix](docs/assets/cases/bug/preview.gif)

[Full video](docs/assets/cases/bug/workflow.mp4) · [Result](docs/assets/cases/bug/result.mp4) · [Prompt](docs/assets/cases/bug/prompt.txt) · [Annotation](docs/assets/cases/bug/annotated.png)

The agent preserved spaces while typing and trimmed only the ends on export. The video compares identical keystrokes in the original and a patched test copy. The same fix is now in the app’s source.

Photo and bug examples · [NPS / Neal Herbert](NOTICE)

<details>
<summary>How we tested the five examples</summary>

All five videos pair a recording of automated actions in the Windows app with the first result from a fresh Codex session. Each session received the original file or code, the Mode 0 prompt and its annotated PNG. We supplied no earlier conversation, example result or separate geometry JSON.

The UI example used the text in the app preview. The other four used **Primary Copy**. In the published prompts, only the PNG paths have been changed to relative paths.

</details>

### Supported Environment

- **Primary Target Platforms**: Windows + macOS (Tauri v2 · React/TypeScript · Rust)
- **Languages (UI & Output)**: **English (default)**, **中文 (`zh`)**, **日本語 (`ja`)**, **한국어 (`ko`)** — instant switching in both the desktop app and browser harness
- **Primary 5 Coding Agents (Mode 0)**: Codex, Claude Code, Antigravity, OpenCode, Kiro
- **Privacy Defaults**: Offline **Mode 0** by default (external transfer OFF), manual opaque rectangle redaction (`redact`), BYOK API keys stored in the OS keychain, 4 subscription CLIs opt-in in Mode 2 (selectable as default `Enter` backend only after free diagnosis and consent; Mode 1 also requires approved live doctor)
- **License**: **Apache-2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE) · https://github.com/bunnyloop7) · Third-party notices: [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)

### Key Features

- **Multilingual UI & Prompt Output (`en` default · `zh` · `ja` · `ko`)**: Switch the entire editor UI, Mode 0 structured prompt output (`drawprompt-format: 1`), and error catalog between English (default), Chinese, Japanese, and Korean.
- **3 Capture Modes + Remembers Last Choice**: Rectangular region drag (initial default) · Window hover crop · Fullscreen instant switch.
- **Auto Shape Detection + Instant Switching**: Open strokes auto-become arrows; closed strokes auto-classify into rectangle, ellipse, or lasso (`Tab` cycles losslessly; exact angle, 8-way direction, and length ratio computed in physical pixels).
- **Immutable Number Badges & Explicit Target Linking**: Deleting shapes never renumbers remaining items, protecting memo cross-references; arrow start/end targets (`from_ids`/`to_ids`) auto-link and can be manually overridden.
- **Manual Sensitive Area Redaction (`R`)**: Bake opaque redaction boxes directly into the image pixels to hide chat windows or API keys that cropping cannot exclude.
- **CJK / IME-Safe UX**: Physical `event.code` shortcuts and `isComposing || keyCode === 229` guards prevent accidental `Enter` submission during CJK IME composition.
- **3-Tier Backend Architecture**:
  - **Mode 0 (Default)**: Free, offline instant conversion (`drawprompt-format: 1`, `en`/`zh`/`ja`/`ko`, self-contained text by default even without installed skills).
  - **Mode 1 (BYOK API / Ollama)**: OpenAI-compatible (including Ollama), Gemini, Anthropic, OpenCode Zen, and OpenCode Go adapters with OS keychain credential isolation.
  - **Mode 2 (4 Subscription CLIs Opt-in)**: Codex, Claude Code, Antigravity, OpenCode (Kiro is supported in Mode 0) — no OAuth/auth extraction, `.cmd`/`.ps1` shims blocked, enabled as default `Enter` only after free diagnosis and consent.

### In Development: v1.2 (unreleased)

> These features exist only in the source of the `work/1.2.0` branch. Published installers (v1.0.2 and earlier) do not include them. Build from source to try them. With the default settings the copied text stays the same as before.

- **Vision-budget export sizes**: **Vision standard** (long edge 1568 px, 1568 image tokens) and **Vision high-res** (2576 px, 4784 tokens) keep both limits, so models with those limits need not shrink the image again. The menu shows the real output size. The default stays **Original (1:1)**.
- **Pre-copy checks**: six geometry-only rules, such as an arrow with no role or note or a `keep_fixed` target being moved, show a count next to the copy button. Each click selects the next flagged shape. The same notes go into `[Needs Confirmation]`. Copying is never blocked.
- **Pixel coordinates (experimental, off by default)**: **Percent + pixels** adds positions in pixels of the exported image after each percentage and marks the text `drawprompt-format: 3`. Our measurement showed no accuracy gain, so percentages stay the default.
- **Agent access via a local MCP server (off by default)**: after you read the notice in Settings and turn it on, each copied Mode 0 result is also stored as a redacted PNG with a masked record. Register the same app executable with `--mcp-stdio` in your agent to give it two read-only tools, `list_annotations` and `get_annotation`. draw2prompt only copies the registration command and never edits other programs' settings. On macOS, Codex, Claude Code, OpenCode and Kiro were confirmed to pass the image on to their model; Antigravity saved it as a file without showing it to the model. Large images are attached as a smaller copy, together with the path of the original PNG. Turning it off deletes the stored records.
- **Bundles of several captures (`B`)**: with the Local Coding Agent profile and Mode 0, keep up to 8 edited images in memory (64 MiB in total, 30 minutes after the last addition) and copy them as one instruction (`drawprompt-bundle: 1`) with a file path for each image. `Enter` still copies only the current image.
- **Edit again and last area**: for 5 minutes after copying, **Edit again** on the start screen (or **Reopen Last Session** in the tray) reopens the same shapes and memos; the new copy gets its own file and leaves the earlier one unchanged. While selecting a region, `Shift+Enter` picks the same area as last time on a screen of the same size.

Design and release checklist: [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) · [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md)

### Quick Start (Install / Development)

Download the prebuilt installer from the [Download](#download) section above or [GitHub Releases](https://github.com/bunnyloop7/draw2prompt/releases). To run from source:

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
8. [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) — v1.2 improvement design (unreleased): decisions, contracts to change, and the user's release criteria
9. [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md) — v1.2 release checklist: real-device checks, agent image receipt, measurements, merge and release approval

---

## 中文

> 本项目灵感来源于 xQc 的翻滚动作提示词。

“把狐狸往右移一点。”一点是多远？**圈出狐狸，画一支箭头指向你想放置它的位置。** `draw2prompt` 会把这些标记和备注整理成结构化提示词和标注 PNG，供编程智能体使用。

1. 将视频暂停在想修改的时刻，截取这一帧。也可以截取应用窗口或直接打开照片。
2. 圈出目标，用箭头指明方向或终点。时间和限制条件可以简短地写在备注里，比如“从第 1 秒开始，保持镜头固定”。
3. 在默认设置（Mode 0，本地编程智能体）下点击**默认复制**，将提示词粘贴给智能体。如果智能体无法打开提示词中的本地路径，请一并附上标注 PNG。还要让它能访问待修改的原始文件或代码。

提示词记录每支箭头关联的目标、方向、长度和备注。标注 PNG 让智能体看到箭头具体从哪里出发、指向哪里。

[动画制作](#example-zh-animation) · [界面开发](#example-zh-ui) · [录制演示](#example-zh-demo) · [照片编辑](#example-zh-photo) · [修复错误](#example-zh-bug)

<a name="example-zh-animation"></a>

### 用两支箭头标出红狐的动作和落点

当角色既有**局部动作**，又要**整体移动**时，可以分别用两支箭头表示。这里要让红狐先抬起尾巴，再扑向雪地。

将[原视频](docs/assets/fox-original.mp4)暂停在 **1.00 秒**，截取画面，用套索圈住红狐。从尾巴向左上方画箭头，注明 `Lift tail`（抬起尾巴）。再从鼻尖向落点画箭头，注明 `Pounce — nose here`（扑过去，让鼻尖落在这里）。我们在全局备注中注明“第 1 秒抬尾，然后扑下，扬起雪粉，镜头固定”，并提供原始 Blender 场景。

![在暂停画面上画两支箭头，复制指令并查看 Blender 首次渲染的结果](docs/assets/fox-workflow.gif)

[操作录像与前后对比](docs/assets/fox-workflow.mp4) · [首次渲染](docs/assets/fox-result.mp4) · [标注画面](docs/assets/fox-frame.png) · [复制的指令](docs/assets/fox-prompt.txt) · [几何数据](docs/assets/fox-geometry.json)

提示词把两支箭头都关联到 1 号目标红狐。智能体从标注 PNG 中看到不同的起点，结合备注，在 Blender 中先调整尾部关节，再移动整只红狐。落地时（2.33 秒），鼻子中心在 960×540 画面上的投影与箭头尖端相距 **1.7 像素**。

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

这段短片演示如何在静态照片上标出同样的动作，生成供图片或视频工具使用的指令。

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

### 另外四种用法

<a name="example-zh-ui"></a>

#### 界面开发

只说“把按钮移到下方”，智能体很难判断是哪个区域的下方。在为演示编写的曲线编辑器 Orbit 中，我们圈出 **Export PNG**，将箭头指向调色板下方的空位。备注要求按钮改成珊瑚色、占满面板宽度，并保留下载功能。

![界面开发](docs/assets/cases/ui/preview.gif)

[完整录像](docs/assets/cases/ui/workflow.mp4) · [结果视频](docs/assets/cases/ui/result.mp4) · [指令](docs/assets/cases/ui/prompt.txt) · [标注图](docs/assets/cases/ui/annotated.png)

智能体修改了 HTML 和 CSS。点击移动后的按钮，下载的 PNG 与画布导出的数据逐字节一致。

<a name="example-zh-demo"></a>

#### 录制演示

制作产品介绍或教程时，可以按操作顺序标记控件。我们在 Orbit 中标出 **① 点击 Knot → ② 将 Twist 缓慢拖到 75% → ③ 点击 Sunset**，并要求最后停留 2 秒。

![自动录制演示](docs/assets/cases/demo/preview.gif)

[完整录像](docs/assets/cases/demo/workflow.mp4) · [结果视频](docs/assets/cases/demo/result.mp4) · [指令](docs/assets/cases/demo/prompt.txt) · [标注图](docs/assets/cases/demo/annotated.png)

我们运行了智能体编写的脚本，录下实际的点击和拖动过程。视频共 9 秒，含末尾停留的 2 秒。

<a name="example-zh-photo"></a>

#### 照片编辑

如果只想调整构图，可以标明主体的哪个部位要移到箭头尖端。我们圈出红狐，**从身体中心画到新的中心位置**，并要求保留姿势和大小，用雪填补原来的位置。

![照片编辑](docs/assets/cases/photo/preview.gif)

[完整录像](docs/assets/cases/photo/workflow.mp4) · [结果视频](docs/assets/cases/photo/result.mp4) · [指令](docs/assets/cases/photo/prompt.txt) · [标注图](docs/assets/cases/photo/annotated.png) · [结果照片](docs/assets/cases/photo/result.png) · [图片编辑请求](docs/assets/cases/photo/editor-request.txt)

智能体根据箭头向图片编辑工具发出请求。红狐向右移动了，但中心约在从左往右 65% 处，目标是 72% 处。部分草丛也发生了变化。

<a name="example-zh-bug"></a>

#### 修复错误

知道哪里出错但不清楚对应的代码时，可以直接圈出出问题的控件。我们标出 `draw2prompt` 的**全局备注**输入框，说明输入 `Move fox right` 后会变成 `Movefoxright`。

![修复输入错误](docs/assets/cases/bug/preview.gif)

[完整录像](docs/assets/cases/bug/workflow.mp4) · [结果视频](docs/assets/cases/bug/result.mp4) · [指令](docs/assets/cases/bug/prompt.txt) · [标注图](docs/assets/cases/bug/annotated.png)

智能体修改了代码，输入时保留空格，导出时才去掉首尾空格。视频对比了原版与测试副本在相同按键下的表现。同一修复已应用到应用源码中。

照片编辑与错误修复示例 · [NPS / Neal Herbert](NOTICE)

<details>
<summary>五个示例的测试方法</summary>

这五段视频都将 Windows 应用的自动化操作录像与首次结果剪辑在一起。每个任务都使用新的 Codex 会话，只提供原始文件或代码、Mode 0 提示词和标注 PNG。没有提供之前的对话、成品示例或额外的坐标 JSON。

界面开发示例采用应用预览中的原文，其余四个示例采用**默认复制**的输出。公开的提示词只将 PNG 路径改成了相对路径。

</details>

### 支持环境

- **主要目标平台**：Windows + macOS 双平台支持（Tauri v2 · React/TypeScript · Rust）
- **支持语言（界面与输出）**：**English（默认）**、**中文 (`zh`)**、**日本語 (`ja`)**、**한국어 (`ko`)** — 桌面端与浏览器原型均支持即时切换
- **主力 5 款编程代理（Mode 0）**：Codex、Claude Code、Antigravity、OpenCode、Kiro
- **默认隐私策略**：默认离线 **Mode 0**（关闭外部传输）、手动不透明矩形遮挡（`redact`）、BYOK API 密钥保存在系统钥匙串、Mode 2 可选启用 4 款订阅 CLI（需通过免费诊断并同意后才可设为默认 `Enter` 后端；Mode 1 另需通过批准的实时诊断）
- **开源协议**：**Apache-2.0**（[LICENSE](LICENSE)、[NOTICE](NOTICE) · https://github.com/bunnyloop7）· 第三方声明：[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)

### 核心功能

- **4 语言界面与提示词输出（默认 `en` · `zh` · `ja` · `ko`）**：编辑器界面、Mode 0 结构化提示词（`drawprompt-format: 1`）与错误提示目录均完整支持英文（默认）、中文、日文、韩文。
- **3 种截图模式 + 记住上次选择**：矩形区域拖动（初始默认）· 窗口悬停裁剪 · 全屏即时切换。
- **图形自动识别 + 无损切换**：开放路径自动识别为箭头，闭合路径自动区分矩形、椭圆与套索（按 `Tab` 无损循环切换，基于物理像素精确计算角度、8 方向与长度比例）。
- **不可变编号徽章与显式目标关联**：删除图形时不重排剩余编号以保护备注引用；箭头起点/终点（`from_ids`/`to_ids`）支持自动关联与手动修正。
- **手动敏感区域遮挡（`R`）**：将不透明遮挡框直接烘焙进图像像素，隐藏无法通过裁剪去除的聊天窗口或 API 密钥。
- **CJK 输入法安全交互**：基于物理键位 `event.code` 的快捷键与 `isComposing || keyCode === 229` 保护机制，防止中文/日文/韩文组字期间按 `Enter` 误触发复制。
- **三层后端架构**：
  - **Mode 0（默认）**：免费离线即时转换（`drawprompt-format: 1`，支持 `en`/`zh`/`ja`/`ko`，未安装技能时默认输出自包含文本）。
  - **Mode 1（BYOK API / Ollama）**：支持 OpenAI 兼容接口（含 Ollama）、Gemini、Anthropic、OpenCode Zen 与 OpenCode Go，并通过系统钥匙串隔离凭据。
  - **Mode 2（4 款订阅 CLI 可选）**：Codex、Claude Code、Antigravity、OpenCode（Kiro 支持 Mode 0） — 禁止提取 OAuth/auth 令牌，拦截 `.cmd`/`.ps1` shim，通过免费诊断与同意后才可设为默认 `Enter` 后端。

### 开发中：v1.2（尚未发布）

> 以下功能目前只存在于 `work/1.2.0` 分支的源码中，已发布的安装包（v1.0.2 及更早版本）不包含这些功能。如需试用，请从源码构建。保持默认设置时，复制的文本与之前相同。

- **按视觉模型预算导出**：**视觉标准**（长边 1568 px、1568 个图像令牌）与**视觉高分辨率**（2576 px、4784 个令牌）同时满足两项上限，采用这些上限的模型无需再次缩小图像。菜单会显示实际输出尺寸。默认仍为**原始尺寸 (1:1)**。
- **复制前检查**：6 条只依据几何与角色判断的规则（例如没有角色和备注的箭头、要移动的目标被标为 `keep_fixed`）会在复制按钮旁显示数量。每次点击依次选中对应图形。同样的说明会写入 `[需要确认]`。不会阻止复制。
- **像素坐标（实验性，默认关闭）**：选择**百分比 + 像素**后，会在每个百分比后附上导出图像中的像素位置，并将文本标记为 `drawprompt-format: 3`。实测未发现准确度提升，因此默认仍为百分比。
- **通过本地 MCP 服务器让代理读取（默认关闭）**：在设置中阅读说明并开启后，每次复制的 Mode 0 结果还会另存为已遮挡的 PNG 和已脱敏的记录。在代理中用 `--mcp-stdio` 注册同一个应用程序，代理即可使用 `list_annotations` 和 `get_annotation` 两个只读工具。draw2prompt 只复制注册命令，不修改其他程序的设置。在 macOS 上已确认 Codex、Claude Code、OpenCode 和 Kiro 会把图像交给模型；Antigravity 只把图像存为文件，没有交给模型。较大的图像会以缩小的副本附上，并同时给出原始 PNG 的路径。关闭后会删除已保存的记录。
- **多张截图组成图像组（`B`）**：在“本地编程代理”配置和 Mode 0 下，最多可在内存中保留 8 张编辑后的图像（合计 64 MiB，最后一次添加后保留 30 分钟），并复制为附有每张图像文件路径的一条指令（`drawprompt-bundle: 1`）。`Enter` 仍只复制当前图像。
- **再次编辑与上次区域**：复制后 5 分钟内，可用开始画面的**再次编辑**（或托盘的 **Reopen Last Session**）重新打开相同的图形和备注；新的复制会生成单独的文件，之前的结果保持不变。选择区域时按 `Shift+Enter`，可在相同尺寸的屏幕上选择与上次相同的区域。

设计与发布检查表：[docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) · [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md)

### 快速开始（安装 / 开发）

请从顶部的 [Download](#download) 区域或 [GitHub Releases](https://github.com/bunnyloop7/draw2prompt/releases) 下载 Windows / macOS 安装包。如需从源码运行：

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
8. [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) — v1.2 改进设计（尚未发布）：已定决策、需修改的契约与发布判断标准
9. [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md) — v1.2 发布检查表：实机确认、代理图像接收、效果测量、合并与发布批准

---

## 日本語

> xQc の転がるモーションプロンプトに着想を得て制作されました。

「キツネを少し右に移動して」と頼むとき、どこまでが「少し」でしょうか。**キツネを囲み、移動先まで矢印を引いてみてください。** `draw2prompt` が図形とメモから、コーディングエージェントに渡せる構造化プロンプトと注釈付き PNG を作ります。

1. 動画を編集したい瞬間で止め、そのフレームをキャプチャします。アプリの画面をキャプチャしたり、写真を開いたりすることもできます。
2. 対象を囲み、矢印で方向や到達点を示します。タイミングや条件は「1 秒後に開始。カメラは固定」のように短く書き添えます。
3. 初期設定（Mode 0、ローカルのコーディングエージェント）で**標準コピー**を押し、プロンプトをエージェントに貼り付けます。エージェントが文中のパスを開けない場合は注釈付き PNG も添付します。編集対象の元ファイルやコードにもアクセスできるようにしてください。

プロンプトには、矢印がどの対象に結び付くか、向き、長さ、メモが記録されます。PNG を見ると、矢印の始点と終点が画面のどこにあるか分かります。

[アニメーション](#example-ja-animation) · [UI 開発](#example-ja-ui) · [デモ録画](#example-ja-demo) · [写真編集](#example-ja-photo) · [不具合修正](#example-ja-bug)

<a name="example-ja-animation"></a>

### 2 本の矢印でしっぽの動きと着地点を伝える

**体の一部の動きと全身の移動**を別々に指定したいときは、矢印を 2 本使います。ここでは、キツネがしっぽを上げてから雪に飛び込みます。

[元の動画](docs/assets/fox-original.mp4)を **1.00 秒**で止めて画面をキャプチャし、投げ縄でキツネを囲みます。しっぽから左上に矢印を引いて `Lift tail`（しっぽを上げる）、鼻先から着地点まで引いて `Pounce — nose here`（ここに鼻先が着くように飛び込む）と書きます。全体メモには「1 秒後にしっぽを上げてから飛び込む。雪しぶきあり。カメラは固定」と書き、元の Blender シーンも渡しました。

![静止画に矢印を描き、指示をコピーして Blender の初回レンダリングを見る](docs/assets/fox-workflow.gif)

[操作録画と前後の比較](docs/assets/fox-workflow.mp4) · [初回レンダリング](docs/assets/fox-result.mp4) · [注釈付き画像](docs/assets/fox-frame.png) · [コピーした指示](docs/assets/fox-prompt.txt) · [座標データ](docs/assets/fox-geometry.json)

プロンプトでは両方の矢印が 1 番のキツネに結び付きます。エージェントは PNG でそれぞれの始点を確認し、メモに従って Blender でしっぽの関節を動かしてから全身を移動させました。着地時（2.33 秒）、960×540 の画面に投影した鼻の中心と矢印の先端との距離は **1.7 ピクセル**でした。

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

この短い動画では、写真に同じ動きを描き込み、画像・動画ツール向けの指示を作る手順を紹介します。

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

### そのほかの 4 つの活用例

<a name="example-ja-ui"></a>

#### UI 開発

「ボタンを下に移動して」だけでは、どの領域の下かが曖昧です。作例用の曲線エディター Orbit で **Export PNG** を囲み、パレット下の空きスペースまで矢印を引きました。色はコーラル、幅はパネルいっぱいにし、ダウンロード機能を維持するよう書き添えました。

![UI 開発](docs/assets/cases/ui/preview.gif)

[全編](docs/assets/cases/ui/workflow.mp4) · [結果の動画](docs/assets/cases/ui/result.mp4) · [指示文](docs/assets/cases/ui/prompt.txt) · [注釈画像](docs/assets/cases/ui/annotated.png)

エージェントが HTML と CSS を変更しました。移動後のボタンからダウンロードした PNG は、キャンバスの出力とバイト単位で一致しました。

<a name="example-ja-demo"></a>

#### デモ録画

製品紹介やチュートリアルを作るときは、操作する順に画面に印を付けます。Orbit で **① Knot をクリック → ② Twist を 75% までゆっくりドラッグ → ③ Sunset をクリック** と指定し、最後に結果を 2 秒間見せるように頼みました。

![デモの自動録画](docs/assets/cases/demo/preview.gif)

[全編](docs/assets/cases/demo/workflow.mp4) · [結果の動画](docs/assets/cases/demo/result.mp4) · [指示文](docs/assets/cases/demo/prompt.txt) · [注釈画像](docs/assets/cases/demo/annotated.png)

エージェントが書いたスクリプトを実行し、実際のクリックとドラッグを録画しました。最後の 2 秒間を含めて 9 秒の動画です。

<a name="example-ja-photo"></a>

#### 写真編集

ポーズを保ったまま構図を変えるときは、被写体のどの部分を矢印の先に合わせるか示します。キツネを囲み、**体の中心から移動後の中心まで**矢印を引きました。姿勢と大きさを保ち、元の位置は雪で埋めるように指定しました。

![写真編集](docs/assets/cases/photo/preview.gif)

[全編](docs/assets/cases/photo/workflow.mp4) · [結果の動画](docs/assets/cases/photo/result.mp4) · [指示文](docs/assets/cases/photo/prompt.txt) · [注釈画像](docs/assets/cases/photo/annotated.png) · [編集後の写真](docs/assets/cases/photo/result.png) · [画像編集ツールへの指示](docs/assets/cases/photo/editor-request.txt)

エージェントが矢印を読み取り、画像編集ツールに指示を送りました。キツネは右に移動しましたが、中心は左端から画面幅の約 65% の位置でした。目標は 72% で、草の形も一部変わりました。

<a name="example-ja-bug"></a>

#### 不具合修正

不具合が起きる場所は分かっても、どのコードが関係するか分からないときは、該当する入力欄を囲みます。`draw2prompt` の**全体メモ**欄を示し、`Move fox right` と入力すると `Movefoxright` になると書きました。

![入力不具合の修正](docs/assets/cases/bug/preview.gif)

[全編](docs/assets/cases/bug/workflow.mp4) · [結果の動画](docs/assets/cases/bug/result.mp4) · [指示文](docs/assets/cases/bug/prompt.txt) · [注釈画像](docs/assets/cases/bug/annotated.png)

エージェントは入力中の空白を保ち、出力時にだけ前後の空白を取り除くように修正しました。動画では同じキー操作で修正前とテスト用コピーを比較しています。同じ修正をアプリのソースコードにも適用しました。

写真編集と不具合修正の例 · [NPS / Neal Herbert](NOTICE)

<details>
<summary>5 つの作例の検証方法</summary>

5 本の動画は、Windows 版を自動操作した録画と各作業の最初の結果をつないだものです。作業ごとに新しい Codex セッションを開き、元のファイルまたはコード、Mode 0 のプロンプト、注釈付き PNG を渡しました。以前の会話、完成例、別の座標 JSON は渡していません。

UI 開発の例ではアプリのプレビューに表示された原文を、ほかの 4 例では**標準コピー**の出力を使いました。公開したプロンプトは PNG のパスだけを相対パスに変更しています。

</details>

### 対応環境

- **主要ターゲットプラットフォーム**：Windows + macOS 同時対応（Tauri v2 · React/TypeScript · Rust）
- **対応言語（UI・出力）**：**English（既定）**、**中文 (`zh`)**、**日本語 (`ja`)**、**한국어 (`ko`)** — デスクトップ版・ブラウザ版の両方で即時切替可能
- **主要コーディングエージェント 5種（Mode 0）**：Codex、Claude Code、Antigravity、OpenCode、Kiro
- **プライバシー既定値**：オフライン **Mode 0** が既定（外部送信 OFF）、手動不透明マスク（`redact`）、BYOK API キーの OS キーチェーン保存、Mode 2 サブスクリプション CLI 4種 Opt-in（無料診断と同意後に標準 `Enter` として選択可能、Mode 1 は承認済みの実診断も必要）
- **ライセンス**：**Apache-2.0**（[LICENSE](LICENSE)、[NOTICE](NOTICE) · https://github.com/bunnyloop7）· サードパーティ通知：[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)

### 主な機能

- **4言語 UI・プロンプト出力（既定 `en` · `zh` · `ja` · `ko`）**：エディター UI、Mode 0 構造化テキスト（`drawprompt-format: 1`）、エラーカタログを英語（既定）・中国語・日本語・韓国語で切り替え可能。
- **3つのキャプチャモード＋前回選択の記憶**：矩形ドラッグ（初期既定）· ウィンドウホバー切り抜き · 全画面をワンクリック切替。
- **図形自動判別＋即時切替**：開いた線は自動で矢印、閉じた線は矩形・楕円・投げ縄を自動判別（`Tab` で劣化なく切替、物理 px 基準で正確な角度・8方位・長さ比率を算出）。
- **不変番号バッジ＆明示的な対象リンク**：図形を削除しても番号を振り直さずメモの相互参照を保護し、矢印の始点/終点（`from_ids`/`to_ids`）を自動接続および手動補正できます。
- **手動機密領域マスク（`R`）**：トリミングだけでは隠せないチャットや API キー領域を不透明ボックスとして画像ピクセルに直接焼き込みます。
- **CJK / IME 安全 UX**：物理キー `event.code` ベースのショートカットと `isComposing || keyCode === 229` ガードにより、日本語・中国語・韓国語 IME 変換中の `Enter` 誤確定を防ぎます。
- **3層バックエンド構成**：
  - **Mode 0（既定）**：無料・オフライン即時変換（`drawprompt-format: 1`、`en`/`zh`/`ja`/`ko` 対応、スキル未導入環境でも自己完結テキストを出力）。
  - **Mode 1（BYOK API / Ollama）**：OpenAI 互換（Ollama 含む）・Gemini・Anthropic・OpenCode Zen・OpenCode Go アダプター＋OS キーチェーン隔離。
  - **Mode 2（サブスクリプション CLI 4種 Opt-in）**：Codex、Claude Code、Antigravity、OpenCode（Kiro は Mode 0 対応） — OAuth/auth 抽出禁止、`.cmd`/`.ps1` shim 遮断、無料診断と同意通過後にのみ標準 `Enter` として有効化可能。

### 開発中：v1.2（未リリース）

> 以下の機能は `work/1.2.0` ブランチのソースにのみあります。公開済みのインストーラー（v1.0.2 以前）には含まれません。試すにはソースからビルドしてください。初期設定のままなら、コピーされるテキストは従来と同じです。

- **ビジョンモデルの上限に合わせた出力サイズ**：**ビジョン標準**（長辺 1568 px、画像トークン 1568）と**ビジョン高解像度**（2576 px、4784 トークン）は両方の上限に収まるため、同じ上限のモデルで再縮小されません。メニューに実際の出力サイズを表示します。既定は**原寸 (1:1)** のままです。
- **コピー前の確認**：図形と役割だけで判定する 6 つのルール（役割もメモもない矢印、`keep_fixed` の対象を動かす指定など）に当てはまる数をコピーボタンの横に表示します。押すたびに該当する図形を順に選択します。同じ内容を `[要確認]` にも書きます。コピーは妨げません。
- **ピクセル座標（試験運用、既定はオフ）**：**パーセント + ピクセル**を選ぶと、各パーセントの後に出力画像のピクセル位置を付け、テキストを `drawprompt-format: 3` にします。測定では精度の向上が見られなかったため、既定はパーセントのままです。
- **ローカル MCP サーバーによるエージェント連携（既定はオフ）**：設定で説明を読んでオンにすると、コピーした Mode 0 の結果を塗りつぶし済み PNG とマスク済みの記録としても保存します。同じアプリの実行ファイルを `--mcp-stdio` 付きでエージェントに登録すると、読み取り専用ツール `list_annotations` と `get_annotation` を使えます。draw2prompt は登録コマンドをコピーするだけで、他のプログラムの設定は変更しません。macOS では Codex・Claude Code・OpenCode・Kiro が画像をモデルに渡すことを確認しました。Antigravity は画像をファイルに保存するだけで、モデルには渡しませんでした。大きな画像は縮小したコピーを添付し、元の PNG のパスも伝えます。オフにすると保存した記録を削除します。
- **複数キャプチャのまとめ（`B`）**：「ローカルコーディングエージェント」プロファイルと Mode 0 で、編集した画像を最大 8 枚（合計 64 MiB、最後の追加から 30 分、メモリのみ）まとめ、画像ごとのファイルパス付きの 1 つの指示（`drawprompt-bundle: 1`）としてコピーします。`Enter` は従来どおり現在の画像だけをコピーします。
- **もう一度編集と前回の範囲**：コピー後 5 分間は、開始画面の**もう一度編集**（またはトレイの **Reopen Last Session**）で同じ図形とメモを開き直せます。新しくコピーした結果は別ファイルになり、前の結果は変わりません。範囲選択中に `Shift+Enter` を押すと、同じ大きさの画面で前回と同じ範囲を選びます。

設計とリリース前チェック表：[docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) · [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md)

### クイックスタート（インストール / 開発）

上部の [Download](#download) または [GitHub Releases](https://github.com/bunnyloop7/draw2prompt/releases) から Windows / macOS インストーラーをダウンロードできます。ソースから起動する場合：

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
8. [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) — v1.2 改善設計（未リリース）：確定した決定、変更する契約、リリース判断基準
9. [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md) — v1.2 リリース前チェック表：実機確認、エージェントの画像受信、効果測定、マージとリリースの承認

---

## 한국어

> xQc의 구르기 모션 프롬프트에 영감을 받아 제작되었습니다.

“여우를 오른쪽으로 조금 옮겨 주세요.” ‘조금’이 정확히 어디까지일까요? **여우를 감싸고 원하는 위치까지 화살표를 그리세요.** `draw2prompt`가 그림과 메모를 바탕으로 코딩 에이전트에 전달할 프롬프트와 주석 PNG를 만듭니다.

1. 영상을 원하는 순간에 멈추고 그 화면을 캡처하세요. 앱 화면을 캡처하거나 사진 파일을 열어도 됩니다.
2. 바꿀 대상을 동그라미로 표시하고 방향이나 도착점을 화살표로 그리세요. 시점이나 유지할 조건은 “1초 뒤 시작, 카메라 고정”처럼 짧게 적으세요.
3. 기본 설정(Mode 0, 로컬 코딩 에이전트)에서 **기본 복사**를 누르고 프롬프트를 에이전트의 대화창에 붙여넣으세요. 에이전트가 프롬프트에 적힌 경로를 열 수 없으면 주석 PNG도 첨부하세요. 실제로 수정할 원본 파일이나 코드도 열 수 있어야 합니다.

프롬프트에는 각 화살표가 연결된 대상과 방향, 길이, 메모가 담깁니다. 주석 PNG를 보면 화살표가 화면의 어느 지점에서 시작해 어디서 끝나는지 알 수 있습니다.

[애니메이션](#example-ko-animation) · [UI 개발](#example-ko-ui) · [시연 녹화](#example-ko-demo) · [사진 편집](#example-ko-photo) · [버그 수정](#example-ko-bug)

<a name="example-ko-animation"></a>

### 화살표 두 개로 꼬리 동작과 착지점 지정하기

애니메이션에서 **꼬리만 움직이는 동작과 여우 전체가 뛰어드는 경로**를 따로 지시하고 싶을 때 쓰는 방법입니다.

[원본 영상](docs/assets/fox-original.mp4)을 **1.00초**에서 멈춰 화면을 캡처합니다. 라쏘로 여우를 한 번 감쌉니다. 꼬리에서 왼쪽 위로 화살표를 그려 `Lift tail`이라고 적고, 코끝에서 착지점까지 두 번째 화살표를 그려 `Pounce — nose here`라고 적습니다. 전체 메모에 “1초에 꼬리를 들고 나서 뛰어들게 해 주세요. 착지할 때 눈가루가 튀고 카메라는 고정되도록 해 주세요”라고 적고 원본 Blender 장면도 전달했습니다.

![정지 화면에 두 화살표를 그리고 지시문을 복사한 뒤 Blender 첫 렌더 결과를 보는 과정](docs/assets/fox-workflow.gif)

[실제 조작 영상과 전후 비교](docs/assets/fox-workflow.mp4) · [첫 결과 영상](docs/assets/fox-result.mp4) · [주석 이미지](docs/assets/fox-frame.png) · [복사한 지시문](docs/assets/fox-prompt.txt) · [좌표 데이터](docs/assets/fox-geometry.json)

프롬프트에서 두 화살표는 모두 여우(`#1`)에 연결됩니다. 에이전트는 PNG에서 각각의 시작점을 보고, 메모에 따라 Blender에서 꼬리 관절을 먼저 움직인 뒤 몸 전체를 이동시켰습니다. 착지 시점(2.33초)에 960×540 화면에 투영한 코 중심과 화살표 끝의 거리는 **1.7px**이었습니다.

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

이 짧은 영상은 사진 한 장에 같은 동작을 표시해 이미지·영상 도구에 쓸 지시문을 만드는 과정을 보여줍니다.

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

### 다른 네 가지 활용 사례

<a name="example-ko-ui"></a>

#### UI 개발

“버튼을 아래로 옮겨 주세요”라고 하면 어느 영역의 아래인지 모호합니다. 예제용 곡선 편집기 Orbit에서 **Export PNG** 버튼을 감싸고 팔레트 아래의 빈자리까지 화살표를 그렸습니다. 메모에는 “산호색, 패널 너비에 맞춤, 다운로드 기능 유지”라고 적었습니다.

![UI 개발](docs/assets/cases/ui/preview.gif)

[전체 영상](docs/assets/cases/ui/workflow.mp4) · [결과 영상](docs/assets/cases/ui/result.mp4) · [지시문](docs/assets/cases/ui/prompt.txt) · [주석 PNG](docs/assets/cases/ui/annotated.png)

에이전트가 HTML과 CSS를 수정했습니다. 옮긴 버튼을 눌러 내려받은 PNG는 캔버스 출력과 바이트 단위로 일치했습니다.

<a name="example-ko-demo"></a>

#### 시연 녹화

제품 소개나 사용법 영상을 만들 때는 조작할 순서대로 화면에 표시하세요. Orbit에서 **① Knot 클릭 → ② Twist를 75%까지 천천히 드래그 → ③ Sunset 클릭**을 지정하고 마지막 화면을 2초간 보여 달라고 적었습니다.

![시연 자동 녹화](docs/assets/cases/demo/preview.gif)

[전체 영상](docs/assets/cases/demo/workflow.mp4) · [결과 영상](docs/assets/cases/demo/result.mp4) · [지시문](docs/assets/cases/demo/prompt.txt) · [주석 PNG](docs/assets/cases/demo/annotated.png)

에이전트가 작성한 스크립트를 실행해 실제 클릭과 드래그를 녹화했습니다. 결과 영상은 마지막 2초를 포함해 9초입니다.

<a name="example-ko-photo"></a>

#### 사진 편집

사진의 구도만 바꾸고 싶다면 피사체의 어느 부분을 기준으로 옮길지 표시하세요. 여우를 감싸고 **몸 중심에서 새 중심 위치까지** 화살표를 그린 뒤, 자세와 크기를 유지하고 빈자리는 눈으로 채워 달라고 적었습니다.

![사진 편집](docs/assets/cases/photo/preview.gif)

[전체 영상](docs/assets/cases/photo/workflow.mp4) · [결과 영상](docs/assets/cases/photo/result.mp4) · [지시문](docs/assets/cases/photo/prompt.txt) · [주석 PNG](docs/assets/cases/photo/annotated.png) · [편집 사진](docs/assets/cases/photo/result.png) · [이미지 도구에 보낸 요청](docs/assets/cases/photo/editor-request.txt)

에이전트가 화살표를 해석해 이미지 편집 도구에 요청했습니다. 여우는 오른쪽으로 이동했지만 중심은 화면 왼쪽에서 약 65% 지점에 놓였습니다. 목표는 72%였고 주변 풀도 일부 달라졌습니다.

<a name="example-ko-bug"></a>

#### 버그 수정

문제가 생긴 입력칸을 코드에서 찾기 어려울 때는 화면에서 바로 짚으세요. `draw2prompt`의 **전체 메모** 칸을 감싸고 `Move fox right`를 입력하면 `Movefoxright`가 된다고 적었습니다.

![입력 버그 수정](docs/assets/cases/bug/preview.gif)

[전체 영상](docs/assets/cases/bug/workflow.mp4) · [결과 영상](docs/assets/cases/bug/result.mp4) · [지시문](docs/assets/cases/bug/prompt.txt) · [주석 PNG](docs/assets/cases/bug/annotated.png)

에이전트가 입력 중 공백을 보존하고 내보낼 때만 양끝을 정리하도록 수정했습니다. 영상에서 같은 키를 입력한 원본과 테스트 복사본을 비교할 수 있습니다. 같은 수정을 앱 소스 코드에도 적용했습니다.

사진 편집과 버그 수정 영상에 사용한 사진 · [NPS / Neal Herbert](NOTICE)

<details>
<summary>다섯 사례를 검증한 방법</summary>

다섯 영상은 Windows 앱을 자동 조작한 녹화와 작업별 첫 결과를 이어 붙였습니다. 작업마다 이전 대화가 없는 새 Codex 세션에 원본 파일이나 코드, Mode 0 프롬프트, 주석 PNG를 전달했습니다. 완성 예시와 별도 좌표 JSON은 주지 않았습니다.

UI 개발에는 앱 미리보기 원문을, 나머지 네 사례에는 **기본 복사** 출력을 썼습니다. 공개한 프롬프트에서는 주석 PNG 경로만 상대 경로로 바꿨습니다.

</details>

### 지원 환경

- **1차 타깃 플랫폼**: Windows + macOS 동시 지원 (Tauri v2 · React/TypeScript · Rust)
- **지원 언어 (UI 및 출력)**: **English (기본)**, **中文 (`zh`)**, **日本語 (`ja`)**, **한국어 (`ko`)** — 데스크톱 앱과 브라우저 하네스 모두 즉시 전환 지원
- **주력 코딩 에이전트 5종 (Mode 0)**: Codex, Claude Code, Antigravity, OpenCode, Kiro
- **프라이버시 기본값**: 오프라인 **Mode 0** 기본(외부 전송 OFF), 수동 사각형 가리기(`redact`), BYOK API 키 OS 키체인 저장, Mode 2 구독 CLI 4종 Opt-in(무료 진단·동의 후 기본 `Enter` 선택 가능, Mode 1은 승인형 실호출 진단 포함)
- **라이선스**: **Apache-2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE) · https://github.com/bunnyloop7) · 서드파티 고지: [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)

### 핵심 기능

- **4개 언어 UI & 프롬프트 출력 (`en` 기본 · `zh` · `ja` · `ko`)**: 에디터 UI, Mode 0 구조화 프롬프트(`drawprompt-format: 1`), 오류 카탈로그를 영어(기본)·중국어·일본어·한국어로 전환할 수 있습니다.
- **캡처 3모드 + 마지막 선택 기억**: 사각 영역 드래그(최초 기본) · 창 영역 호버 크롭 · 화면 전체 전환 지원.
- **도형 자동 판별 + 즉시 전환**: 열린 경로는 끝점 자동 화살표, 닫힌 경로는 사각형·원·라쏘 자동 판별(`Tab`으로 손실 없이 즉시 전환, 물리 px 기준 정확한 각도·8방위·길이 비율 계산).
- **불변 번호 배지 & 명시적 대상 연결**: 도형 삭제 시 번호 재부여를 막아 메모 상호 참조를 보호하며, 화살표 시작/도착 대상(`from_ids`/`to_ids`)을 자동 연결하고 수동 교정할 수 있습니다.
- **수동 민감 영역 가리기 (`R`)**: 크롭으로 가리기 어려운 메신저·API 키 영역을 불투명 박스로 픽셀에 직접 베이킹합니다.
- **한글/CJK IME 안전 UX**: `event.code` 기반 단축키와 `isComposing || keyCode === 229` 가드로 한글·중국어·일본어 조합 중 `Enter` 오복사를 방지합니다.
- **3단 백엔드 구조**:
  - **Mode 0 (기본)**: 무료·오프라인 즉시 변환 (`drawprompt-format: 1`, `en`/`zh`/`ja`/`ko`, 스킬 미설치 환경 자기완결 텍스트 기본).
  - **Mode 1 (BYOK API / Ollama)**: OpenAI-compatible(Ollama 포함), Gemini, Anthropic, OpenCode Zen, OpenCode Go 어댑터 + OS 키체인 격리.
  - **Mode 2 (구독 CLI 4종 Opt-in)**: Codex, Claude Code, Antigravity, OpenCode (Kiro는 Mode 0 지원) — OAuth/auth 추출 금지, `.cmd`/`.ps1` shim 차단, 무료 진단·동의 통과 후 기본 `Enter` 백엔드 선택 가능.

### 개발 중: v1.2 (미릴리스)

> 아래 기능은 `work/1.2.0` 브랜치의 소스에만 있습니다. 게시된 설치 파일(v1.0.2 이하)에는 들어 있지 않습니다. 써 보려면 소스에서 빌드하세요. 기본 설정 그대로면 복사되는 텍스트는 이전과 같습니다.

- **비전 모델 예산에 맞춘 내보내기 크기**: **비전 표준**(긴 변 1568px, 이미지 토큰 1568)과 **비전 고해상도**(2576px, 4784토큰)는 두 한도를 모두 지켜, 같은 한도를 쓰는 모델이 이미지를 다시 줄이지 않게 합니다. 목록에 실제 출력 크기를 보여 줍니다. 기본값은 그대로 **원본 (1:1)**입니다.
- **복사 전 확인**: 역할·메모가 없는 화살표, `keep_fixed` 대상을 옮기라는 지시처럼 도형과 역할만으로 판정하는 규칙 6개에 걸린 개수를 복사 버튼 옆에 보여 줍니다. 누를 때마다 해당 도형을 차례로 선택합니다. 같은 문구가 `[확인 필요]`에도 들어갑니다. 복사는 막지 않습니다.
- **픽셀 좌표 (실험 기능, 기본 꺼짐)**: **백분율 + 픽셀**을 고르면 백분율 뒤에 내보낸 이미지 기준 픽셀 위치를 붙이고 텍스트를 `drawprompt-format: 3`으로 표시합니다. 측정에서 정확도가 좋아지지 않아 기본값은 백분율로 둡니다.
- **로컬 MCP 서버로 에이전트 연결 (기본 꺼짐)**: 설정에서 안내를 읽고 켜면, 복사한 Mode 0 결과를 가리기를 적용한 PNG와 마스킹한 기록으로도 남깁니다. 같은 앱 실행 파일을 `--mcp-stdio`로 에이전트에 등록하면 읽기 전용 도구 `list_annotations`, `get_annotation`을 쓸 수 있습니다. draw2prompt는 등록 명령을 복사해 줄 뿐 다른 프로그램의 설정을 고치지 않습니다. macOS에서는 Codex, Claude Code, OpenCode, Kiro가 이미지를 모델에 넘기는 것을 확인했습니다. Antigravity는 이미지를 파일로만 저장하고 모델에 넘기지 않았습니다. 큰 이미지는 줄인 사본으로 붙이고 원본 PNG 경로도 함께 알려 줍니다. 끄면 저장된 기록을 지웁니다.
- **여러 캡처 묶음 (`B`)**: '로컬 코딩 에이전트' 프로파일과 Mode 0에서 편집한 이미지를 최대 8장(합계 64MiB, 마지막 추가 후 30분, 메모리에만) 모아 이미지마다 파일 경로가 붙은 지시 하나(`drawprompt-bundle: 1`)로 복사합니다. `Enter`는 지금처럼 현재 이미지 한 장만 복사합니다.
- **다시 편집과 직전 영역**: 복사한 뒤 5분 동안 시작 화면의 **다시 편집**(또는 트레이의 **Reopen Last Session**)으로 같은 도형과 메모를 다시 열 수 있습니다. 새로 복사한 결과는 별도 파일이 되고 이전 결과는 그대로 남습니다. 영역을 고를 때 `Shift+Enter`를 누르면 같은 크기의 화면에서 지난번과 같은 영역을 선택합니다.

설계와 릴리스 전 점검표: [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) · [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md)

### 빠른 시작 (설치 / 개발)

상단 [Download](#download) 또는 [GitHub Releases](https://github.com/bunnyloop7/draw2prompt/releases)에서 Windows / macOS 설치 파일을 바로 받을 수 있습니다. 소스에서 직접 실행하려면:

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
8. [docs/05_V1_2_IMPROVEMENT_DESIGN.md](docs/05_V1_2_IMPROVEMENT_DESIGN.md) — v1.2 보완 설계서(미릴리스): 확정 결정, 바뀌는 계약, 릴리스 판단 기준
9. [docs/06_V1_2_RELEASE_CHECKLIST.md](docs/06_V1_2_RELEASE_CHECKLIST.md) — v1.2 릴리스 전 점검표: 실기기 확인, 에이전트 이미지 수신, 효과 측정, 병합·릴리스 승인

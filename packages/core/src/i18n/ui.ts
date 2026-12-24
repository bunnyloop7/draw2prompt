import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type OutputLanguage,
  type SemanticRole,
  type ShapeKind
} from "../types.js";

export interface LanguageOption {
  code: OutputLanguage;
  nativeLabel: string;
  optionLabel: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: "en", nativeLabel: "English", optionLabel: "English (en)" },
  { code: "zh", nativeLabel: "中文", optionLabel: "中文 (zh)" },
  { code: "ja", nativeLabel: "日本語", optionLabel: "日本語 (ja)" },
  { code: "ko", nativeLabel: "한국어", optionLabel: "한국어 (ko)" }
] as const;

export function isOutputLanguage(value: unknown): value is OutputLanguage {
  return (
    typeof value === "string" &&
    (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
  );
}

export function normalizeLanguage(value: unknown): OutputLanguage {
  return isOutputLanguage(value) ? value : DEFAULT_LANGUAGE;
}

export interface UiMessages {
  prototypeBadge: string;
  statusMode0Offline: string;
  statusBrowserPreview: string;
  statusCaptureDone: (w: number, h: number, windowCount: number) => string;
  statusCaptureError: (err: string) => string;
  statusClipboardLoaded: (w: number, h: number) => string;
  statusClipboardError: (err: string) => string;
  statusFileLoaded: (w: number, h: number) => string;
  statusFileError: (err: string) => string;
  statusClipboardConflict: string;
  statusMode1Copied: string;
  statusMode2Copied: string;
  statusPngCopied: string;
  statusMode0Copied: string;
  statusMode0FallbackCopied: string;
  statusFullscreenConfirmed: string;
  statusPngSaved: string;
  statusClipboardImageUnsupported: string;
  statusShortcutUpdated: (shortcut: string) => string;
  statusShortcutConflict: (err: string) => string;
  statusDefaultEnterChanged: (backend: string) => string;
  statusDefaultEnterRejected: (err: string) => string;
  statusApiKeySaved: string;

  screenCapture: string;
  openClipboard: string;
  openFile: string;
  openImage: string;
  demoScene: string;
  captureModeTitle: string;
  captureModeRegion: string;
  captureModeWindow: string;
  captureModeFullscreen: string;
  recrop: string;
  redactBtn: string;
  redactTitle: string;
  undo: string;
  redo: string;
  editorTab: string;
  settingsTab: string;
  languageLabel: string;

  semanticColorLabel: string;
  semanticButtons: Record<SemanticRole, string>;
  semanticNames: Record<SemanticRole, string>;
  shapeKinds: Record<ShapeKind, string>;
  edgeSnapBtn: (pct: number) => string;

  cropHint: string;
  globalMemoPlaceholder: string;
  copyPrimaryBtn: string;
  copySecondaryHarnessBtn: string;
  copySecondaryDesktopBtn: string;
  savePngBtn: string;

  recopyLastTitle: (seconds: number) => string;
  recopyTextBtn: string;
  recopyPngBtn: string;
  outputProfileSettingsTitle: string;
  profileLabel: string;
  profileLocalCli: string;
  profileGuiWeb: string;
  profileVideoImage: string;
  hostLabel: string;
  hostTop5Label: string;
  skillInstalledLabel: string;
  renderMemoLabelsLabel: string;
  wslPathLabel: string;
  shapesCardTitle: string;
  deleteBtn: string;
  shapeMemoPlaceholder: (n: number) => string;
  fromLinkNone: string;
  fromLinkTarget: (n: number) => string;
  toLinkNone: string;
  toLinkTarget: (n: number) => string;
  mode0PreviewTitle: string;
  geometryJsonTitle: string;

  settingsProfileCardTitle: string;
  edgeSnapStrengthLabel: (pct: number) => string;
  settingsShortcutCardTitle: string;
  applyShortcutBtn: string;
  skillInstalledForHost: (host: string) => string;
  defaultEnterBackendLabel: string;
  backendMode0Option: string;
  backendMode1Option: string;
  backendMode2Option: string;
  mode1CardTitle: string;
  apiKeyPlaceholder: string;
  saveKeychainBtn: string;
  mode2CardTitle: string;
  mode2Notice: string;
  diagnoseFastBtn: string;
}

export const UI_MESSAGES: Record<OutputLanguage, UiMessages> = {
  en: {
    prototypeBadge: "Slice 0 Prototype",
    statusMode0Offline: "Mode 0 · External transfer OFF",
    statusBrowserPreview: "Waiting for settings (browser preview mode)",
    statusCaptureDone: (w, h, winCount) =>
      `Capture complete (${w}×${h}, ${winCount} windows)`,
    statusCaptureError: (err) => `Capture error: ${err}`,
    statusClipboardLoaded: (w, h) => `Clipboard image loaded (${w}×${h})`,
    statusClipboardError: (err) => `Clipboard error: ${err}`,
    statusFileLoaded: (w, h) => `Image file loaded (${w}×${h})`,
    statusFileError: (err) => `File open error: ${err}`,
    statusClipboardConflict:
      "Clipboard changed during analysis; auto-overwrite skipped (last result available to copy)",
    statusMode1Copied: "Mode 1 analysis complete · Copied to clipboard",
    statusMode2Copied: "Mode 2 subscription CLI analysis complete · Copied to clipboard",
    statusPngCopied: "Annotated PNG copied",
    statusMode0Copied: "Mode 0 structured text copied",
    statusMode0FallbackCopied: "Mode 0 text (alternate) copied",
    statusFullscreenConfirmed: "Fullscreen region confirmed",
    statusPngSaved: "Annotated PNG saved",
    statusClipboardImageUnsupported:
      "Browser image clipboard not supported — use Save PNG instead",
    statusShortcutUpdated: (shortcut) => `Global shortcut updated: ${shortcut}`,
    statusShortcutConflict: (err) =>
      `Shortcut conflict (previous shortcut kept): ${err}`,
    statusDefaultEnterChanged: (backend) => `Default Enter backend changed: ${backend}`,
    statusDefaultEnterRejected: (err) =>
      `Switch rejected (connect · verify · consent required): ${err}`,
    statusApiKeySaved: "API key saved securely to OS keychain",

    screenCapture: "Screen Capture",
    openClipboard: "Open Clipboard",
    openFile: "Open File",
    openImage: "Open Image",
    demoScene: "Demo Scene",
    captureModeTitle: "Capture region mode (remembers last selection)",
    captureModeRegion: "Region (Default)",
    captureModeWindow: "Window",
    captureModeFullscreen: "Fullscreen",
    recrop: "Re-select Region",
    redactBtn: "Redact (R)",
    redactTitle: "Shortcut R",
    undo: "Undo",
    redo: "Redo",
    editorTab: "Editor",
    settingsTab: "Settings (Mode 0/1/2)",
    languageLabel: "Language",

    semanticColorLabel: "Semantic color:",
    semanticButtons: {
      unspecified: "0 Default",
      target: "1 Target",
      subject_motion: "2 Subject Motion",
      camera_motion: "3 Camera",
      composition: "4 Composition",
      keep_fixed: "5 Keep Fixed"
    },
    semanticNames: {
      unspecified: "Default",
      target: "Target",
      subject_motion: "Subject Motion",
      camera_motion: "Camera",
      composition: "Composition",
      keep_fixed: "Keep Fixed"
    },
    shapeKinds: {
      arrow: "Arrow",
      lasso: "Lasso",
      line: "Line",
      rect: "Rectangle",
      ellipse: "Ellipse",
      point: "Pin"
    },
    edgeSnapBtn: (pct) => `Local Edge Snap (${pct}%)`,

    cropHint: "Drag to select a rectangular region, or press Enter for fullscreen.",
    globalMemoPlaceholder: "Global one-line note (IME Enter-safe)",
    copyPrimaryBtn: "Enter · Primary Copy",
    copySecondaryHarnessBtn: "Shift+Enter · Alternate Copy (PNG)",
    copySecondaryDesktopBtn: "Shift+Enter · Alternate / Mode 0 Copy",
    savePngBtn: "Save PNG",

    recopyLastTitle: (sec) => `Recopy Last Result (${sec}s ago)`,
    recopyTextBtn: "Recopy Text",
    recopyPngBtn: "Recopy PNG",
    outputProfileSettingsTitle: "Output Profile Settings",
    profileLabel: "Profile",
    profileLocalCli: "Local Coding Agent",
    profileGuiWeb: "GUI / Web / Chat VLM",
    profileVideoImage: "Video / Image Tool",
    hostLabel: "Host",
    hostTop5Label: "Primary 5 Agents",
    skillInstalledLabel: "Skill installed (prefix)",
    renderMemoLabelsLabel: "Show memo labels on image",
    wslPathLabel: "WSL path conversion",
    shapesCardTitle: "Shapes & Memos / Target Links",
    deleteBtn: "Delete",
    shapeMemoPlaceholder: (n) => `#${n} memo`,
    fromLinkNone: "No start link",
    fromLinkTarget: (n) => `From #${n}`,
    toLinkNone: "No end link",
    toLinkTarget: (n) => `To #${n}`,
    mode0PreviewTitle: "Mode 0 Output Preview",
    geometryJsonTitle: "Geometry JSON v2",

    settingsProfileCardTitle: "Output Profile · Agent · Language",
    edgeSnapStrengthLabel: (pct) => `Edge Snap Strength (${pct}%)`,
    settingsShortcutCardTitle: "Global Shortcut · Skill Toggle · Default Enter Backend",
    applyShortcutBtn: "Apply Shortcut",
    skillInstalledForHost: (host) =>
      `Skill installed for current host (${host}) (include prefix)`,
    defaultEnterBackendLabel: "Default Enter backend:",
    backendMode0Option: "Mode 0 — Offline Instant Copy (Default)",
    backendMode1Option: "Mode 1 — BYOK API / Ollama (Active after verification)",
    backendMode2Option:
      "Mode 2 — 5 Subscription CLIs (Active after connect · verify · consent)",
    mode1CardTitle: "Mode 1 (BYOK API / Ollama) — OS Keychain Storage",
    apiKeyPlaceholder: "Enter API key (never stored in plain-text config)",
    saveKeychainBtn: "Save to Keychain",
    mode2CardTitle:
      "Mode 2 (5 Subscription CLIs Opt-in · Selectable as Default Enter after Verify)",
    mode2Notice:
      "Extracting OAuth/auth tokens is prohibited. You can enable a CLI as the default Enter backend only after reviewing terms and passing free pre-flight diagnosis + isolated verification.",
    diagnoseFastBtn: "Free Pre-flight Diagnosis (diagnose-fast)"
  },

  zh: {
    prototypeBadge: "Slice 0 原型",
    statusMode0Offline: "Mode 0 · 外部传输已关闭",
    statusBrowserPreview: "等待加载设置（浏览器预览模式）",
    statusCaptureDone: (w, h, winCount) =>
      `截图完成 (${w}×${h}，共 ${winCount} 个窗口)`,
    statusCaptureError: (err) => `截图错误：${err}`,
    statusClipboardLoaded: (w, h) => `已加载剪贴板图像 (${w}×${h})`,
    statusClipboardError: (err) => `剪贴板错误：${err}`,
    statusFileLoaded: (w, h) => `已加载图像文件 (${w}×${h})`,
    statusFileError: (err) => `文件打开错误：${err}`,
    statusClipboardConflict:
      "剪贴板内容已变更，已取消自动覆盖（可手动复制上一次结果）",
    statusMode1Copied: "Mode 1 分析完成 · 已复制到剪贴板",
    statusMode2Copied: "Mode 2 订阅 CLI 分析完成 · 已复制到剪贴板",
    statusPngCopied: "已复制标注 PNG",
    statusMode0Copied: "已复制 Mode 0 结构化文本",
    statusMode0FallbackCopied: "已复制 Mode 0 文本（备用）",
    statusFullscreenConfirmed: "已确认全屏区域",
    statusPngSaved: "已保存标注 PNG",
    statusClipboardImageUnsupported: "浏览器不支持复制图像到剪贴板 — 请使用保存 PNG",
    statusShortcutUpdated: (shortcut) => `全局快捷键已更新：${shortcut}`,
    statusShortcutConflict: (err) => `快捷键冲突（保留原设置）：${err}`,
    statusDefaultEnterChanged: (backend) => `默认 Enter 后端已切换：${backend}`,
    statusDefaultEnterRejected: (err) => `切换被拒绝（需完成连接·验证·同意）：${err}`,
    statusApiKeySaved: "API 密钥已安全保存到系统钥匙串",

    screenCapture: "屏幕截图",
    openClipboard: "打开剪贴板",
    openFile: "打开文件",
    openImage: "打开图像",
    demoScene: "演示场景",
    captureModeTitle: "截图区域模式（记住上次选择）",
    captureModeRegion: "矩形区域（默认）",
    captureModeWindow: "窗口区域",
    captureModeFullscreen: "全屏",
    recrop: "重选区域",
    redactBtn: "遮挡 (R)",
    redactTitle: "快捷键 R",
    undo: "撤销",
    redo: "重做",
    editorTab: "编辑器",
    settingsTab: "设置 (Mode 0/1/2)",
    languageLabel: "语言",

    semanticColorLabel: "语义颜色：",
    semanticButtons: {
      unspecified: "0 默认",
      target: "1 目标区域",
      subject_motion: "2 主体移动",
      camera_motion: "3 镜头",
      composition: "4 目标构图",
      keep_fixed: "5 保持不变"
    },
    semanticNames: {
      unspecified: "默认",
      target: "目标区域",
      subject_motion: "主体移动",
      camera_motion: "镜头",
      composition: "目标构图",
      keep_fixed: "保持不变"
    },
    shapeKinds: {
      arrow: "箭头",
      lasso: "套索",
      line: "线段",
      rect: "矩形",
      ellipse: "椭圆",
      point: "标点"
    },
    edgeSnapBtn: (pct) => `局部边缘吸附 (${pct}%)`,

    cropHint: "拖动选择矩形区域，或按 Enter 确认全屏。",
    globalMemoPlaceholder: "全局单行备注（中文输入法组字时 Enter 防误触）",
    copyPrimaryBtn: "Enter · 默认复制",
    copySecondaryHarnessBtn: "Shift+Enter · 备用复制 (PNG)",
    copySecondaryDesktopBtn: "Shift+Enter · 备用 / Mode 0 复制",
    savePngBtn: "保存 PNG",

    recopyLastTitle: (sec) => `重新复制上次结果（${sec} 秒前）`,
    recopyTextBtn: "重新复制文本",
    recopyPngBtn: "重新复制 PNG",
    outputProfileSettingsTitle: "输出配置设置",
    profileLabel: "配置",
    profileLocalCli: "本地编程代理",
    profileGuiWeb: "GUI / 网页 / 对话 VLM",
    profileVideoImage: "视频·图像工具",
    hostLabel: "宿主",
    hostTop5Label: "主力 5 款代理",
    skillInstalledLabel: "已安装技能（前缀）",
    renderMemoLabelsLabel: "在图像上显示备注标签",
    wslPathLabel: "WSL 路径转换",
    shapesCardTitle: "图形列表与备注 / 目标关联",
    deleteBtn: "删除",
    shapeMemoPlaceholder: (n) => `输入 #${n} 备注`,
    fromLinkNone: "无起点关联",
    fromLinkTarget: (n) => `起点 #${n}`,
    toLinkNone: "无终点关联",
    toLinkTarget: (n) => `终点 #${n}`,
    mode0PreviewTitle: "Mode 0 输出预览",
    geometryJsonTitle: "Geometry JSON v2",

    settingsProfileCardTitle: "输出配置 · 代理 · 语言",
    edgeSnapStrengthLabel: (pct) => `边缘吸附强度 (${pct}%)`,
    settingsShortcutCardTitle: "全局快捷键 · 技能开关 · 默认 Enter 后端",
    applyShortcutBtn: "应用快捷键",
    skillInstalledForHost: (host) => `当前宿主 (${host}) 已安装技能（包含前缀）`,
    defaultEnterBackendLabel: "默认 Enter 后端：",
    backendMode0Option: "Mode 0 — 离线即时复制（默认）",
    backendMode1Option: "Mode 1 — BYOK API / Ollama（验证后启用）",
    backendMode2Option: "Mode 2 — 5 款订阅 CLI（连接·验证·同意后启用）",
    mode1CardTitle: "Mode 1 (BYOK API / Ollama) — 系统钥匙串存储",
    apiKeyPlaceholder: "输入 API 密钥（不会明文写入配置文件）",
    saveKeychainBtn: "保存到钥匙串",
    mode2CardTitle: "Mode 2（5 款订阅 CLI 可选 · 验证后可设为默认 Enter）",
    mode2Notice:
      "禁止提取 OAuth/auth 令牌。仅在确认条款并通过免费预检诊断与隔离验证后，才可启用为默认 Enter 后端。",
    diagnoseFastBtn: "免费预检诊断 (diagnose-fast)"
  },

  ja: {
    prototypeBadge: "Slice 0 プロトタイプ",
    statusMode0Offline: "Mode 0 ・外部送信 OFF",
    statusBrowserPreview: "設定読み込み待機中（ブラウザプレビュー）",
    statusCaptureDone: (w, h, winCount) =>
      `キャプチャ完了 (${w}×${h}、ウィンドウ ${winCount} 件)`,
    statusCaptureError: (err) => `キャプチャエラー: ${err}`,
    statusClipboardLoaded: (w, h) => `クリップボード画像を読み込みました (${w}×${h})`,
    statusClipboardError: (err) => `クリップボードエラー: ${err}`,
    statusFileLoaded: (w, h) => `画像ファイルを読み込みました (${w}×${h})`,
    statusFileError: (err) => `ファイル読み込みエラー: ${err}`,
    statusClipboardConflict:
      "クリップボードが変更されたため自動上書きを中止しました（直前の結果を再コピー可能）",
    statusMode1Copied: "Mode 1 分析完了・クリップボードへコピーしました",
    statusMode2Copied: "Mode 2 サブスクリプション CLI 分析完了・コピーしました",
    statusPngCopied: "注釈付き PNG をコピーしました",
    statusMode0Copied: "Mode 0 構造化テキストをコピーしました",
    statusMode0FallbackCopied: "Mode 0 テキスト（代替）をコピーしました",
    statusFullscreenConfirmed: "全画面領域を確定しました",
    statusPngSaved: "注釈付き PNG を保存しました",
    statusClipboardImageUnsupported:
      "ブラウザが画像クリップボードに未対応です — PNG 保存をご利用ください",
    statusShortcutUpdated: (shortcut) => `グローバルショートカットを変更しました: ${shortcut}`,
    statusShortcutConflict: (err) => `ショートカット競合（既存を維持）: ${err}`,
    statusDefaultEnterChanged: (backend) => `標準 Enter バックエンドを変更: ${backend}`,
    statusDefaultEnterRejected: (err) =>
      `切替が拒否されました（接続・検証・同意が必要）: ${err}`,
    statusApiKeySaved: "API キーを OS キーチェーンへ安全に保存しました",

    screenCapture: "画面キャプチャ",
    openClipboard: "クリップボードを開く",
    openFile: "ファイルを開く",
    openImage: "画像を開く",
    demoScene: "デモ画面",
    captureModeTitle: "キャプチャ領域モード（前回選択を記憶）",
    captureModeRegion: "矩形領域（既定）",
    captureModeWindow: "ウィンドウ領域",
    captureModeFullscreen: "全画面",
    recrop: "領域を再選択",
    redactBtn: "マスク (R)",
    redactTitle: "ショートカット R",
    undo: "元に戻す",
    redo: "やり直し",
    editorTab: "エディター",
    settingsTab: "設定 (Mode 0/1/2)",
    languageLabel: "言語",

    semanticColorLabel: "意味カラー:",
    semanticButtons: {
      unspecified: "0 既定",
      target: "1 対象指定",
      subject_motion: "2 被写体移動",
      camera_motion: "3 カメラ",
      composition: "4 目標構図",
      keep_fixed: "5 固定"
    },
    semanticNames: {
      unspecified: "既定",
      target: "対象指定",
      subject_motion: "被写体移動",
      camera_motion: "カメラ",
      composition: "目標構図",
      keep_fixed: "固定"
    },
    shapeKinds: {
      arrow: "矢印",
      lasso: "投げ縄",
      line: "線",
      rect: "矩形",
      ellipse: "楕円",
      point: "ピン"
    },
    edgeSnapBtn: (pct) => `局所エッジスナップ (${pct}%)`,

    cropHint: "ドラッグして矩形領域を選択するか、Enter で全画面を確定してください。",
    globalMemoPlaceholder: "全体1行メモ（IME 変換中の Enter 誤送信防止）",
    copyPrimaryBtn: "Enter ・標準コピー",
    copySecondaryHarnessBtn: "Shift+Enter ・代替コピー (PNG)",
    copySecondaryDesktopBtn: "Shift+Enter ・代替 / Mode 0 コピー",
    savePngBtn: "PNG 保存",

    recopyLastTitle: (sec) => `直前の結果を再コピー (${sec}秒前)`,
    recopyTextBtn: "テキスト再コピー",
    recopyPngBtn: "PNG 再コピー",
    outputProfileSettingsTitle: "出力プロファイル設定",
    profileLabel: "プロファイル",
    profileLocalCli: "ローカルコーディングエージェント",
    profileGuiWeb: "GUI / Web / チャット VLM",
    profileVideoImage: "動画・画像ツール",
    hostLabel: "ホスト",
    hostTop5Label: "主要エージェント 5種",
    skillInstalledLabel: "スキル導入済み（接頭辞）",
    renderMemoLabelsLabel: "画像にメモラベルを表示",
    wslPathLabel: "WSL パス変換",
    shapesCardTitle: "図形一覧・メモ / 対象リンク",
    deleteBtn: "削除",
    shapeMemoPlaceholder: (n) => `#${n} メモを入力`,
    fromLinkNone: "始点リンクなし",
    fromLinkTarget: (n) => `始点 #${n}`,
    toLinkNone: "終点リンクなし",
    toLinkTarget: (n) => `終点 #${n}`,
    mode0PreviewTitle: "Mode 0 出力プレビュー",
    geometryJsonTitle: "Geometry JSON v2",

    settingsProfileCardTitle: "出力プロファイル ・ エージェント ・ 言語",
    edgeSnapStrengthLabel: (pct) => `エッジスナップ強度 (${pct}%)`,
    settingsShortcutCardTitle: "グローバルショートカット ・ スキル切替 ・ 標準 Enter",
    applyShortcutBtn: "ショートカット適用",
    skillInstalledForHost: (host) =>
      `現在のホスト (${host}) にスキル導入済み（接頭辞を含める）`,
    defaultEnterBackendLabel: "標準 Enter バックエンド:",
    backendMode0Option: "Mode 0 — オフライン即時コピー（既定）",
    backendMode1Option: "Mode 1 — BYOK API / Ollama（検証後に有効）",
    backendMode2Option: "Mode 2 — サブスクリプション CLI 5種（接続・検証・同意後に有効）",
    mode1CardTitle: "Mode 1 (BYOK API / Ollama) — OS キーチェーン保存",
    apiKeyPlaceholder: "API キーを入力（平文設定ファイルには保存されません）",
    saveKeychainBtn: "キーチェーンに保存",
    mode2CardTitle:
      "Mode 2（サブスクリプション CLI 5種 Opt-in・検証後に標準 Enter 選択可）",
    mode2Notice:
      "OAuth/auth トークンの抽出は禁止されています。規約確認および無料事前診断＋隔離検証を通過した場合のみ標準 Enter バックエンドとして有効化できます。",
    diagnoseFastBtn: "無料事前診断 (diagnose-fast)"
  },

  ko: {
    prototypeBadge: "Slice 0 프로토타입",
    statusMode0Offline: "Mode 0 · 외부 전송 OFF",
    statusBrowserPreview: "설정 로드 대기(브라우저 미리보기 모드)",
    statusCaptureDone: (w, h, winCount) => `캡처 완료 (${w}×${h}, 창 ${winCount}개)`,
    statusCaptureError: (err) => `캡처 오류: ${err}`,
    statusClipboardLoaded: (w, h) => `클립보드 이미지 로드 (${w}×${h})`,
    statusClipboardError: (err) => `클립보드 오류: ${err}`,
    statusFileLoaded: (w, h) => `이미지 파일 로드 (${w}×${h})`,
    statusFileError: (err) => `파일 열기 오류: ${err}`,
    statusClipboardConflict:
      "클립보드가 변경되어 자동 덮어쓰기를 중단했습니다 (직전 결과 복사 가능)",
    statusMode1Copied: "Mode 1 분석 완료 · 클립보드 복사됨",
    statusMode2Copied: "Mode 2 구독 CLI 분석 완료 · 클립보드 복사됨",
    statusPngCopied: "주석 PNG 복사 완료",
    statusMode0Copied: "Mode 0 구조화 텍스트 복사 완료",
    statusMode0FallbackCopied: "Mode 0 텍스트(대체) 복사 완료",
    statusFullscreenConfirmed: "화면 전체 영역 확정",
    statusPngSaved: "주석 PNG 저장 완료",
    statusClipboardImageUnsupported:
      "브라우저 이미지 클립보드 미지원 — PNG 저장을 사용하세요",
    statusShortcutUpdated: (shortcut) => `전역 단축키 변경됨: ${shortcut}`,
    statusShortcutConflict: (err) => `단축키 충돌(기존 유지): ${err}`,
    statusDefaultEnterChanged: (backend) => `기본 Enter 백엔드 변경: ${backend}`,
    statusDefaultEnterRejected: (err) => `전환 거부(연결·검증·동의 필요): ${err}`,
    statusApiKeySaved: "API 키를 OS 키체인에 안전 저장했습니다",

    screenCapture: "화면 캡처",
    openClipboard: "클립보드 열기",
    openFile: "파일 열기",
    openImage: "이미지 열기",
    demoScene: "데모 화면",
    captureModeTitle: "캡처 영역 모드(마지막 선택 기억)",
    captureModeRegion: "사각 영역 (기본)",
    captureModeWindow: "창 영역",
    captureModeFullscreen: "화면 전체",
    recrop: "영역 다시 선택",
    redactBtn: "가리기 (R)",
    redactTitle: "단축키 R",
    undo: "Undo",
    redo: "Redo",
    editorTab: "에디터",
    settingsTab: "설정 (Mode 0/1/2)",
    languageLabel: "언어",

    semanticColorLabel: "의미 색상:",
    semanticButtons: {
      unspecified: "0 기본",
      target: "1 대상 지정",
      subject_motion: "2 피사체 이동",
      camera_motion: "3 카메라",
      composition: "4 목표 구도",
      keep_fixed: "5 고정"
    },
    semanticNames: {
      unspecified: "기본",
      target: "대상 지정",
      subject_motion: "피사체 이동",
      camera_motion: "카메라",
      composition: "목표 구도",
      keep_fixed: "고정"
    },
    shapeKinds: {
      arrow: "화살표",
      lasso: "라쏘",
      line: "머리 없는 선",
      rect: "사각형",
      ellipse: "원",
      point: "핀"
    },
    edgeSnapBtn: (pct) => `국소 에지 스냅 (${pct}%)`,

    cropHint: "사각 영역을 드래그해 선택하거나 Enter로 화면 전체를 확정하세요.",
    globalMemoPlaceholder: "전체 한 줄 메모 (한글 IME 조합 중 Enter 안전)",
    copyPrimaryBtn: "Enter · 기본 복사",
    copySecondaryHarnessBtn: "Shift+Enter · 대체 복사(PNG)",
    copySecondaryDesktopBtn: "Shift+Enter · 대체/Mode 0 복사",
    savePngBtn: "PNG 저장",

    recopyLastTitle: (sec) => `직전 결과 다시 복사 (${sec}s 전)`,
    recopyTextBtn: "텍스트 재복사",
    recopyPngBtn: "PNG 재복사",
    outputProfileSettingsTitle: "출력 프로파일 설정",
    profileLabel: "프로파일",
    profileLocalCli: "로컬 코딩 에이전트",
    profileGuiWeb: "GUI / 웹 / 채팅 VLM",
    profileVideoImage: "영상·이미지 툴",
    hostLabel: "호스트",
    hostTop5Label: "주력 에이전트 5종",
    skillInstalledLabel: "스킬 설치됨 (접두어)",
    renderMemoLabelsLabel: "이미지에 메모 라벨 표시",
    wslPathLabel: "WSL 경로 변환",
    shapesCardTitle: "도형 목록 & 메모 / 대상 연결",
    deleteBtn: "삭제",
    shapeMemoPlaceholder: (n) => `#${n} 메모 입력`,
    fromLinkNone: "시작 연결 없음",
    fromLinkTarget: (n) => `시작 #${n}`,
    toLinkNone: "도착 연결 없음",
    toLinkTarget: (n) => `도착 #${n}`,
    mode0PreviewTitle: "Mode 0 출력 미리보기",
    geometryJsonTitle: "Geometry JSON v2",

    settingsProfileCardTitle: "출력 프로파일 · 에이전트 · 언어",
    edgeSnapStrengthLabel: (pct) => `에지 스냅 강도 (${pct}%)`,
    settingsShortcutCardTitle: "전역 단축키 · 스킬 토글 · 기본 Enter 백엔드",
    applyShortcutBtn: "단축키 적용",
    skillInstalledForHost: (host) =>
      `현재 호스트(${host}) 스킬 설치됨 (접두어 포함)`,
    defaultEnterBackendLabel: "기본 Enter 백엔드:",
    backendMode0Option: "Mode 0 — 오프라인 즉시 복사 (기본)",
    backendMode1Option: "Mode 1 — BYOK API / Ollama (검증 후 활성)",
    backendMode2Option: "Mode 2 — 구독 CLI 5종 (연결·검증·동의 후 활성)",
    mode1CardTitle: "Mode 1 (BYOK API / Ollama) — OS 키체인 저장",
    apiKeyPlaceholder: "API 키 입력 (평문 설정 파일에 저장되지 않음)",
    saveKeychainBtn: "키체인 저장",
    mode2CardTitle:
      "Mode 2 (구독 CLI 5종 Opt-in · 연결 및 검증 후 기본 Enter 선택)",
    mode2Notice:
      "OAuth/auth 토큰 추출을 금지하며, 약관 확인 및 무료 사전 진단 + 격리 검증 통과 후에만 기본 Enter 백엔드로 활성화할 수 있습니다.",
    diagnoseFastBtn: "무료 사전 진단 (diagnose-fast)"
  }
};

export function getUiMessages(language?: OutputLanguage | null): UiMessages {
  return UI_MESSAGES[normalizeLanguage(language)];
}

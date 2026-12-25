import type { OutputLanguage } from "../types.js";

export type ErrorCode =
  | "SCREEN_PERMISSION_DENIED"
  | "SCREEN_PERMISSION_RESTART_REQUIRED"
  | "HOTKEY_CONFLICT"
  | "CLIPBOARD_BUSY"
  | "CLIPBOARD_CONFLICT"
  | "IMAGE_INVALID_OR_TOO_LARGE"
  | "MISSING_CREDENTIAL"
  | "CLI_NOT_FOUND"
  | "CLI_UNSUPPORTED"
  | "CLI_UNVERIFIED"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_TRUNCATED"
  | "PROVIDER_CANCELLED"
  | "PROCESS_CLEANUP_FAILED"
  | "SETTINGS_NEWER_SCHEMA"
  | "SETTINGS_WRITE_FAILED"
  | "SESSION_EXPIRED"
  | "OVERLAY_NOT_READY"
  | "UPDATE_CHECK_FAILED"
  | "AUTOSTART_FAILED"
  | "INTERNAL_STATE_ERROR"
  | "PROVIDER_FAILED"
  | "APPROVAL_REQUIRED"
  | "HANDOFF_STORAGE_FAILED"
  | "BUNDLE_LIMIT_EXCEEDED"
  | "BUNDLE_UNAVAILABLE";

export interface ErrorMessageDetail {
  cause: string;
  nextAction: string;
  retryMeaningful: boolean;
}

export type LocalizedErrorEntry = Record<OutputLanguage, ErrorMessageDetail>;

export const ERROR_CATALOG: Record<ErrorCode, LocalizedErrorEntry> = {
  SCREEN_PERMISSION_DENIED: {
    en: {
      cause: "Screen recording permission is denied.",
      nextAction:
        "Grant screen recording permission in System Settings, or use Open File / Open Clipboard instead.",
      retryMeaningful: false
    },
    zh: {
      cause: "未授予屏幕录制权限，无法截取屏幕。",
      nextAction:
        "请在系统设置中为 draw2prompt 开启屏幕录制权限，或改用“打开文件/打开剪贴板”功能。",
      retryMeaningful: false
    },
    ja: {
      cause: "画面収録の権限が許可されていないため画面をキャプチャできません。",
      nextAction:
        "システム設定で draw2prompt の画面収録権限を許可するか、ファイル/クリップボードを開く機能を使用してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "화면 녹화 권한이 허용되지 않아 화면을 캡처할 수 없습니다.",
      nextAction:
        "시스템 설정에서 draw2prompt의 화면 녹화 권한을 허용하거나, 파일/클립보드 열기 기능을 사용하세요.",
      retryMeaningful: false
    }
  },
  SCREEN_PERMISSION_RESTART_REQUIRED: {
    en: {
      cause:
        "App restart is required for the new screen recording permission to take effect.",
      nextAction: "Quit and relaunch draw2prompt.",
      retryMeaningful: false
    },
    zh: {
      cause: "需要重启应用以使新的屏幕录制权限生效。",
      nextAction: "请完全退出并重新启动 draw2prompt。",
      retryMeaningful: false
    },
    ja: {
      cause: "画面収録権限の変更を反映するにはアプリの再起動が必要です。",
      nextAction: "draw2prompt を終了して再起動してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "화면 녹화 권한 변경을 적용하려면 앱 재시작이 필요합니다.",
      nextAction: "draw2prompt를 종료한 뒤 다시 실행하세요.",
      retryMeaningful: false
    }
  },
  HOTKEY_CONFLICT: {
    en: {
      cause:
        "The chosen global shortcut is already registered by another app or the OS.",
      nextAction:
        "Your previous working shortcut was preserved. Pick a different key combination in Settings.",
      retryMeaningful: false
    },
    zh: {
      cause: "所选全局快捷键已被其他应用或系统占用。",
      nextAction: "已保留原有可用快捷键。请在设置中更换其他组合键。",
      retryMeaningful: false
    },
    ja: {
      cause: "選択したグローバルショートカットは他のアプリまたは OS で使用中です。",
      nextAction:
        "既存の有効なショートカットを維持しました。設定で別のキー組み合わせを選択してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "선택한 전역 단축키를 다른 앱 또는 OS가 이미 사용 중입니다.",
      nextAction:
        "기존 정상 단축키를 유지합니다. 설정에서 다른 조합으로 변경하세요.",
      retryMeaningful: false
    }
  },
  CLIPBOARD_BUSY: {
    en: {
      cause: "Another app is currently locking the clipboard.",
      nextAction: "Your annotations are preserved. Try copying again in a moment.",
      retryMeaningful: true
    },
    zh: {
      cause: "其他应用正在占用剪贴板，复制失败。",
      nextAction: "您的标注已保留，请稍后重试复制。",
      retryMeaningful: true
    },
    ja: {
      cause: "別のアプリがクリップボードを占有しているためコピーに失敗しました。",
      nextAction: "作業内容は保持されています。少し待ってから再度コピーしてください。",
      retryMeaningful: true
    },
    ko: {
      cause: "다른 앱이 클립보드를 점유해 복사에 실패했습니다.",
      nextAction: "작업 화면이 보존되어 있습니다. 잠시 후 다시 복사를 누르세요.",
      retryMeaningful: true
    }
  },
  CLIPBOARD_CONFLICT: {
    en: {
      cause:
        "The clipboard changed during analysis or its state could not be checked. Your result is on hold.",
      nextAction: "Click 'Copy Result' in the result banner when ready.",
      retryMeaningful: false
    },
    zh: {
      cause: "分析期间剪贴板已更改或无法确认其状态。结果已保留。",
      nextAction: "请在结果栏中点击“复制结果”按钮手动复制。",
      retryMeaningful: false
    },
    ja: {
      cause:
        "解析中にクリップボードが変更されたか、状態を確認できませんでした。結果は保持されています。",
      nextAction: "結果パネルの「結果をコピー」ボタンから手動でコピーしてください。",
      retryMeaningful: false
    },
    ko: {
      cause:
        "분석 중 클립보드가 바뀌었거나 상태를 확인할 수 없어 결과를 보관 중입니다.",
      nextAction: "결과 창에서 '결과 복사' 버튼을 눌러 수동으로 복사하세요.",
      retryMeaningful: false
    }
  },
  IMAGE_INVALID_OR_TOO_LARGE: {
    en: {
      cause: "Unsupported, corrupted, or oversized image input.",
      nextAction:
        "Open a valid PNG, JPEG, WebP, or BMP still image within size limits.",
      retryMeaningful: false
    },
    zh: {
      cause: "图像格式不受支持、文件已损坏或超出分辨率上限。",
      nextAction: "请重新打开有效的 PNG/JPEG/WebP/BMP 静态图像。",
      retryMeaningful: false
    },
    ja: {
      cause: "未対応または破損した画像、あるいは許可解像度上限を超えています。",
      nextAction: "有効な PNG / JPEG / WebP / BMP 静止画を開き直してください。",
      retryMeaningful: false
    },
    ko: {
      cause:
        "지원하지 않는 형식이거나 손상된 이미지, 또는 허용 해상도 상한을 초과했습니다.",
      nextAction: "PNG/JPEG/WebP/BMP 정지 이미지로 다시 열어 주세요.",
      retryMeaningful: false
    }
  },
  MISSING_CREDENTIAL: {
    en: {
      cause: "API key or credentials are missing for the selected provider.",
      nextAction: "Add credentials in Settings or fall back to offline Mode 0 copy.",
      retryMeaningful: false
    },
    zh: {
      cause: "所选外部 AI 后端的 API 密钥或凭据为空。",
      nextAction: "请在设置中添加密钥，或改用离线 Mode 0 复制。",
      retryMeaningful: false
    },
    ja: {
      cause: "選択した外部 AI バックエンドの API キーまたは認証情報が未設定です。",
      nextAction: "設定でキーを登録するか、オフラインの Mode 0 コピーを使用してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "선택한 외부 AI 백엔드의 API 키 또는 연결 정보가 비어 있습니다.",
      nextAction: "설정에서 키를 등록하거나 Mode 0 오프라인 복사를 사용하세요.",
      retryMeaningful: false
    }
  },
  CLI_NOT_FOUND: {
    en: {
      cause: "The official CLI executable was not found.",
      nextAction: "Install the CLI and run Free diagnosis in Settings.",
      retryMeaningful: false
    },
    zh: {
      cause: "未找到已安装的官方 CLI 可执行文件。",
      nextAction: "请安装对应 CLI，然后在设置中运行免费诊断。",
      retryMeaningful: false
    },
    ja: {
      cause: "公式 CLI 実行ファイルが見つかりませんでした。",
      nextAction: "CLI をインストールして、設定で無料診断を実行してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "설치된 공식 CLI 실행 파일을 찾지 못했습니다.",
      nextAction: "CLI를 설치한 뒤 설정에서 무료 진단을 실행하세요.",
      retryMeaningful: false
    }
  },
  CLI_UNSUPPORTED: {
    en: {
      cause:
        "This OS/CLI version does not satisfy read-only isolation or headless image input requirements.",
      nextAction: "Use offline Mode 0 copy or Mode 1 (BYOK API / Ollama).",
      retryMeaningful: false
    },
    zh: {
      cause: "当前系统或 CLI 版本不支持只读隔离或非交互式图像输入。",
      nextAction: "请使用离线 Mode 0 即时复制或 Mode 1（BYOK API / Ollama）。",
      retryMeaningful: false
    },
    ja: {
      cause:
        "現在の OS / CLI バージョンは読み取り専用隔離または非対話画像入力の要件を満たしていません。",
      nextAction: "Mode 0 即時コピーまたは Mode 1 (BYOK API / Ollama) をご利用ください。",
      retryMeaningful: false
    },
    ko: {
      cause:
        "현재 OS·CLI 버전은 읽기 전용 격리 또는 비대화형 이미지 전달이 지원되지 않습니다.",
      nextAction: "Mode 0 즉시 복사 또는 Mode 1(BYOK API / Ollama)을 사용하세요.",
      retryMeaningful: false
    }
  },
  CLI_UNVERIFIED: {
    en: {
      cause: "Local CLI verification and user consent are incomplete.",
      nextAction:
        "Run Free diagnosis and consent to transfers in Settings before selecting the CLI for Enter.",
      retryMeaningful: false
    },
    zh: {
      cause: "尚未完成本地 CLI 连接验证与用户条款同意。",
      nextAction: "请先在设置中通过免费诊断并同意传输，再将 CLI 设为默认 Enter 后端。",
      retryMeaningful: false
    },
    ja: {
      cause: "サブスクリプション CLI の接続検証と規約同意が完了していません。",
      nextAction:
        "設定で無料診断に合格し、送信に同意してから Enter の送信先に選んでください。",
      retryMeaningful: false
    },
    ko: {
      cause: "구독 CLI 연결 검증 및 약관 동의가 완료되지 않았습니다.",
      nextAction:
        "설정에서 무료 진단을 통과하고 전송에 동의한 뒤 기본 Enter 백엔드로 선택하세요.",
      retryMeaningful: false
    }
  },
  PROVIDER_TIMEOUT: {
    en: {
      cause: "External analysis timed out.",
      nextAction: "Your work is preserved. Retry or switch to offline Mode 0 copy.",
      retryMeaningful: true
    },
    zh: {
      cause: "外部分析请求超时。",
      nextAction: "当前工作已保留。可重试或切换为离线 Mode 0 复制。",
      retryMeaningful: true
    },
    ja: {
      cause: "外部解析の応答がタイムアウトしました。",
      nextAction: "作業内容は保持されています。再試行するか Mode 0 コピーに切り替えてください。",
      retryMeaningful: true
    },
    ko: {
      cause: "외부 분석 응답 시간이 초과되었습니다.",
      nextAction:
        "작업은 보존되어 있습니다. 다시 시도하거나 Mode 0 즉시 복사로 전환하세요.",
      retryMeaningful: true
    }
  },
  PROVIDER_TRUNCATED: {
    en: {
      cause: "Model output was truncated, so auto-copy was aborted.",
      nextAction: "Check max output settings or fall back to Mode 0 copy.",
      retryMeaningful: true
    },
    zh: {
      cause: "模型输出被截断，已中止自动复制。",
      nextAction: "请检查最大输出限制设置，或回退使用 Mode 0 复制。",
      retryMeaningful: true
    },
    ja: {
      cause: "モデル応答が途中で途切れたため自動コピーを中止しました。",
      nextAction: "最大出力設定を確認するか、Mode 0 コピーをご利用ください。",
      retryMeaningful: true
    },
    ko: {
      cause: "모델 응답이 중간에 잘려 자동 복사를 중단했습니다.",
      nextAction: "모델 최대 출력 설정을 확인하거나 Mode 0 복사를 사용하세요.",
      retryMeaningful: true
    }
  },
  PROVIDER_CANCELLED: {
    en: {
      cause: "External analysis was cancelled by the user.",
      nextAction:
        "Your previous clipboard was preserved. Copy with Mode 0 if needed.",
      retryMeaningful: false
    },
    zh: {
      cause: "用户已取消外部分析。",
      nextAction: "原有剪贴板内容已保留。如有需要可使用 Mode 0 复制。",
      retryMeaningful: false
    },
    ja: {
      cause: "外部解析がユーザーによってキャンセルされました。",
      nextAction: "既存のクリップボードは維持されました。必要に応じて Mode 0 でコピーしてください。",
      retryMeaningful: false
    },
    ko: {
      cause: "사용자가 외부 분석을 취소했습니다.",
      nextAction: "기존 클립보드는 유지되었습니다. 필요 시 Mode 0으로 복사하세요.",
      retryMeaningful: false
    }
  },
  PROCESS_CLEANUP_FAILED: {
    en: {
      cause:
        "Failed to confirm termination of the external CLI child process tree.",
      nextAction:
        "Check Task Manager / Activity Monitor for leftover CLI processes.",
      retryMeaningful: false
    },
    zh: {
      cause: "未能确认外部 CLI 子进程树已完全退出。",
      nextAction: "请在任务管理器或活动监视器中检查是否存在残留的 CLI 进程。",
      retryMeaningful: false
    },
    ja: {
      cause: "外部 CLI 子プロセスツリーの終了確認に失敗しました。",
      nextAction: "タスクマネージャーまたはアクティビティモニタで残留プロセスを確認してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "외부 CLI 하위 프로세스 종료 확인에 실패했습니다.",
      nextAction: "작업 관리자/활성 상태 보기에서 잔여 CLI 프로세스를 확인하세요.",
      retryMeaningful: false
    }
  },
  SETTINGS_NEWER_SCHEMA: {
    en: {
      cause: "Settings file was created by a newer version of draw2prompt.",
      nextAction:
        "Update draw2prompt to the latest version. Your settings file was left untouched.",
      retryMeaningful: false
    },
    zh: {
      cause: "配置文件由更新版本的 draw2prompt 创建，当前版本无法读取。",
      nextAction: "请更新 draw2prompt 至最新版本。现有配置文件未被修改。",
      retryMeaningful: false
    },
    ja: {
      cause: "現在のアプリより新しいバージョンで作成された設定ファイルのため読み込めません。",
      nextAction:
        "draw2prompt を最新版へ更新してください。既存の設定ファイルは変更されていません。",
      retryMeaningful: false
    },
    ko: {
      cause:
        "현재 앱보다 새 버전에서 생성된 설정 파일이라 불러올 수 없습니다.",
      nextAction:
        "앱을 최신 버전으로 업데이트하세요. 기존 설정 파일은 손상되지 않았습니다.",
      retryMeaningful: false
    }
  },
  SETTINGS_WRITE_FAILED: {
    en: {
      cause: "Settings could not be saved to disk.",
      nextAction:
        "Your previous settings file was kept. Check disk space and folder permissions, then try again.",
      retryMeaningful: true
    },
    zh: {
      cause: "无法将设置保存到磁盘。",
      nextAction: "原有设置文件已保留。请检查磁盘空间和文件夹权限后重试。",
      retryMeaningful: true
    },
    ja: {
      cause: "設定をディスクに保存できませんでした。",
      nextAction:
        "既存の設定ファイルは保持されています。ディスク容量とフォルダー権限を確認して再試行してください。",
      retryMeaningful: true
    },
    ko: {
      cause: "설정을 디스크에 저장하지 못했습니다.",
      nextAction:
        "기존 설정 파일은 그대로 유지됩니다. 디스크 공간과 폴더 권한을 확인한 뒤 다시 시도하세요.",
      retryMeaningful: true
    }
  },
  SESSION_EXPIRED: {
    en: {
      cause: "The recent session is no longer in memory (kept for 5 minutes, cleared on quit).",
      nextAction: "Start a new capture or open an image again.",
      retryMeaningful: false
    },
    zh: {
      cause: "最近的会话已不在内存中（仅保留 5 分钟，退出应用时清除）。",
      nextAction: "请重新截图或重新打开图像。",
      retryMeaningful: false
    },
    ja: {
      cause: "直近のセッションはメモリに残っていません（保持は 5 分間、終了時に破棄）。",
      nextAction: "新しくキャプチャするか、画像を開き直してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "최근 세션이 메모리에 남아 있지 않습니다(5분 보관, 앱 종료 시 폐기).",
      nextAction: "새로 캡처하거나 이미지를 다시 여세요.",
      retryMeaningful: false
    }
  },
  OVERLAY_NOT_READY: {
    en: {
      cause: "The capture overlay did not finish rendering in time, so it was safely recreated.",
      nextAction: "Press the capture shortcut again. The editor window can be used meanwhile.",
      retryMeaningful: true
    },
    zh: {
      cause: "截图覆盖层未能及时完成渲染，已安全重建。",
      nextAction: "请再次按下截图快捷键。期间可使用编辑器窗口。",
      retryMeaningful: true
    },
    ja: {
      cause: "キャプチャオーバーレイの描画が時間内に完了しなかったため、安全に再作成しました。",
      nextAction: "もう一度キャプチャのショートカットを押してください。その間はエディター画面を使えます。",
      retryMeaningful: true
    },
    ko: {
      cause: "캡처 오버레이가 제시간에 화면 준비를 마치지 못해 안전하게 다시 만들었습니다.",
      nextAction: "캡처 단축키를 다시 누르세요. 그동안 에디터 창은 그대로 사용할 수 있습니다.",
      retryMeaningful: true
    }
  },
  UPDATE_CHECK_FAILED: {
    en: {
      cause: "Could not check the latest release on GitHub.",
      nextAction: "Check your network connection, or open the GitHub Releases page manually.",
      retryMeaningful: true
    },
    zh: {
      cause: "无法在 GitHub 上检查最新版本。",
      nextAction: "请检查网络连接，或手动打开 GitHub Releases 页面。",
      retryMeaningful: true
    },
    ja: {
      cause: "GitHub で最新リリースを確認できませんでした。",
      nextAction: "ネットワーク接続を確認するか、GitHub Releases ページを手動で開いてください。",
      retryMeaningful: true
    },
    ko: {
      cause: "GitHub에서 최신 릴리스를 확인하지 못했습니다.",
      nextAction: "네트워크 연결을 확인하거나 GitHub Releases 페이지를 직접 여세요.",
      retryMeaningful: true
    }
  },
  AUTOSTART_FAILED: {
    en: {
      cause: "The OS refused to change the launch-at-login setting.",
      nextAction:
        "Your previous setting was kept. Check login items (macOS) or startup apps (Windows) settings.",
      retryMeaningful: true
    },
    zh: {
      cause: "系统拒绝更改登录时自动启动设置。",
      nextAction: "已保留原有设置。请检查登录项（macOS）或启动应用（Windows）设置。",
      retryMeaningful: true
    },
    ja: {
      cause: "OS がログイン時の自動起動設定の変更を拒否しました。",
      nextAction:
        "既存の設定は維持されています。ログイン項目（macOS）またはスタートアップアプリ（Windows）の設定を確認してください。",
      retryMeaningful: true
    },
    ko: {
      cause: "OS가 로그인 시 자동 실행 설정 변경을 거부했습니다.",
      nextAction:
        "기존 설정은 유지됩니다. 로그인 항목(macOS) 또는 시작 앱(Windows) 설정을 확인하세요.",
      retryMeaningful: true
    }
  },
  INTERNAL_STATE_ERROR: {
    en: {
      cause: "An internal app state error occurred.",
      nextAction: "Your clipboard was not changed. Restart draw2prompt if the problem continues.",
      retryMeaningful: true
    },
    zh: {
      cause: "应用内部状态发生错误。",
      nextAction: "剪贴板未被更改。如问题持续，请重启 draw2prompt。",
      retryMeaningful: true
    },
    ja: {
      cause: "アプリ内部の状態エラーが発生しました。",
      nextAction: "クリップボードは変更されていません。問題が続く場合は draw2prompt を再起動してください。",
      retryMeaningful: true
    },
    ko: {
      cause: "앱 내부 상태 오류가 발생했습니다.",
      nextAction: "클립보드는 변경되지 않았습니다. 문제가 계속되면 draw2prompt를 다시 실행하세요.",
      retryMeaningful: true
    }
  },
  PROVIDER_FAILED: {
    en: {
      cause: "The external analysis provider returned an error or an unreadable response.",
      nextAction:
        "Your work and clipboard are preserved. Retry, check the provider settings, or copy with offline Mode 0.",
      retryMeaningful: true
    },
    zh: {
      cause: "外部分析服务返回了错误或无法解析的响应。",
      nextAction: "当前工作和剪贴板均已保留。可重试、检查服务设置，或使用离线 Mode 0 复制。",
      retryMeaningful: true
    },
    ja: {
      cause: "外部解析プロバイダーがエラーまたは解釈できない応答を返しました。",
      nextAction:
        "作業内容とクリップボードは保持されています。再試行するか、プロバイダー設定を確認するか、オフラインの Mode 0 でコピーしてください。",
      retryMeaningful: true
    },
    ko: {
      cause: "외부 분석 제공자가 오류 또는 해석할 수 없는 응답을 반환했습니다.",
      nextAction:
        "작업과 클립보드는 보존되어 있습니다. 다시 시도하거나 제공자 설정을 확인하거나 Mode 0 오프라인 복사를 사용하세요.",
      retryMeaningful: true
    }
  },
  APPROVAL_REQUIRED: {
    en: {
      cause: "The selected target is missing a required check or approval.",
      nextAction: "Check support, connection and consent. Approve a live check separately after reviewing its quota usage.",
      retryMeaningful: false
    },
    zh: {
      cause: "所选目标尚未满足验证或授权条件。",
      nextAction: "请检查支持状态、连接和传输授权。实时诊断需在查看额度提示后单独批准。",
      retryMeaningful: false
    },
    ja: {
      cause: "選択した送信先に必要な確認または承認が不足しています。",
      nextAction: "対応状況、接続、送信への同意を確認してください。実診断には利用枠の案内を確認した上で別途承認が必要です。",
      retryMeaningful: false
    },
    ko: {
      cause: "선택한 대상에 필요한 검증이나 승인이 부족합니다.",
      nextAction: "지원 등급, 연결 상태, 전송 동의를 확인하세요. 실호출 진단은 한도 차감 안내를 읽고 별도로 승인해야 합니다.",
      retryMeaningful: false
    }
  },
  HANDOFF_STORAGE_FAILED: {
    en: {
      cause: "Agent handoff files could not be saved or removed.",
      nextAction: "If this happened while copying, the clipboard copy still succeeded, so paste the result instead. Check disk space and folder permissions, then try again.",
      retryMeaningful: true
    },
    zh: {
      cause: "无法保存或删除供代理读取的交接文件。",
      nextAction: "若发生在复制时，剪贴板复制仍已完成，请改为粘贴结果。检查磁盘空间和文件夹权限后重试。",
      retryMeaningful: true
    },
    ja: {
      cause: "エージェント受け渡し用ファイルを保存または削除できませんでした。",
      nextAction: "コピー中に発生した場合、クリップボードへのコピーは完了しているため、結果を貼り付けて渡してください。ディスク容量とフォルダー権限を確認して再試行してください。",
      retryMeaningful: true
    },
    ko: {
      cause: "에이전트 전달 파일을 저장하거나 지우지 못했습니다.",
      nextAction: "복사 중이었다면 클립보드 복사는 끝났으니 결과를 붙여넣어 전달하세요. 디스크 공간과 폴더 권한을 확인한 뒤 다시 시도하세요.",
      retryMeaningful: true
    }
  },
  BUNDLE_LIMIT_EXCEEDED: {
    en: {
      cause: "The bundle is full: it holds at most 8 images and 64 MiB in total.",
      nextAction: "Your current edit is kept. Copy the bundle or remove an image from it, then add again.",
      retryMeaningful: false
    },
    zh: {
      cause: "图像组已满：最多 8 张图像，合计不超过 64 MiB。",
      nextAction: "当前编辑内容已保留。请先复制图像组或从中删除一张图像，再重新添加。",
      retryMeaningful: false
    },
    ja: {
      cause: "まとめが上限に達しました（最大 8 枚、合計 64 MiB まで）。",
      nextAction: "現在の編集内容は保持されています。まとめをコピーするか画像を 1 枚削除してから、もう一度追加してください。",
      retryMeaningful: false
    },
    ko: {
      cause: "묶음이 가득 찼습니다(최대 8장, 합계 64MiB).",
      nextAction: "지금 편집 내용은 그대로 남아 있습니다. 묶음을 복사하거나 묶음에서 이미지를 지운 뒤 다시 추가하세요.",
      retryMeaningful: false
    }
  },
  BUNDLE_UNAVAILABLE: {
    en: {
      cause: "The bundle is empty, expired 30 minutes after the last addition, changed in another window, or the active profile is not Local Coding Agent.",
      nextAction: "Switch to the Local Coding Agent profile, check the bundle list, and add the images again if needed.",
      retryMeaningful: true
    },
    zh: {
      cause: "图像组为空、在最后一次添加 30 分钟后已过期、已在其他窗口中更改，或当前配置不是“本地编程代理”。",
      nextAction: "请切换到“本地编程代理”配置，查看图像组列表，必要时重新添加图像。",
      retryMeaningful: true
    },
    ja: {
      cause: "まとめが空、最後の追加から 30 分が過ぎて期限切れ、別のウィンドウで変更された、または現在のプロファイルが「ローカルコーディングエージェント」ではありません。",
      nextAction: "「ローカルコーディングエージェント」プロファイルに切り替え、まとめの一覧を確認して、必要なら画像を追加し直してください。",
      retryMeaningful: true
    },
    ko: {
      cause: "묶음이 비었거나, 마지막 추가 후 30분이 지나 만료됐거나, 다른 창에서 바뀌었거나, 현재 프로파일이 '로컬 코딩 에이전트'가 아닙니다.",
      nextAction: "'로컬 코딩 에이전트' 프로파일로 바꾸고 묶음 목록을 확인한 뒤 필요하면 이미지를 다시 추가하세요.",
      retryMeaningful: true
    }
  }
};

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
  | "SETTINGS_NEWER_SCHEMA";

export interface ErrorMessageDetail {
  cause: string;
  nextAction: string;
  retryMeaningful: boolean;
}

export type LocalizedErrorEntry = Record<OutputLanguage, ErrorMessageDetail>;

export const ERROR_CATALOG: Record<ErrorCode, LocalizedErrorEntry> = {
  SCREEN_PERMISSION_DENIED: {
    ko: {
      cause: "화면 녹화 권한이 허용되지 않아 화면을 캡처할 수 없습니다.",
      nextAction: "시스템 설정에서 draw2prompt의 화면 녹화 권한을 허용하거나, 파일/클립보드 열기 기능을 사용하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "Screen recording permission is denied.",
      nextAction: "Grant screen recording permission in System Settings, or use Open File / Open Clipboard instead.",
      retryMeaningful: false
    }
  },
  SCREEN_PERMISSION_RESTART_REQUIRED: {
    ko: {
      cause: "화면 녹화 권한 변경을 적용하려면 앱 재시작이 필요합니다.",
      nextAction: "draw2prompt를 종료한 뒤 다시 실행하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "App restart is required for the new screen recording permission to take effect.",
      nextAction: "Quit and relaunch draw2prompt.",
      retryMeaningful: false
    }
  },
  HOTKEY_CONFLICT: {
    ko: {
      cause: "선택한 전역 단축키를 다른 앱 또는 OS가 이미 사용 중입니다.",
      nextAction: "기존 정상 단축키를 유지합니다. 설정에서 다른 조합으로 변경하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "The chosen global shortcut is already registered by another app or the OS.",
      nextAction: "Your previous working shortcut was preserved. Pick a different key combination in Settings.",
      retryMeaningful: false
    }
  },
  CLIPBOARD_BUSY: {
    ko: {
      cause: "다른 앱이 클립보드를 점유해 복사에 실패했습니다.",
      nextAction: "작업 화면이 보존되어 있습니다. 잠시 후 다시 복사를 누르세요.",
      retryMeaningful: true
    },
    en: {
      cause: "Another app is currently locking the clipboard.",
      nextAction: "Your annotations are preserved. Try copying again in a moment.",
      retryMeaningful: true
    }
  },
  CLIPBOARD_CONFLICT: {
    ko: {
      cause: "분석을 기다리는 동안 다른 내용이 클립보드에 복사되어 자동 덮어쓰기를 중단했습니다.",
      nextAction: "결과 창에서 '결과 복사' 버튼을 눌러 수동으로 복사하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "Clipboard changed while waiting for analysis, so auto-overwrite was skipped.",
      nextAction: "Click 'Copy Result' in the result banner when ready.",
      retryMeaningful: false
    }
  },
  IMAGE_INVALID_OR_TOO_LARGE: {
    ko: {
      cause: "지원하지 않는 형식이거나 손상된 이미지, 또는 허용 해상도 상한을 초과했습니다.",
      nextAction: "PNG/JPEG/WebP/BMP 정지 이미지로 다시 열어 주세요.",
      retryMeaningful: false
    },
    en: {
      cause: "Unsupported, corrupted, or oversized image input.",
      nextAction: "Open a valid PNG, JPEG, WebP, or BMP still image within size limits.",
      retryMeaningful: false
    }
  },
  MISSING_CREDENTIAL: {
    ko: {
      cause: "선택한 외부 AI 백엔드의 API 키 또는 연결 정보가 비어 있습니다.",
      nextAction: "설정에서 키를 등록하거나 Mode 0 오프라인 복사를 사용하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "API key or credentials are missing for the selected provider.",
      nextAction: "Add credentials in Settings or fall back to offline Mode 0 copy.",
      retryMeaningful: false
    }
  },
  CLI_NOT_FOUND: {
    ko: {
      cause: "설치된 공식 CLI 실행 파일을 찾지 못했습니다.",
      nextAction: "CLI를 설치·로그인한 뒤 설정의 doctor 진단을 다시 실행하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "The official CLI executable was not found.",
      nextAction: "Install and sign in to the CLI, then re-run doctor in Settings.",
      retryMeaningful: false
    }
  },
  CLI_UNSUPPORTED: {
    ko: {
      cause: "현재 OS·CLI 버전은 읽기 전용 격리 또는 비대화형 이미지 전달이 지원되지 않습니다.",
      nextAction: "Mode 0 즉시 복사 또는 Mode 1(BYOK API / Ollama)을 사용하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "This OS/CLI version does not satisfy read-only isolation or headless image input requirements.",
      nextAction: "Use offline Mode 0 copy or Mode 1 (BYOK API / Ollama).",
      retryMeaningful: false
    }
  },
  CLI_UNVERIFIED: {
    ko: {
      cause: "구독 CLI 연결 검증 및 약관 동의가 완료되지 않았습니다.",
      nextAction: "설정에서 doctor 진단과 고지 동의를 완료한 뒤 기본 Enter 백엔드로 선택하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "Local CLI verification and user consent are incomplete.",
      nextAction: "Complete doctor verification and consent in Settings before enabling it as default Enter.",
      retryMeaningful: false
    }
  },
  PROVIDER_TIMEOUT: {
    ko: {
      cause: "외부 분석 응답 시간이 초과되었습니다.",
      nextAction: "작업은 보존되어 있습니다. 다시 시도하거나 Mode 0 즉시 복사로 전환하세요.",
      retryMeaningful: true
    },
    en: {
      cause: "External analysis timed out.",
      nextAction: "Your work is preserved. Retry or switch to offline Mode 0 copy.",
      retryMeaningful: true
    }
  },
  PROVIDER_TRUNCATED: {
    ko: {
      cause: "모델 응답이 중간에 잘려 자동 복사를 중단했습니다.",
      nextAction: "모델 최대 출력 설정을 확인하거나 Mode 0 복사를 사용하세요.",
      retryMeaningful: true
    },
    en: {
      cause: "Model output was truncated, so auto-copy was aborted.",
      nextAction: "Check max output settings or fall back to Mode 0 copy.",
      retryMeaningful: true
    }
  },
  PROVIDER_CANCELLED: {
    ko: {
      cause: "사용자가 외부 분석을 취소했습니다.",
      nextAction: "기존 클립보드는 유지되었습니다. 필요 시 Mode 0으로 복사하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "External analysis was cancelled by the user.",
      nextAction: "Your previous clipboard was preserved. Copy with Mode 0 if needed.",
      retryMeaningful: false
    }
  },
  PROCESS_CLEANUP_FAILED: {
    ko: {
      cause: "외부 CLI 하위 프로세스 종료 확인에 실패했습니다.",
      nextAction: "작업 관리자/활성 상태 보기에서 잔여 CLI 프로세스를 확인하세요.",
      retryMeaningful: false
    },
    en: {
      cause: "Failed to confirm termination of the external CLI child process tree.",
      nextAction: "Check Task Manager / Activity Monitor for leftover CLI processes.",
      retryMeaningful: false
    }
  },
  SETTINGS_NEWER_SCHEMA: {
    ko: {
      cause: "현재 앱보다 새 버전에서 생성된 설정 파일이라 불러올 수 없습니다.",
      nextAction: "앱을 최신 버전으로 업데이트하세요. 기존 설정 파일은 손상되지 않았습니다.",
      retryMeaningful: false
    },
    en: {
      cause: "Settings file was created by a newer version of draw2prompt.",
      nextAction: "Update draw2prompt to the latest version. Your settings file was left untouched.",
      retryMeaningful: false
    }
  }
};

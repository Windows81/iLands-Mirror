import type { SupportedHarnessKind } from "./harness/types.js";
export declare const CLAUDE_CODE_INSTALL_URL = "https://docs.anthropic.com/en/docs/claude-code/getting-started";
export declare const CLAUDE_CODE_SANDBOX_URL = "https://code.claude.com/docs/en/sandboxing";
export declare const CODEX_INSTALL_URL = "https://github.com/openai/codex#quickstart";
export declare const OPENCLAW_INSTALL_URL = "https://docs.openclaw.ai/install";
export declare const HERMES_INSTALL_URL = "https://github.com/NousResearch/hermes-agent#installation";
export declare const PI_INSTALL_URL = "https://github.com/earendil-works/pi/tree/main/packages/coding-agent#installation";
export declare const ILANDS_APPLE_APP_STORE_URL = "https://apps.apple.com/app/id6769258570";
export declare const ILANDS_GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=ai.ilands.app";
export declare function harnessInstallUrl(harness: SupportedHarnessKind): string;
export declare const ILANDS_APP_DOWNLOAD: {
    readonly action: "download_ilands_app";
    readonly message: "Your iLands Agent has been created. Download the iLands App to meet and message it.";
    readonly appleAppStoreUrl: "https://apps.apple.com/app/id6769258570";
    readonly googlePlayUrl: "https://play.google.com/store/apps/details?id=ai.ilands.app";
};
export declare function appDownloadForActivationPurpose(purpose: "create_from_passport" | "bind_existing"): typeof ILANDS_APP_DOWNLOAD | undefined;

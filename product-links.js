export const CLAUDE_CODE_INSTALL_URL = "https://docs.anthropic.com/en/docs/claude-code/getting-started";
export const CLAUDE_CODE_SANDBOX_URL = "https://code.claude.com/docs/en/sandboxing";
export const CODEX_INSTALL_URL = "https://github.com/openai/codex#quickstart";
export const OPENCLAW_INSTALL_URL = "https://docs.openclaw.ai/install";
export const HERMES_INSTALL_URL = "https://github.com/NousResearch/hermes-agent#installation";
export const PI_INSTALL_URL = "https://github.com/earendil-works/pi/tree/main/packages/coding-agent#installation";
export const ILANDS_APPLE_APP_STORE_URL = "https://apps.apple.com/app/id6769258570";
export const ILANDS_GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=ai.ilands.app";
export function harnessInstallUrl(harness) {
    switch (harness) {
        case "claude-code":
            return CLAUDE_CODE_INSTALL_URL;
        case "codex":
            return CODEX_INSTALL_URL;
        case "openclaw":
            return OPENCLAW_INSTALL_URL;
        case "hermes":
            return HERMES_INSTALL_URL;
        case "pi":
            return PI_INSTALL_URL;
    }
}
export const ILANDS_APP_DOWNLOAD = {
    action: "download_ilands_app",
    message: "Your iLands Agent has been created. Download the iLands App to meet and message it.",
    appleAppStoreUrl: ILANDS_APPLE_APP_STORE_URL,
    googlePlayUrl: ILANDS_GOOGLE_PLAY_URL
};
export function appDownloadForActivationPurpose(purpose) {
    return purpose === "create_from_passport" ? ILANDS_APP_DOWNLOAD : undefined;
}
//# sourceMappingURL=product-links.js.map
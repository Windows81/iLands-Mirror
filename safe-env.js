import { userInfo } from "node:os";
const SAFE_INHERITED_ENV_KEYS = [
    "PATH",
    "HOME",
    "HOMEDRIVE",
    "HOMEPATH",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "CODEX_HOME",
    "CLAUDE_CONFIG_DIR",
    "DISABLE_AUTOUPDATER",
    "OPENCLAW_HOME",
    "OPENCLAW_STATE_DIR",
    "OPENCLAW_CONFIG_PATH",
    "OPENCLAW_PROFILE",
    "HERMES_HOME",
    "PI_CODING_AGENT_DIR",
    "PI_CODING_AGENT_SESSION_DIR",
    "TMPDIR",
    "TMP",
    "TEMP",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "SystemRoot",
    "COMSPEC",
    "PATHEXT"
];
export function buildSafeProcessEnv(injectedEnv = {}, inheritedEnv = process.env) {
    const env = {};
    for (const key of SAFE_INHERITED_ENV_KEYS) {
        const value = inheritedEnv[key];
        if (typeof value === "string" && value.length > 0) {
            env[key] = value;
        }
    }
    const processEnv = {
        ...env,
        ...injectedEnv
    };
    if (process.platform === "darwin") {
        // Claude Code's macOS credential lookup needs the user identity even when
        // launched by a service without shell variables. Keep explicit values;
        // only a missing identity falls back to the current OS account.
        processEnv.USER ||= inheritedEnv.USER || userInfo().username;
        processEnv.LOGNAME ||= inheritedEnv.LOGNAME || processEnv.USER;
    }
    return processEnv;
}
//# sourceMappingURL=safe-env.js.map
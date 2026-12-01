import { runCapturedProcess } from "./captured-process.js";
import { HARNESS_RUNTIME_CATALOG } from "./harness/catalog.js";
import { harnessLoginCommand } from "./harness/preflight.js";
const NOTIFICATION_TIMEOUT_MS = 10_000;
const NOTIFICATION_MAX_OUTPUT_BYTES = 16 * 1024;
export async function showHarnessAuthRequiredNotification(input) {
    const platform = input.platform ?? process.platform;
    const invocation = harnessAuthNotificationInvocation(input.harness, platform);
    if (!invocation) {
        return { shown: false, reason: `system notifications are unsupported on ${platform}` };
    }
    let result;
    try {
        result = await (input.runProcess ?? runCapturedProcess)({
            ...invocation,
            env: input.env ?? process.env,
            timeoutMs: NOTIFICATION_TIMEOUT_MS,
            maxOutputBytes: NOTIFICATION_MAX_OUTPUT_BYTES
        });
    }
    catch (error) {
        return {
            shown: false,
            reason: error instanceof Error ? error.message : String(error)
        };
    }
    if (result.exitCode !== 0) {
        return {
            shown: false,
            reason: result.stderr.trim() || `notification command exited ${result.exitCode}`
        };
    }
    return { shown: true };
}
export function harnessAuthNotificationInvocation(harness, platform) {
    const name = HARNESS_RUNTIME_CATALOG[harness].displayName;
    const loginCommand = harnessLoginCommand(harness);
    const title = "iLands Runner needs attention";
    const body = `${name} needs you to sign in. Run \"${loginCommand}\", then restart iLands Runner.`;
    if (platform === "darwin") {
        return {
            command: "osascript",
            args: [
                "-e",
                "on run argv",
                "-e",
                "display notification (item 2 of argv) with title (item 1 of argv)",
                "-e",
                "end run",
                title,
                body
            ]
        };
    }
    if (platform === "win32") {
        const script = [
            "Add-Type -AssemblyName System.Windows.Forms",
            "Add-Type -AssemblyName System.Drawing",
            "$notification = New-Object System.Windows.Forms.NotifyIcon",
            "$notification.Icon = [System.Drawing.SystemIcons]::Information",
            "$notification.BalloonTipTitle = $args[0]",
            "$notification.BalloonTipText = $args[1]",
            "$notification.Visible = $true",
            "$notification.ShowBalloonTip(4000)",
            "Start-Sleep -Milliseconds 4500",
            "$notification.Dispose()"
        ].join("; ");
        return {
            command: "powershell.exe",
            args: [
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                script,
                title,
                body
            ]
        };
    }
    if (platform === "linux") {
        return {
            command: "notify-send",
            args: [title, body]
        };
    }
    return undefined;
}
//# sourceMappingURL=system-notification.js.map
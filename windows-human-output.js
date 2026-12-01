import { ILANDS_APP_DOWNLOAD } from "./product-links.js";
function textLine(value) {
    return value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
}
export function windowsRunnerCommand(executable, args) {
    return `& '${executable.replaceAll("'", "''")}' ${args}`;
}
export function humanOutputRequested(output, platform = process.platform) {
    if (output === undefined || output === "json")
        return false;
    if (output !== "human")
        throw new Error("--output must be json or human");
    if (platform !== "win32") {
        throw new Error("--output human is only supported for native Windows commands");
    }
    return true;
}
export function windowsReadyError(service, expectedVersion, activeVersion) {
    if (activeVersion !== expectedVersion) {
        return `The active Runner version does not match ${expectedVersion}. Check the installation in this Windows PowerShell, not in the Agent terminal.`;
    }
    if (service?.daemonVersion !== expectedVersion) {
        return `The background Runner has not started version ${expectedVersion}. Restart the service and check its status.`;
    }
    if (!service.installed || !service.loaded || service.process !== "running" || service.connection !== "connected") {
        return "Your Agent was created, but the background Runner is not connected yet. Check its status below; do not create another Passport.";
    }
    return undefined;
}
export function renderWindowsServiceStatus(service, version, executable) {
    const command = (args) => windowsRunnerCommand(executable, args);
    let state;
    let next;
    if (!service.installed || !service.loaded || service.process !== "running") {
        state = "Not running";
        next = service.installed
            ? command("service restart --output human")
            : command("service install --output human");
    }
    else if (service.connection === "auth_required") {
        state = "iLands authorization needs attention";
        next = "Ask for help with iLands authorization; do not create another Agent or revoke credentials as a repair.";
    }
    else if (service.connection === "harness_auth_required" && service.harness) {
        state = `${service.harness} needs login`;
        next = command(`harness login --harness ${service.harness}`);
    }
    else if (service.connection === "connected") {
        state = service.daemonVersion === version ? "Connected" : "Running a different version";
        if (service.daemonVersion !== version)
            next = command("service restart --output human");
    }
    else if (service.connection === "connecting" || service.connection === "disconnected") {
        state = "Reconnecting";
        next = "Keep this computer online. If it does not reconnect, check the recent logs.";
    }
    else {
        state = "Needs attention";
        next = command("service logs --lines 50 --output human");
    }
    return [
        `iLands Runner ${version}`,
        `Status: ${state}`,
        `Background version: ${service.daemonVersion ?? "not running"}`,
        ...(service.harness ? [`Harness: ${service.harness}`] : []),
        ...(next ? [`Next: ${next}`] : []),
    ].join("\n");
}
export function renderWindowsServiceLogs(logs) {
    const lines = [...logs.daemon, ...logs.stdout].map((line) => {
        try {
            const record = JSON.parse(line);
            if (record && typeof record === "object" && !Array.isArray(record)) {
                const entry = record;
                const message = entry.message ?? entry.msg ?? entry.event;
                return typeof message === "string" ? textLine(message) : "[Diagnostic event recorded]";
            }
            return "[Diagnostic event recorded]";
        }
        catch {
            return textLine(line);
        }
    });
    return lines.length ? `Recent Runner logs:\n${lines.join("\n")}` : "No Runner logs yet.";
}
/** Opt-in presenter for the human-run Windows bootstrap; never used by Agent JSON callers. */
export class WindowsOnboardingPresenter {
    version;
    executable;
    write;
    step = "Preparing Windows onboarding";
    constructor(version, executable, write = (line) => process.stdout.write(`${line}\n`)) {
        this.version = version;
        this.executable = executable;
        this.write = write;
    }
    progress(step) {
        this.step = step;
        this.write(`\n${step}`);
    }
    prepare(harness) {
        this.progress(`[2/5] Prepare ${harness === "codex" ? "Codex" : "Claude Code"}`);
        this.write("Checking the selected CLI and its login. Missing managed components may take a few minutes to download.");
    }
    login(harness) {
        this.write(harness === "codex"
            ? "Next: sign in to Codex on the OpenAI page. This is NOT iLands authorization."
            : "Next: sign in to Claude Code on its authentication page. This is NOT iLands authorization.");
        this.write("Complete that login in your browser. This PowerShell will continue automatically afterwards.");
    }
    harnessReady(harness) {
        this.write(`${harness === "codex" ? "Codex" : "Claude Code"} is ready and logged in.`);
    }
    authorize(activation) {
        this.progress("[3/5] Authorize iLands");
        this.write("Now sign in to iLands, review your Passport, and approve the connection. This is separate from your CLI login.");
        this.write(`Open this iLands page if your browser does not open: ${activation.verificationUrlComplete}`);
        this.write("Waiting for your iLands approval. Keep this PowerShell open; it will continue automatically.");
    }
    approved() {
        this.write("iLands authorization approved.");
        this.progress("[4/5] Connect your Agent and start the background Runner");
    }
    complete(service) {
        this.progress("[5/5] Windows onboarding completed");
        this.write(renderWindowsServiceStatus(service, this.version, this.executable));
        this.write("Your Agent is ready. Download the iLands App to meet and message it.");
        this.write(`App Store: ${ILANDS_APP_DOWNLOAD.appleAppStoreUrl}`);
        this.write(`Google Play: ${ILANDS_APP_DOWNLOAD.googlePlayUrl}`);
        this.write("Sign in with the SAME iLands account you just authorized.");
        this.write("You can close PowerShell. Runner continues in the background and starts when you sign in to Windows.");
        this.write("When this computer is asleep, shut down, or offline, messages wait until Runner reconnects.");
        this.write("Returning to the Agent conversation is optional; you do not need it to finish setup.");
        this.commands();
    }
    failure(error) {
        this.write(`\nNot completed: ${this.step}`);
        this.write(textLine(error instanceof Error ? error.message : String(error)));
        this.write("Use this ordinary Windows PowerShell for diagnosis, not an isolated Agent terminal. Preserve the original Passport and Runner data.");
        if (this.step.startsWith("[4/5]") || this.step.startsWith("[5/5]")) {
            this.commands();
        }
        else {
            this.write("Resolve the preparation or authorization error above before continuing the original setup. Service restart cannot repair an incomplete preparation or expired handoff.");
            this.write(`Help: ${windowsRunnerCommand(this.executable, "--help")}`);
        }
    }
    cleanupWarning() {
        this.write("Note: setup is complete, but temporary onboarding records could not be removed. Runner remains connected. Do not rerun the installation; you can continue to the App.");
    }
    commands() {
        this.write("\nUseful commands (run in ordinary Windows PowerShell):");
        for (const [label, args] of [
            ["Check status", "service status --output human"],
            ["Restart if needed", "service restart --output human"],
            ["Recent logs", "service logs --lines 50 --output human"],
            ["More help", "--help"],
        ]) {
            this.write(`${label}: ${windowsRunnerCommand(this.executable, args)}`);
        }
    }
}
//# sourceMappingURL=windows-human-output.js.map
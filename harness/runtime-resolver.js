import { installManagedRuntime, } from "../managed-runtime-install.js";
import { applyHarnessAuthEnvironment, captureHarnessAuthEnvironment, checkCommandAvailable, checkHarnessReady, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, } from "./preflight.js";
/**
 * Resolve one Harness source exactly once. An existing binding is immutable:
 * it is checked in place and never auto-switched between external/managed.
 * A new Claude/Codex binding prefers a compatible external CLI and downloads
 * the managed component only when that command is genuinely absent.
 */
export async function prepareHarnessRuntime(harness, binding, dependencies = {}) {
    const timeoutMs = dependencies.timeoutMs ?? DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS;
    const commandChecker = dependencies.commandChecker ?? checkCommandAvailable;
    const refreshExternalSelection = dependencies.refreshExternalSelection === true &&
        (binding?.runtimeSource ?? dependencies.preparedRuntime?.runtimeSource) ===
            "external";
    const pinned = refreshExternalSelection
        ? undefined
        : binding ?? dependencies.preparedRuntime;
    if (pinned) {
        if (pinned.harness !== harness) {
            throw new Error(`Requested harness ${harness} does not match the prepared ${pinned.harness} runtime`);
        }
        const environment = binding?.harnessEnvironment ?? dependencies.preparedRuntime?.environment;
        const pinnedCommand = binding?.harnessCommand ?? dependencies.preparedRuntime?.command;
        const pinnedVersion = binding?.harnessVersion ?? dependencies.preparedRuntime?.version;
        let readiness = await checkHarnessReady(harness, timeoutMs, commandChecker, {
            pinnedCommand,
            runtimeSource: pinned.runtimeSource,
            env: applyHarnessAuthEnvironment(environment, dependencies.env),
            platform: dependencies.platform,
            capabilities: "onboarding",
        });
        if (pinned.runtimeSource === "managed" &&
            readiness.failureReason === "not_found" &&
            (harness === "claude-code" || harness === "codex")) {
            const repaired = await (dependencies.installManaged ?? installManagedRuntime)(harness, dependencies);
            readiness = await checkHarnessReady(harness, timeoutMs, commandChecker, {
                pinnedCommand: repaired.command,
                runtimeSource: "managed",
                env: applyHarnessAuthEnvironment(repaired.environment, dependencies.env),
                platform: dependencies.platform,
                capabilities: "onboarding",
            });
            return {
                harness,
                runtimeSource: "managed",
                command: repaired.command,
                version: readiness.parsedVersion ?? repaired.version,
                environment: repaired.environment,
                readiness: withRunnerLoginCommand(readiness),
            };
        }
        return {
            harness,
            runtimeSource: pinned.runtimeSource,
            command: readiness.command,
            version: readiness.parsedVersion ?? pinnedVersion,
            environment,
            readiness: withRunnerLoginCommand(readiness),
        };
    }
    const external = await checkHarnessReady(harness, timeoutMs, commandChecker, {
        env: dependencies.env,
        platform: dependencies.platform,
        capabilities: "onboarding",
    });
    if (refreshExternalSelection ||
        external.ok ||
        external.failureReason !== "not_found") {
        return {
            harness,
            runtimeSource: "external",
            command: external.command,
            version: external.parsedVersion,
            environment: captureHarnessAuthEnvironment(dependencies.env, {
                harness,
                platform: dependencies.platform,
            }),
            readiness: withRunnerLoginCommand(external),
        };
    }
    if (harness !== "claude-code" && harness !== "codex") {
        return {
            harness,
            runtimeSource: "external",
            command: external.command,
            version: external.parsedVersion,
            environment: captureHarnessAuthEnvironment(dependencies.env, {
                harness,
                platform: dependencies.platform,
            }),
            readiness: external,
        };
    }
    const managed = await (dependencies.installManaged ?? installManagedRuntime)(harness, dependencies);
    const readiness = await checkHarnessReady(harness, timeoutMs, commandChecker, {
        pinnedCommand: managed.command,
        runtimeSource: "managed",
        env: applyHarnessAuthEnvironment(managed.environment, dependencies.env),
        platform: dependencies.platform,
        capabilities: "onboarding",
    });
    return {
        harness,
        runtimeSource: "managed",
        command: managed.command,
        version: readiness.parsedVersion ?? managed.version,
        environment: managed.environment,
        readiness: withRunnerLoginCommand(readiness),
    };
}
function withRunnerLoginCommand(readiness) {
    if (readiness.ok || (readiness.action !== "login" && readiness.action !== "configure")) {
        return readiness;
    }
    const loginCommand = `ilands-runner harness login --harness ${readiness.harness}`;
    return {
        ...readiness,
        loginCommand,
        remedy: loginCommand,
        message: `${readiness.harness} authentication is required; run ` +
            `\`${loginCommand}\` in an interactive terminal, then rerun ` +
            `\`${readiness.retryCommand}\``,
    };
}
//# sourceMappingURL=runtime-resolver.js.map
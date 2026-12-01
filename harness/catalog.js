import releaseContractValue from "./release-contract.json" with { type: "json" };
export const HARNESS_RELEASE_CONTRACT = releaseContractValue;
export const WINDOWS_EXTERNAL_RUNTIME_VERSIONS = HARNESS_RELEASE_CONTRACT.windowsExternalRuntimeVersions;
/**
 * Product-level Harness metadata. A Harness adapter may only advertise a
 * capability here after its protocol implementation and conformance tests
 * provide it; publication in agent.md remains a separate release gate.
 */
export const HARNESS_RUNTIME_CATALOG = {
    "claude-code": {
        displayName: "Claude Code",
        protocol: "claude-stream-json",
        capabilities: {
            streaming: true,
            steer: true,
            abort: true,
            sessionPersistence: false,
            healthProbe: true
        }
    },
    codex: {
        displayName: "Codex",
        protocol: "codex-app-server",
        capabilities: {
            streaming: true,
            steer: true,
            abort: true,
            sessionPersistence: false,
            healthProbe: true
        }
    },
    openclaw: {
        displayName: "OpenClaw",
        protocol: "openclaw-agent",
        capabilities: {
            streaming: false,
            steer: false,
            abort: true,
            // Runner gives each heartbeat a fresh OpenClaw session key. This keeps
            // iLands wakes out of the user's normal conversation history and avoids
            // resuming a completed cognition epoch on a later heartbeat.
            sessionPersistence: false,
            healthProbe: true
        }
    },
    hermes: {
        displayName: "Hermes",
        protocol: "hermes-acp",
        capabilities: {
            streaming: true,
            steer: false,
            abort: true,
            // Hermes ACP session ids are scoped to one ACP server process. Runner
            // starts a fresh ACP process per heartbeat, so cross-epoch load/resume
            // is deliberately not advertised.
            sessionPersistence: false,
            healthProbe: true
        }
    },
    pi: {
        displayName: "Pi",
        protocol: "pi-jsonl-rpc",
        capabilities: {
            streaming: true,
            steer: true,
            abort: true,
            // Runner invokes Pi with --no-session to preserve the existing fresh
            // cognition-epoch contract and avoid mutating the user's Pi sessions.
            sessionPersistence: false,
            healthProbe: true
        }
    }
};
export function isHarnessPublishedOnNativePlatform(harness, platform) {
    return contractsForNativePlatform(platform).some((contract) => contract.certifiedHarnesses.includes(harness));
}
export function isHarnessTargetedOnNativePlatform(harness, platform) {
    return contractsForNativePlatform(platform).some((contract) => contract.targetHarnesses.includes(harness));
}
export function isHarnessAdapterImplemented(harness) {
    return HARNESS_RELEASE_CONTRACT.adapterImplementedHarnesses.includes(harness);
}
export function hasManagedRuntimeOnNativePlatform(harness, platform) {
    const contracts = contractsForNativePlatform(platform);
    return (contracts.some((contract) => contract.targetHarnesses.includes(harness)) &&
        HARNESS_RELEASE_CONTRACT.managedRuntimeHarnesses.some((managedHarness) => managedHarness === harness));
}
function contractsForNativePlatform(platform) {
    const targetPrefix = `${platform}-`;
    return Object.entries(HARNESS_RELEASE_CONTRACT.targets)
        .filter(([target]) => target.startsWith(targetPrefix))
        .map(([, contract]) => contract);
}
//# sourceMappingURL=catalog.js.map
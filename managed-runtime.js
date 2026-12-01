export const MAX_MANAGED_RUNTIME_COMPONENT_BYTES = 400 * 1024 * 1024;
/**
 * Managed Harnesses are an on-demand fallback for onboarding and service
 * execution when an external Claude Code/Codex command is genuinely absent.
 * OpenClaw/Hermes/Pi are deliberately excluded because each already is the
 * user-owned runtime. Published components are selected only after strict
 * manifest validation.
 */
export function selectManagedRuntimeComponent(input) {
    if (input.harness !== "claude-code" && input.harness !== "codex") {
        throw new Error(`Managed runtime is not available for ${input.harness}`);
    }
    const catalog = recordValue(input.managedRuntimes);
    const harnessCatalog = recordValue(catalog?.[input.harness]);
    const component = parseManagedRuntimeComponent(harnessCatalog?.[input.platform]);
    if (!component)
        return undefined;
    if (component.harness !== input.harness || component.platform !== input.platform) {
        throw new Error("Managed runtime component identity does not match its manifest key");
    }
    return component;
}
export function parseManagedRuntimeComponent(value) {
    const component = recordValue(value);
    if (!component ||
        component.schemaVersion !== 1 ||
        (component.harness !== "claude-code" && component.harness !== "codex") ||
        !isManagedRuntimePlatform(component.platform) ||
        typeof component.version !== "string" ||
        !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(component.version) ||
        component.file !==
            `ilands-managed-runtime-${component.harness}-${component.version}-${component.platform}.tar.gz` ||
        component.key !==
            `managed-runtimes/${component.harness}/v${component.version}/${component.file}` ||
        typeof component.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(component.sha256) ||
        component.checksumFile !== `${component.file}.sha256` ||
        component.checksumKey !==
            `managed-runtimes/${component.harness}/v${component.version}/${component.file}.sha256` ||
        typeof component.size !== "number" ||
        !Number.isSafeInteger(component.size) ||
        component.size <= 0 ||
        component.size > MAX_MANAGED_RUNTIME_COMPONENT_BYTES ||
        typeof component.entrypoint !== "string" ||
        component.entrypoint !== managedEntrypoint(component.harness, component.platform)) {
        return undefined;
    }
    return component;
}
function managedEntrypoint(harness, platform) {
    const executable = harness === "codex" ? "codex" : "claude";
    return `bin/${executable}${platform === "win32-x64" ? ".exe" : ""}`;
}
function isManagedRuntimePlatform(value) {
    return (value === "darwin-arm64" ||
        value === "darwin-x64" ||
        value === "linux-arm64" ||
        value === "linux-x64" ||
        value === "win32-x64");
}
function recordValue(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
//# sourceMappingURL=managed-runtime.js.map
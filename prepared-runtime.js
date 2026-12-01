import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isHarnessAuthEnvironment } from "./config.js";
import { ensurePrivateDirectory, writePrivateFileAtomic } from "./private-files.js";
import { resolveRunnerHome } from "./runner-home.js";
import { isAgentHarnessKind, } from "./types.js";
const PREPARED_RUNTIME_FILE = "prepared-runtime.json";
export function preparedRuntimePath(home = resolveRunnerHome()) {
    return join(home, PREPARED_RUNTIME_FILE);
}
export async function loadPreparedRuntime(home = resolveRunnerHome()) {
    const path = preparedRuntimePath(home);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        if (!isPreparedRuntimeSelection(parsed)) {
            throw new Error(`Invalid prepared Harness runtime selection at ${path}`);
        }
        return parsed;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
}
export async function savePreparedRuntime(runtime, home = resolveRunnerHome(), nowIso = new Date().toISOString()) {
    const prepared = {
        schemaVersion: 1,
        ...runtime,
        preparedAt: nowIso,
    };
    if (!isPreparedRuntimeSelection(prepared)) {
        throw new Error("Refusing to persist an invalid prepared Harness runtime selection");
    }
    await ensurePrivateDirectory(home);
    await writePrivateFileAtomic(preparedRuntimePath(home), `${JSON.stringify(prepared, null, 2)}\n`);
    return prepared;
}
export async function clearPreparedRuntime(home = resolveRunnerHome()) {
    try {
        await unlink(preparedRuntimePath(home));
    }
    catch (error) {
        if (!(isNodeError(error) && error.code === "ENOENT"))
            throw error;
    }
}
function isPreparedRuntimeSelection(value) {
    if (!isRecord(value))
        return false;
    if (value.schemaVersion !== 1 ||
        !isAgentHarnessKind(value.harness) ||
        (value.runtimeSource !== "external" && value.runtimeSource !== "managed") ||
        typeof value.command !== "string" ||
        value.command.length === 0 ||
        (value.version !== undefined &&
            (typeof value.version !== "string" || value.version.length === 0)) ||
        (value.environment !== undefined &&
            !isHarnessAuthEnvironment(value.environment)) ||
        typeof value.preparedAt !== "string" ||
        value.preparedAt.length === 0) {
        return false;
    }
    return !(value.runtimeSource === "managed" &&
        value.harness !== "claude-code" &&
        value.harness !== "codex");
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=prepared-runtime.js.map
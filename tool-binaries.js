import { existsSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
const MODULE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const SCRIPT_EXTENSIONS = new Set([".mjs", ".cjs", ".js"]);
export function toolInvocationFor(kind, env = process.env, moduleDirectory = MODULE_DIRECTORY) {
    const resolved = toolBinaryFor(kind, env, moduleDirectory);
    if (SCRIPT_EXTENSIONS.has(extname(resolved).toLowerCase())) {
        return { command: process.execPath, argsPrefix: [resolved] };
    }
    return { command: resolved, argsPrefix: [] };
}
export function toolBinaryFor(kind, env = process.env, moduleDirectory = MODULE_DIRECTORY) {
    if (kind === "dl") {
        return (env.ILANDS_RUNNER_DL_BIN?.trim() ||
            bundledToolBinary(kind, moduleDirectory) ||
            piMonoToolBinary(kind, env.ILANDS_RUNNER_PI_MONO_ROOT) ||
            "dl");
    }
    return (env.ILANDS_RUNNER_ILANDS_BIN?.trim() ||
        bundledToolBinary(kind, moduleDirectory) ||
        piMonoToolBinary(kind, env.ILANDS_RUNNER_PI_MONO_ROOT) ||
        "ilands");
}
function bundledToolBinary(kind, moduleDirectory) {
    const candidate = join(moduleDirectory, "vendor", "pawlogic-dl", kind === "dl" ? "dl.mjs" : "ilands.mjs");
    return existsSync(candidate) ? candidate : undefined;
}
function piMonoToolBinary(kind, piMonoRoot) {
    const root = piMonoRoot?.trim();
    if (!root) {
        return undefined;
    }
    const candidates = kind === "dl"
        ? [
            join(root, "packages", "dl", "dist", "bundle", "dl.mjs"),
            join(root, "packages", "dl", "dist", "index.js")
        ]
        : [
            join(root, "packages", "dl", "dist", "bundle", "ilands.mjs"),
            join(root, "packages", "dl", "dist", "ilands.js")
        ];
    return candidates.find((candidate) => existsSync(candidate));
}
//# sourceMappingURL=tool-binaries.js.map
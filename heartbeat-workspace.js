import { createHash } from "node:crypto";
import { access, cp, lstat, readFile, readdir, readlink, rm, symlink } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { ensurePrivateDirectory, writePrivateExecutable, writePrivateFile } from "./private-files.js";
const SKILL_BUNDLE_MANIFEST = ".ilands-runner-skill-bundle.json";
export async function prepareHeartbeatWorkspace(workspacePath) {
    const runtimeBinPath = join(workspacePath, "bin");
    const skillsPath = join(workspacePath, "skills");
    await ensurePrivateDirectory(runtimeBinPath);
    if (process.platform !== "win32") {
        await writeRunnerShim(join(runtimeBinPath, "ilands"), "ilands");
        await writeRunnerShim(join(runtimeBinPath, "dl"), "dl");
    }
    await materializeHeartbeatSkillBundle(skillsPath);
    await ensureSkillDiscoveryLink(workspacePath, join(".agents", "skills"), skillsPath);
    await ensureSkillDiscoveryLink(workspacePath, join(".claude", "skills"), skillsPath);
    return { runtimeBinPath, skillsPath };
}
async function writeRunnerShim(path, lane) {
    await writePrivateExecutable(path, `#!/bin/sh\nexec "\${ILANDS_RUNNER_EXECUTABLE:-ilands-runner}" ${lane} --agent-id "\${ILANDS_AGENT_ID:?missing ILANDS_AGENT_ID}" --run-id "\${ILANDS_RUN_ID:?missing ILANDS_RUN_ID}" -- "$@"\n`);
}
export async function materializeHeartbeatSkillBundle(targetPath) {
    const sourcePath = await resolveSkillBundlePath();
    const sourceManifest = await loadOrBuildManifest(sourcePath);
    const targetManifest = await readManifest(join(targetPath, SKILL_BUNDLE_MANIFEST));
    if (targetManifest?.digest === sourceManifest.digest) {
        return join(targetPath, SKILL_BUNDLE_MANIFEST);
    }
    await rm(targetPath, { recursive: true, force: true });
    await cp(sourcePath, targetPath, { recursive: true, force: true });
    await writePrivateFile(join(targetPath, SKILL_BUNDLE_MANIFEST), `${JSON.stringify(sourceManifest, null, 2)}\n`);
    return join(targetPath, SKILL_BUNDLE_MANIFEST);
}
async function resolveSkillBundlePath() {
    const candidates = [
        fileURLToPath(new URL("./vendor/ilands-skills", import.meta.url)),
        fileURLToPath(new URL("../../../skills", import.meta.url))
    ];
    for (const candidate of candidates) {
        try {
            await access(candidate);
            return candidate;
        }
        catch {
            // Try the source-tree fallback when running tests or the unbundled CLI.
        }
    }
    throw new Error("Bundled iLands heartbeat skills are unavailable");
}
async function loadOrBuildManifest(sourcePath) {
    const bundled = await readManifest(join(sourcePath, SKILL_BUNDLE_MANIFEST));
    if (bundled) {
        return bundled;
    }
    const files = await listFiles(sourcePath);
    const hash = createHash("sha256");
    for (const path of files) {
        hash.update(relative(sourcePath, path));
        hash.update("\0");
        hash.update(await readFile(path));
        hash.update("\0");
    }
    return {
        schemaVersion: 1,
        digest: `sha256:${hash.digest("hex")}`,
        fileCount: files.length
    };
}
async function listFiles(root) {
    const entries = await readdir(root, { withFileTypes: true });
    const files = [];
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
        if (entry.name === SKILL_BUNDLE_MANIFEST)
            continue;
        const path = join(root, entry.name);
        if (entry.isDirectory()) {
            files.push(...(await listFiles(path)));
        }
        else if (entry.isFile()) {
            files.push(path);
        }
    }
    return files;
}
async function readManifest(path) {
    try {
        const value = JSON.parse(await readFile(path, "utf8"));
        if (value !== null &&
            typeof value === "object" &&
            !Array.isArray(value) &&
            value.schemaVersion === 1 &&
            typeof value.digest === "string" &&
            typeof value.fileCount === "number") {
            return value;
        }
    }
    catch {
        return undefined;
    }
    return undefined;
}
async function ensureSkillDiscoveryLink(workspacePath, linkRelativePath, targetPath) {
    const linkPath = join(workspacePath, linkRelativePath);
    await ensurePrivateDirectory(dirname(linkPath));
    // Windows: symlinks require Developer Mode; junctions do not, but they only
    // accept absolute targets. POSIX keeps relative symlinks so the workspace
    // stays relocatable.
    const isWindows = process.platform === "win32";
    const linkType = isWindows ? "junction" : "dir";
    const expectedTarget = isWindows ? targetPath : relative(dirname(linkPath), targetPath);
    try {
        const existing = await lstat(linkPath);
        if (existing.isSymbolicLink() &&
            normalizeLinkTarget(await readlink(linkPath)) === normalizeLinkTarget(expectedTarget)) {
            return;
        }
        await rm(linkPath, { recursive: true, force: true });
    }
    catch {
        // Missing links are created below.
    }
    await symlink(expectedTarget, linkPath, linkType);
}
function normalizeLinkTarget(target) {
    // Windows junction targets read back with the NT namespace prefix.
    return target.startsWith("\\\\?\\") ? target.slice(4) : target;
}
//# sourceMappingURL=heartbeat-workspace.js.map
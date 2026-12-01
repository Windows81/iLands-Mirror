import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { chmod, cp, lstat, mkdir, open, readFile, realpath, rename, rm, } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { RUNNER_VERSION } from "./config.js";
import { parseManagedRuntimeComponent, selectManagedRuntimeComponent, MAX_MANAGED_RUNTIME_COMPONENT_BYTES, } from "./managed-runtime.js";
import { runnerInstallRoot, runnerPlatformKey } from "./platform.js";
import { ensurePrivateDirectory, writePrivateFile, writePrivateFileAtomic } from "./private-files.js";
import { resolveRunnerHome } from "./runner-home.js";
const execFileAsync = promisify(execFile);
const MAX_MANIFEST_BYTES = 128 * 1024;
const COMPONENT_RECORD = "component.json";
export async function installManagedRuntime(harness, dependencies = {}) {
    const env = dependencies.env ?? process.env;
    const platform = dependencies.platform ?? process.platform;
    const arch = dependencies.arch ?? process.arch;
    const platformKey = runnerPlatformKey(platform, arch);
    const runnerVersion = dependencies.runnerVersion ?? RUNNER_VERSION;
    const manifest = dependencies.manifest ?? (await fetchCanonicalManifest(dependencies));
    if (manifest.version !== runnerVersion) {
        throw new Error(`Managed runtime catalog is for Runner ${manifest.version}, but this Runner is ${runnerVersion}; update Runner before preparing the Harness`);
    }
    const component = selectManagedRuntimeComponent({
        managedRuntimes: manifest.managedRuntimes,
        harness,
        platform: platformKey,
    });
    if (!component) {
        throw new Error(`Managed runtime is not published for ${harness}/${platformKey}`);
    }
    const userHome = dependencies.userHome ?? homedir();
    const runnerHome = dependencies.runnerHome ?? resolveRunnerHome(env);
    const managedRoot = join(runnerInstallRoot(env, userHome, platform), "managed-runtimes");
    const releaseRoot = join(managedRoot, harness, component.version, platformKey);
    // Keep generations outside the platform directory removed by pre-fix installers.
    const generationBase = join(managedRoot, harness, component.version, "generations", platformKey);
    const selectedRoot = await installedGeneration(generationBase, component);
    const command = join(selectedRoot ?? releaseRoot, ...component.entrypoint.split("/"));
    const environment = await managedAuthEnvironment(harness, runnerHome);
    if (selectedRoot) {
        return prepared(harness, platformKey, command, environment, component);
    }
    await ensurePrivateDirectory(managedRoot);
    const workRoot = join(managedRoot, `.install-${process.pid}-${randomUUID()}`);
    const archivePath = join(workRoot, component.file);
    const extractRoot = join(workRoot, "extract");
    const releaseName = component.file.slice(0, -".tar.gz".length);
    const generation = randomUUID();
    const generationRoot = join(generationBase, generation);
    try {
        await mkdir(extractRoot, { recursive: true, mode: 0o700 });
        const extractedRoot = join(extractRoot, releaseName);
        let adopted = false;
        if (await installedComponentMatches(releaseRoot, command, component)) {
            try {
                await cp(releaseRoot, extractedRoot, { recursive: true, errorOnExist: true, force: false });
                adopted = await installedComponentMatches(extractedRoot, join(extractedRoot, ...component.entrypoint.split("/")), component);
            }
            catch (error) {
                if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
                    throw error;
            }
            if (!adopted)
                await rm(extractedRoot, { recursive: true, force: true });
        }
        if (!adopted) {
            await downloadComponent(component, archivePath, dependencies);
            await extractComponent(archivePath, extractRoot, releaseName);
        }
        const extractedCommand = join(extractedRoot, ...component.entrypoint.split("/"));
        await validateEntrypoint(extractedRoot, extractedCommand);
        if (platform !== "win32")
            await chmod(extractedCommand, 0o700);
        const record = {
            schemaVersion: 1,
            component,
            entrypointSha256: await sha256File(extractedCommand),
        };
        await writePrivateFile(join(extractedRoot, COMPONENT_RECORD), `${JSON.stringify(record, null, 2)}\n`);
        await mkdir(dirname(generationRoot), { recursive: true, mode: 0o700 });
        // Never remove/replace a published generation or a legacy entrypoint. Running
        // processes and concurrent callers retain valid immutable command paths.
        await rename(extractedRoot, generationRoot);
        await validateEntrypoint(generationRoot, join(generationRoot, ...component.entrypoint.split("/")));
        await writePrivateFileAtomic(join(generationBase, "active-component.json"), `${JSON.stringify({ schemaVersion: 1, generation })}\n`);
    }
    finally {
        await rm(workRoot, { recursive: true, force: true });
    }
    const installedCommand = join(generationRoot, ...component.entrypoint.split("/"));
    await validateEntrypoint(generationRoot, installedCommand);
    return prepared(harness, platformKey, installedCommand, environment, component);
}
async function installedGeneration(releaseRoot, component) {
    let pointer;
    try {
        pointer = recordValue(JSON.parse(await readFile(join(releaseRoot, "active-component.json"), "utf8")));
    }
    catch (error) {
        if (!(error instanceof SyntaxError) && !(error instanceof Error && "code" in error && error.code === "ENOENT"))
            throw error;
        return undefined;
    }
    if (pointer?.schemaVersion !== 1 || typeof pointer.generation !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(pointer.generation))
        return undefined;
    const root = join(releaseRoot, pointer.generation);
    return await installedComponentMatches(root, join(root, ...component.entrypoint.split("/")), component) ? root : undefined;
}
function prepared(harness, platform, command, environment, component) {
    return {
        runtimeSource: "managed",
        harness,
        platform,
        version: component.version,
        command,
        environment,
        component,
    };
}
async function fetchCanonicalManifest(dependencies) {
    const response = await (dependencies.fetchImpl ?? fetch)(`${downloadBaseUrl(dependencies.env)}/releases/latest/manifest.json`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
        throw new Error(`Managed runtime manifest request failed: ${response.status} ${response.statusText}`);
    }
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_MANIFEST_BYTES) {
        throw new Error("Managed runtime manifest is too large");
    }
    let value;
    try {
        value = JSON.parse(text);
    }
    catch {
        throw new Error("Managed runtime manifest is not valid JSON");
    }
    const manifest = recordValue(value);
    if (!manifest ||
        manifest.schemaVersion !== undefined ||
        manifest.channel !== undefined ||
        typeof manifest.version !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
        !recordValue(manifest.artifacts) ||
        !recordValue(manifest.managedRuntimes)) {
        throw new Error("Managed runtime canonical manifest is invalid");
    }
    return {
        version: manifest.version,
        managedRuntimes: manifest.managedRuntimes,
    };
}
async function managedAuthEnvironment(harness, runnerHome) {
    const authRoot = join(runnerHome, "managed-harness-auth", harness);
    await ensurePrivateDirectory(authRoot);
    return harness === "codex"
        ? { CODEX_HOME: authRoot }
        : { CLAUDE_CONFIG_DIR: authRoot, DISABLE_AUTOUPDATER: "1" };
}
async function installedComponentMatches(releaseRoot, command, component) {
    try {
        const record = parseInstalledComponentRecord(JSON.parse(await readFile(join(releaseRoot, COMPONENT_RECORD), "utf8")));
        if (!record ||
            JSON.stringify(record.component) !== JSON.stringify(component)) {
            return false;
        }
        await validateEntrypoint(releaseRoot, command);
        return (await sha256File(command)) === record.entrypointSha256;
    }
    catch {
        return false;
    }
}
function parseInstalledComponentRecord(value) {
    const record = recordValue(value);
    const component = parseManagedRuntimeComponent(record?.component);
    if (!record ||
        record.schemaVersion !== 1 ||
        !component ||
        typeof record.entrypointSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(record.entrypointSha256)) {
        return undefined;
    }
    return {
        schemaVersion: 1,
        component,
        entrypointSha256: record.entrypointSha256,
    };
}
async function sha256File(path) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) {
        hash.update(chunk);
    }
    return hash.digest("hex");
}
async function downloadComponent(component, archivePath, dependencies) {
    const response = await (dependencies.fetchImpl ?? fetch)(`${downloadBaseUrl(dependencies.env)}/${component.key}`, { signal: AbortSignal.timeout(20 * 60 * 1000) });
    if (!response.ok || !response.body) {
        throw new Error(`Managed runtime download failed: ${response.status} ${response.statusText}`);
    }
    const file = await open(archivePath, "wx", 0o600);
    const hash = createHash("sha256");
    let size = 0;
    try {
        const reader = response.body.getReader();
        while (true) {
            const chunk = await reader.read();
            if (chunk.done)
                break;
            const buffer = Buffer.from(chunk.value);
            size += buffer.length;
            if (size > component.size ||
                size > MAX_MANAGED_RUNTIME_COMPONENT_BYTES) {
                throw new Error("Managed runtime archive exceeds the manifest size");
            }
            hash.update(buffer);
            let offset = 0;
            while (offset < buffer.length) {
                const result = await file.write(buffer, offset, buffer.length - offset);
                if (result.bytesWritten <= 0) {
                    throw new Error("Managed runtime archive write made no progress");
                }
                offset += result.bytesWritten;
            }
        }
    }
    finally {
        await file.close();
    }
    if (size !== component.size) {
        throw new Error(`Managed runtime archive size mismatch: expected ${component.size}, got ${size}`);
    }
    if (hash.digest("hex") !== component.sha256) {
        throw new Error("Managed runtime archive checksum mismatch");
    }
}
async function extractComponent(archivePath, extractRoot, expectedRoot) {
    const cwd = dirname(archivePath);
    const archive = basename(archivePath);
    const listed = await execFileAsync("tar", ["-tzf", archive], {
        cwd,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
    });
    const entries = listed.stdout
        .split("\n")
        .map((entry) => (entry.endsWith("\r") ? entry.slice(0, -1) : entry))
        .filter(Boolean);
    if (entries.length === 0)
        throw new Error("Managed runtime archive is empty");
    for (const entry of entries) {
        if (!safeArchiveEntry(entry, expectedRoot)) {
            throw new Error(`Managed runtime archive contains an unsafe path: ${entry}`);
        }
    }
    const verbose = await execFileAsync("tar", ["-tvzf", archive], {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    for (const line of verbose.stdout.split("\n")) {
        if (line[0] === "l" || line[0] === "h") {
            throw new Error("Managed runtime archive cannot contain links");
        }
    }
    await execFileAsync("tar", ["-xzf", archive, "-C", relative(cwd, extractRoot)], { cwd });
}
function safeArchiveEntry(entry, expectedRoot) {
    if (entry.startsWith("/") || entry.includes("\\") || entry.includes(":")) {
        return false;
    }
    const parts = entry.replace(/\/$/, "").split("/");
    const windowsDeviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
    return (parts[0] === expectedRoot &&
        parts.every((part) => part.length > 0 &&
            part !== "." &&
            part !== ".." &&
            !part.startsWith("._") &&
            !/[. ]$/.test(part) &&
            !windowsDeviceName.test(part)));
}
async function validateEntrypoint(releaseRoot, command) {
    const canonicalRoot = await realpath(releaseRoot);
    const canonicalCommand = await realpath(command);
    const relation = relative(canonicalRoot, canonicalCommand);
    if (!relation || relation === ".." || relation.startsWith(`..${sep}`)) {
        throw new Error("Managed runtime entrypoint escapes its release directory");
    }
    const info = await lstat(canonicalCommand);
    if (!info.isFile() || info.isSymbolicLink() || info.size <= 0) {
        throw new Error("Managed runtime entrypoint is invalid");
    }
}
function downloadBaseUrl(env = process.env) {
    const raw = env.ILANDS_RUNNER_DOWNLOAD_BASE_URL?.trim() ||
        "https://ilands.ai/runner";
    const url = new URL(raw);
    const local = url.hostname === "localhost" ||
        url.hostname === "127.0.0.1" ||
        url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
        throw new Error("Managed runtime download base URL must use HTTPS outside localhost");
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new Error("Managed runtime download base URL cannot include credentials, query, or fragment");
    }
    return raw.replace(/\/+$/, "");
}
function recordValue(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
//# sourceMappingURL=managed-runtime-install.js.map
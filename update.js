import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { access, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, symlink, unlink, } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { RUNNER_VERSION, loadRunnerConfig, parseRuntimeBinding, resolveRunnerHome, saveRunnerConfig, upsertRuntimeBinding, } from "./config.js";
import { installManagedRuntime } from "./managed-runtime-install.js";
import { runnerPlatformKey, runnerInstallRoot, resolveSpawnInvocation, SUPPORTED_PLATFORM_KEYS, windowsInstallRoot, } from "./platform.js";
import { ensurePrivateDirectory, writePrivateFile, writePrivateFileAtomic, } from "./private-files.js";
import { AGENT_HARNESS_KINDS, } from "./types.js";
const execFileAsync = promisify(execFile);
export const DEFAULT_UPDATE_BASE_URL = "https://ilands.ai/runner";
const UPDATE_SETTINGS_FILE = "update-settings.json";
const UPDATE_STATE_FILE = "update-state.json";
const UPDATE_LOCK_FILE = "update.lock";
const ACTIVE_RELEASE_FILE = "active-release.json";
const UPDATE_LOCK_STALE_MS = 30 * 60 * 1000;
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
export function parseReleaseManifest(value, platformKey = "darwin-arm64") {
    if (!isRecord(value))
        return null;
    if (value.schemaVersion === undefined && isRecord(value.artifacts)) {
        const artifactKeys = Object.keys(value.artifacts);
        if (value.channel !== undefined ||
            !isRecord(value.managedRuntimes) ||
            artifactKeys.length !== SUPPORTED_PLATFORM_KEYS.length ||
            artifactKeys.some((key) => !SUPPORTED_PLATFORM_KEYS.includes(key))) {
            return null;
        }
        return normalizeManifest(value, value.artifacts[platformKey], platformKey, "canonical");
    }
    if (value.schemaVersion === 1) {
        if (platformKey !== "darwin-arm64")
            return null;
        if (value.platform !== "darwin" || value.arch !== "arm64")
            return null;
        return normalizeManifest(value, value.artifact, platformKey, "legacy-v1");
    }
    if (value.schemaVersion === 2) {
        if (!isRecord(value.artifacts))
            return null;
        return normalizeManifest(value, value.artifacts[platformKey], platformKey, "legacy-v2");
    }
    return null;
}
function normalizeManifest(value, artifactValue, platformKey, sourceFormat) {
    if (!isRecord(artifactValue))
        return null;
    const artifact = artifactValue;
    const version = typeof value.version === "string" ? value.version : "";
    const expectedFile = isSemver(version)
        ? `ilands-runner-${version}-${platformKey}.tar.gz`
        : "";
    const expectedKeyRoot = sourceFormat === "canonical"
        ? `downloads/v${version}`
        : `releases/${version}`;
    if (!isSemver(version) ||
        (sourceFormat !== "canonical" && value.channel !== "preview") ||
        typeof value.publishedAt !== "string" ||
        artifact.file !== expectedFile ||
        artifact.key !== `${expectedKeyRoot}/${expectedFile}` ||
        typeof artifact.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(artifact.sha256) ||
        artifact.checksumFile !== `${expectedFile}.sha256` ||
        artifact.checksumKey !== `${expectedKeyRoot}/${expectedFile}.sha256` ||
        typeof artifact.size !== "number" ||
        !Number.isSafeInteger(artifact.size) ||
        artifact.size <= 0 ||
        artifact.size > MAX_ARCHIVE_BYTES ||
        !validSupportedHarnesses(artifact.supportedHarnesses, platformKey, sourceFormat) ||
        !validOptionalWindowsHostContract(artifact, platformKey)) {
        return null;
    }
    return {
        sourceFormat,
        version,
        platformKey,
        publishedAt: value.publishedAt,
        artifact: {
            file: artifact.file,
            key: artifact.key,
            sha256: artifact.sha256,
            checksumFile: artifact.checksumFile,
            checksumKey: artifact.checksumKey,
            size: artifact.size,
            ...(Array.isArray(artifact.supportedHarnesses)
                ? { supportedHarnesses: artifact.supportedHarnesses }
                : {}),
            ...(typeof artifact.hostProtocol === "number" &&
                typeof artifact.minHostProtocol === "number" &&
                artifact.hostFile === "host/ilands-runner.exe"
                ? {
                    hostProtocol: artifact.hostProtocol,
                    minHostProtocol: artifact.minHostProtocol,
                    hostFile: artifact.hostFile,
                }
                : {}),
        },
        ...(sourceFormat === "canonical"
            ? { managedRuntimes: value.managedRuntimes }
            : {}),
    };
}
function validOptionalWindowsHostContract(artifact, platformKey) {
    const hasAnyField = artifact.hostProtocol !== undefined ||
        artifact.minHostProtocol !== undefined ||
        artifact.hostFile !== undefined;
    if (!hasAnyField)
        return true;
    return (platformKey === "win32-x64" &&
        typeof artifact.hostProtocol === "number" &&
        Number.isSafeInteger(artifact.hostProtocol) &&
        artifact.hostProtocol > 0 &&
        typeof artifact.minHostProtocol === "number" &&
        Number.isSafeInteger(artifact.minHostProtocol) &&
        artifact.minHostProtocol > 0 &&
        artifact.minHostProtocol <= artifact.hostProtocol &&
        artifact.hostFile === "host/ilands-runner.exe");
}
function validSupportedHarnesses(value, platformKey, sourceFormat) {
    if (value === undefined)
        return sourceFormat !== "canonical";
    const structurallyValid = Array.isArray(value) &&
        value.length > 0 &&
        new Set(value).size === value.length &&
        value.every((harness) => typeof harness === "string" &&
            /^[a-z0-9][a-z0-9-]{0,63}$/.test(harness));
    if (!structurallyValid)
        return false;
    if (sourceFormat !== "canonical")
        return true;
    const expected = platformKey === "win32-x64"
        ? ["claude-code", "codex"]
        : AGENT_HARNESS_KINDS;
    return expected.every((harness) => value.includes(harness));
}
export function compareSemver(left, right) {
    if (!isSemver(left) || !isSemver(right)) {
        throw new Error("Runner update versions must use x.y.z semver");
    }
    const leftParts = left.split(".").map(Number);
    const rightParts = right.split(".").map(Number);
    for (let index = 0; index < 3; index += 1) {
        const delta = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
        if (delta !== 0)
            return delta;
    }
    return 0;
}
export async function loadUpdateSettings(dependencies = {}) {
    const paths = updatePaths(dependencies);
    try {
        const value = JSON.parse(await readFile(paths.settingsPath, "utf8"));
        return isUpdateSettings(value) ? value : defaultUpdateSettings();
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return defaultUpdateSettings();
        throw error;
    }
}
export async function setAutoUpdate(autoUpdate, dependencies = {}) {
    const paths = updatePaths(dependencies);
    const settings = { schemaVersion: 1, autoUpdate };
    await ensurePrivateDirectory(dirname(paths.settingsPath));
    await writePrivateFile(paths.settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
    return settings;
}
async function fetchManifest(dependencies, manifestPath, platformKey, options) {
    const response = await (dependencies.fetchImpl ?? fetch)(`${updateBaseUrl(dependencies.env)}/${manifestPath}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
        if (options.optional && response.status === 404)
            return null;
        throw new Error(`Runner update manifest request failed: ${response.status} ${response.statusText}`);
    }
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_MANIFEST_BYTES) {
        throw new Error("Runner update manifest is too large");
    }
    const manifestText = await response.text();
    if (Buffer.byteLength(manifestText, "utf8") > MAX_MANIFEST_BYTES) {
        throw new Error("Runner update manifest is too large");
    }
    let manifestValue;
    try {
        manifestValue = JSON.parse(manifestText);
    }
    catch {
        throw new Error("Runner update manifest is not valid JSON");
    }
    const manifest = parseReleaseManifest(manifestValue, platformKey);
    if (!manifest || manifest.sourceFormat !== options.expectedSourceFormat) {
        if (options.invalidIsError || !options.optional) {
            throw new Error(`Runner ${options.expectedSourceFormat} update manifest is invalid`);
        }
        return null;
    }
    return manifest;
}
export async function checkForUpdate(dependencies = {}) {
    const currentVersion = dependencies.runnerVersion ?? RUNNER_VERSION;
    const platform = dependencies.platform ?? process.platform;
    const arch = dependencies.arch ?? process.arch;
    const platformKey = runnerPlatformKey(platform, arch);
    // Prefer the only canonical release source. The old v2/v1 URLs are
    // compatibility projections for installed clients, never release channels.
    const canonical = await fetchManifest(dependencies, "releases/latest/manifest.json", platformKey, {
        optional: true,
        expectedSourceFormat: "canonical",
        invalidIsError: true
    });
    const legacyV2 = canonical
        ? null
        : await fetchManifest(dependencies, "downloads/latest/manifest-v2.json", platformKey, {
            optional: platformKey === "darwin-arm64",
            expectedSourceFormat: "legacy-v2"
        });
    const manifest = canonical ?? legacyV2 ??
        (await fetchManifest(dependencies, "downloads/latest/manifest.json", platformKey, {
            optional: false,
            expectedSourceFormat: "legacy-v1"
        }));
    if (!manifest)
        throw new Error("Runner update manifest is invalid");
    const managedInstall = await isManagedInstall(currentVersion, dependencies);
    return {
        currentVersion,
        latestVersion: manifest.version,
        available: compareSemver(manifest.version, currentVersion) > 0,
        managedInstall,
        manifest,
    };
}
export async function applyUpdate(dependencies = {}) {
    const check = await checkForUpdate(dependencies);
    if (!check.available)
        return { ...check, activated: false };
    if (!check.managedInstall) {
        const installer = (dependencies.platform ?? process.platform) === "win32"
            ? "https://ilands.ai/runner/install.ps1"
            : "https://ilands.ai/runner/install.sh";
        throw new Error(`Automatic update requires a Runner installed by the ${installer} managed layout`);
    }
    const previousState = await loadUpdateState(dependencies);
    if (!dependencies.allowFailedVersionRetry &&
        previousState?.toVersion === check.latestVersion &&
        (previousState.status === "rolled_back" || previousState.status === "failed")) {
        return { ...check, activated: false, blockedReason: "previously_failed" };
    }
    const paths = updatePaths(dependencies);
    if ((dependencies.platform ?? process.platform) === "win32" &&
        check.manifest.sourceFormat === "canonical") {
        await requireCompatibleWindowsHost(check.manifest.artifact, paths, dependencies);
    }
    const releasePath = join(paths.releasesRoot, check.latestVersion);
    const releaseName = `ilands-runner-${check.latestVersion}-${check.manifest.platformKey}`;
    const now = dependencies.now ?? (() => new Date());
    await ensurePrivateDirectory(paths.installRoot);
    return withUpdateLock(paths, now, async () => {
        const platform = dependencies.platform ?? process.platform;
        const previousTarget = await currentManagedReleaseTarget(paths, platform);
        const workRoot = await mkdtemp(join(paths.installRoot, ".update-"));
        try {
            const archivePath = join(workRoot, check.manifest.artifact.file);
            await downloadArchive(check.manifest, archivePath, dependencies);
            const extractRoot = join(workRoot, "extract");
            await mkdir(extractRoot, { recursive: true, mode: 0o700 });
            await extractArchive(archivePath, extractRoot, releaseName);
            const extractedRelease = join(extractRoot, releaseName);
            await validateReleaseDirectory(extractedRelease, check.latestVersion, dependencies.platform ?? process.platform, check.manifest.artifact);
            if (await pathExists(releasePath)) {
                await rm(releasePath, { recursive: true, force: true });
            }
            await rename(extractedRelease, releasePath);
            if (dependencies.canActivate && !dependencies.canActivate()) {
                return { ...check, activated: false };
            }
            const runnerHome = dependencies.runnerHome ?? resolveRunnerHome(dependencies.env);
            const config = await loadRunnerConfig(runnerHome);
            const previousRuntimeBinding = config.runtimeBinding;
            let updatedConfig = config;
            if (previousRuntimeBinding?.runtimeSource === "managed") {
                if (check.manifest.sourceFormat !== "canonical" ||
                    check.manifest.managedRuntimes === undefined ||
                    (previousRuntimeBinding.harness !== "claude-code" &&
                        previousRuntimeBinding.harness !== "codex")) {
                    throw new Error("A managed Harness binding requires the canonical update manifest");
                }
                const installed = await (dependencies.installManagedRuntimeImpl ?? installManagedRuntime)(previousRuntimeBinding.harness, {
                    env: dependencies.env,
                    fetchImpl: dependencies.fetchImpl,
                    platform: dependencies.platform,
                    arch: dependencies.arch,
                    userHome: dependencies.userHome,
                    runnerHome,
                    runnerVersion: check.latestVersion,
                    manifest: {
                        version: check.latestVersion,
                        managedRuntimes: check.manifest.managedRuntimes,
                    },
                });
                updatedConfig = upsertRuntimeBinding(config, {
                    agentId: previousRuntimeBinding.agentId,
                    harness: previousRuntimeBinding.harness,
                    runtimeSource: "managed",
                    harnessCommand: installed.command,
                    harnessVersion: installed.version,
                    harnessEnvironment: installed.environment,
                }, now().toISOString());
            }
            const state = {
                schemaVersion: 1,
                status: "pending",
                fromVersion: check.currentVersion,
                toVersion: check.latestVersion,
                previousTarget,
                newTarget: releasePath,
                attempts: 0,
                updatedAt: now().toISOString(),
                ...(previousRuntimeBinding?.runtimeSource === "managed"
                    ? {
                        previousRuntimeBinding,
                        newRuntimeBinding: updatedConfig.runtimeBinding,
                    }
                    : {}),
            };
            await saveUpdateState(state, dependencies);
            if (updatedConfig !== config) {
                await saveRunnerConfig(updatedConfig, runnerHome);
            }
            try {
                await activateManagedRelease(paths, releasePath, check.latestVersion, previousTarget, now, platform);
            }
            catch (error) {
                if (updatedConfig !== config) {
                    await saveRunnerConfig(config, runnerHome);
                }
                throw error;
            }
            return {
                ...check,
                activated: true,
                releasePath,
            };
        }
        finally {
            await rm(workRoot, { recursive: true, force: true });
        }
    });
}
async function requireCompatibleWindowsHost(artifact, paths, dependencies) {
    if (artifact.hostFile !== "host/ilands-runner.exe" ||
        artifact.hostProtocol === undefined ||
        artifact.minHostProtocol === undefined) {
        throw new Error("windows_host_update_required: the release has no native Windows Host contract; rerun the official installer");
    }
    let currentContract = dependencies.windowsHostContract;
    if (currentContract === undefined) {
        const executable = dependencies.env?.ILANDS_RUNNER_HOST_EXECUTABLE?.trim() || paths.binLink;
        try {
            const result = await execFileAsync(executable, ["__host", "version", "--json"], {
                encoding: "utf8",
                timeout: 15_000,
                maxBuffer: 1024 * 1024,
            });
            const value = JSON.parse(result.stdout);
            if (!isRecord(value) ||
                typeof value.hostProtocol !== "number" ||
                !Number.isSafeInteger(value.hostProtocol) ||
                value.hostProtocol <= 0 ||
                typeof value.minHostProtocol !== "number" ||
                !Number.isSafeInteger(value.minHostProtocol) ||
                value.minHostProtocol <= 0 ||
                value.minHostProtocol > value.hostProtocol ||
                !validSupportedHarnesses(value.supportedHarnesses, "win32-x64", "legacy-v2")) {
                throw new Error("invalid Host version response");
            }
            currentContract = {
                hostProtocol: value.hostProtocol,
                minHostProtocol: value.minHostProtocol,
                supportedHarnesses: value.supportedHarnesses,
            };
        }
        catch {
            throw new Error("windows_host_update_required: the stable native Windows Host is missing or invalid; rerun the official installer");
        }
    }
    const currentProtocol = currentContract.hostProtocol;
    const currentMinProtocol = currentContract.minHostProtocol;
    if (!Number.isSafeInteger(currentProtocol) ||
        currentProtocol <= 0 ||
        !Number.isSafeInteger(currentMinProtocol) ||
        currentMinProtocol <= 0 ||
        !validSupportedHarnesses(currentContract.supportedHarnesses, "win32-x64", "legacy-v2") ||
        currentProtocol < artifact.minHostProtocol ||
        currentMinProtocol > artifact.hostProtocol) {
        throw new Error(`windows_host_update_required: release requires Host protocol ${artifact.minHostProtocol}, current Host is ${currentProtocol}; rerun the official installer`);
    }
    if (artifact.supportedHarnesses?.some((harness) => !currentContract.supportedHarnesses.includes(harness))) {
        throw new Error("windows_host_update_required: the stable native Windows Host does not support the release Harness matrix; rerun the official installer");
    }
}
export async function loadUpdateState(dependencies = {}) {
    const path = updatePaths(dependencies).statePath;
    try {
        const value = JSON.parse(await readFile(path, "utf8"));
        return isUpdateState(value) ? value : undefined;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
}
export async function preparePendingDaemonUpdate(dependencies = {}) {
    const state = await loadUpdateState(dependencies);
    if (!state || state.status !== "pending")
        return { action: "none", ...(state ? { state } : {}) };
    const currentVersion = dependencies.runnerVersion ?? RUNNER_VERSION;
    if (currentVersion === state.fromVersion) {
        const rolledBack = await rollbackPendingUpdate("release activation did not start the target version", dependencies);
        return { action: "rolled_back", state: rolledBack };
    }
    if (currentVersion !== state.toVersion) {
        throw new Error(`Pending update expects ${state.toVersion}, but this Runner is ${currentVersion}`);
    }
    if (state.attempts >= 1) {
        const rolledBack = await rollbackPendingUpdate("updated daemon failed to become healthy", dependencies);
        return { action: "rolled_back", state: rolledBack };
    }
    const now = dependencies.now ?? (() => new Date());
    const starting = await saveUpdateState({
        ...state,
        attempts: state.attempts + 1,
        updatedAt: now().toISOString(),
    }, dependencies);
    return { action: "starting", state: starting };
}
export async function confirmPendingUpdateHealthy(dependencies = {}) {
    const state = await loadUpdateState(dependencies);
    const currentVersion = dependencies.runnerVersion ?? RUNNER_VERSION;
    if (!state || state.status !== "pending" || state.toVersion !== currentVersion) {
        return state;
    }
    const now = dependencies.now ?? (() => new Date());
    return saveUpdateState({
        ...state,
        status: "healthy",
        error: undefined,
        updatedAt: now().toISOString(),
    }, dependencies);
}
export async function rollbackPendingUpdate(reason, dependencies = {}) {
    const state = await loadUpdateState(dependencies);
    if (!state)
        throw new Error("No Runner update state is available for rollback");
    await assertReleaseTarget(state.previousTarget, updatePaths(dependencies).releasesRoot);
    await validateReleaseDirectory(state.previousTarget, state.fromVersion, dependencies.platform ?? process.platform);
    const paths = updatePaths(dependencies);
    await activateManagedRelease(paths, state.previousTarget, state.fromVersion, state.newTarget, dependencies.now ?? (() => new Date()), dependencies.platform ?? process.platform);
    if (state.previousRuntimeBinding) {
        const runnerHome = dependencies.runnerHome ?? resolveRunnerHome(dependencies.env);
        const config = await loadRunnerConfig(runnerHome);
        await saveRunnerConfig({ ...config, runtimeBinding: state.previousRuntimeBinding }, runnerHome);
    }
    const now = dependencies.now ?? (() => new Date());
    return saveUpdateState({
        ...state,
        status: "rolled_back",
        error: reason,
        updatedAt: now().toISOString(),
    }, dependencies);
}
export async function updateStatus(dependencies = {}) {
    const currentVersion = dependencies.runnerVersion ?? RUNNER_VERSION;
    const [settings, managedInstall, state] = await Promise.all([
        loadUpdateSettings(dependencies),
        isManagedInstall(currentVersion, dependencies),
        loadUpdateState(dependencies),
    ]);
    return {
        currentVersion,
        autoUpdate: settings.autoUpdate,
        managedInstall,
        ...(state ? { state } : {}),
    };
}
export async function pruneOldReleases(dependencies = {}) {
    const state = await loadUpdateState(dependencies);
    if (!state || state.status !== "healthy")
        return;
    const paths = updatePaths(dependencies);
    const keep = new Set([resolve(state.newTarget), resolve(state.previousTarget)]);
    let entries;
    try {
        entries = await readdir(paths.releasesRoot);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            entries = [];
        }
        else {
            throw error;
        }
    }
    for (const entry of entries) {
        if (!isSemver(entry))
            continue;
        const candidate = resolve(paths.releasesRoot, entry);
        if (!keep.has(candidate))
            await rm(candidate, { recursive: true, force: true });
    }
    await pruneOldManagedRuntimes(state, dependencies);
}
export async function pruneOldManagedRuntimes(state, dependencies = {}) {
    const bindings = [state.previousRuntimeBinding, state.newRuntimeBinding].filter((binding) => binding?.runtimeSource === "managed");
    if (bindings.length !== 2 || bindings[0]?.harness !== bindings[1]?.harness) {
        return;
    }
    const platform = dependencies.platform ?? process.platform;
    const platformKey = runnerPlatformKey(platform, dependencies.arch ?? process.arch);
    const env = dependencies.env ?? process.env;
    const userHome = dependencies.userHome ?? homedir();
    const harnessRoot = join(runnerInstallRoot(env, userHome, platform), "managed-runtimes", bindings[0].harness);
    const keepCommands = bindings.map((binding) => binding.harnessCommand)
        .filter((command) => typeof command === "string");
    let versions;
    try {
        versions = await readdir(harnessRoot);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return;
        throw error;
    }
    for (const version of versions) {
        if (!isManagedRuntimeVersion(version))
            continue;
        const candidate = resolve(harnessRoot, version, platformKey);
        const referenced = keepCommands.some((command) => {
            const relation = relative(candidate, resolve(command));
            return relation !== ".." && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
        });
        if (!referenced) {
            await rm(candidate, { recursive: true, force: true });
        }
    }
}
export async function isManagedInstall(version = RUNNER_VERSION, dependencies = {}) {
    const paths = updatePaths(dependencies);
    try {
        const platform = dependencies.platform ?? process.platform;
        const currentTarget = await currentManagedReleaseTarget(paths, platform);
        const canonicalReleasesRoot = await realpath(paths.releasesRoot);
        const releaseRelative = relative(canonicalReleasesRoot, currentTarget);
        if (releaseRelative.startsWith(`..${sep}`) ||
            releaseRelative === ".." ||
            resolve(canonicalReleasesRoot, releaseRelative) !== currentTarget ||
            basename(currentTarget) !== version) {
            return false;
        }
        if (platform === "win32") {
            // Windows boots from the atomic active-release pointer. The junction is
            // only a compatibility view and may be temporarily absent or stale.
            await access(paths.binLink, constants.R_OK);
            return true;
        }
        const binTarget = await realpath(paths.binLink);
        const expectedBin = await realpath(join(paths.currentLink, "bin", "ilands-runner"));
        const releaseMetadata = await stat(currentTarget);
        const currentUid = process.getuid?.();
        return (binTarget === expectedBin &&
            (currentUid === undefined || releaseMetadata.uid === currentUid));
    }
    catch {
        return false;
    }
}
function updatePaths(dependencies) {
    const env = dependencies.env ?? process.env;
    const platform = dependencies.platform ?? process.platform;
    const userHome = dependencies.userHome ?? env.HOME?.trim() ?? homedir();
    const runnerHome = dependencies.runnerHome ?? resolveRunnerHome(env);
    if (platform === "win32") {
        const installRoot = windowsInstallRoot(env, userHome);
        return {
            installRoot,
            releasesRoot: join(installRoot, "releases"),
            currentLink: join(installRoot, "current"),
            previousLink: join(installRoot, "previous"),
            // The stable Rust Host resolves active-release.json.
            binLink: join(installRoot, "bin", "ilands-runner.exe"),
            activeReleasePath: join(installRoot, ACTIVE_RELEASE_FILE),
            settingsPath: join(runnerHome, UPDATE_SETTINGS_FILE),
            statePath: join(runnerHome, UPDATE_STATE_FILE),
            lockPath: join(installRoot, UPDATE_LOCK_FILE),
        };
    }
    const installRoot = runnerInstallRoot(env, userHome, platform);
    return {
        installRoot,
        releasesRoot: join(installRoot, "releases"),
        currentLink: join(installRoot, "current"),
        previousLink: join(installRoot, "previous"),
        binLink: join(userHome, ".local", "bin", "ilands-runner"),
        activeReleasePath: join(installRoot, ACTIVE_RELEASE_FILE),
        settingsPath: join(runnerHome, UPDATE_SETTINGS_FILE),
        statePath: join(runnerHome, UPDATE_STATE_FILE),
        lockPath: join(installRoot, UPDATE_LOCK_FILE),
    };
}
export function parseActiveReleasePointer(value) {
    if (!isRecord(value) ||
        value.schemaVersion !== 1 ||
        typeof value.version !== "string" ||
        !isSemver(value.version) ||
        typeof value.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(value.updatedAt))) {
        return null;
    }
    return {
        schemaVersion: 1,
        version: value.version,
        updatedAt: value.updatedAt,
    };
}
export async function readActiveReleasePointer(dependencies = {}) {
    return readActiveReleasePointerAt(updatePaths(dependencies).activeReleasePath);
}
export async function writeActiveReleasePointer(version, dependencies = {}) {
    if (!isSemver(version)) {
        throw new Error("Runner active release version must use x.y.z semver");
    }
    const pointer = {
        schemaVersion: 1,
        version,
        updatedAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    };
    const path = updatePaths(dependencies).activeReleasePath;
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFileAtomic(path, `${JSON.stringify(pointer, null, 2)}\n`);
    return pointer;
}
async function readActiveReleasePointerAt(path) {
    try {
        const value = JSON.parse(await readFile(path, "utf8"));
        const pointer = parseActiveReleasePointer(value);
        if (!pointer) {
            throw new Error("Runner active release pointer is invalid");
        }
        return pointer;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
}
async function currentManagedReleaseTarget(paths, platform) {
    if (platform !== "win32") {
        return realpath(paths.currentLink);
    }
    const pointer = await readActiveReleasePointerAt(paths.activeReleasePath);
    if (!pointer) {
        throw new Error("Runner active release pointer is missing");
    }
    return (await assertReleaseTarget(join(paths.releasesRoot, pointer.version), paths.releasesRoot)).target;
}
async function activateManagedRelease(paths, target, version, previousTarget, now, platform) {
    const canonicalTarget = await assertReleaseTarget(target, paths.releasesRoot);
    if (basename(canonicalTarget.target) !== version) {
        throw new Error("Runner active release version does not match its directory");
    }
    if (platform !== "win32") {
        await replaceSymlink(paths.previousLink, previousTarget, platform);
        await replaceSymlink(paths.currentLink, target, platform);
        return;
    }
    const pointer = {
        schemaVersion: 1,
        version,
        updatedAt: now().toISOString(),
    };
    await writePrivateFileAtomic(paths.activeReleasePath, `${JSON.stringify(pointer, null, 2)}\n`);
    // Junctions are compatibility views for humans and old tooling. They are
    // deliberately non-authoritative because Windows cannot atomically replace
    // a directory reparse point. The stable supervisor reads the pointer above.
    await refreshWindowsJunction(paths.previousLink, previousTarget);
    await refreshWindowsJunction(paths.currentLink, target);
}
async function refreshWindowsJunction(path, target) {
    try {
        await replaceSymlink(path, target, "win32");
    }
    catch {
        // The atomic pointer already committed the activation. A compatibility
        // junction can be repaired by the installer without stranding the daemon.
    }
}
function updateBaseUrl(env = process.env) {
    const raw = env.ILANDS_RUNNER_DOWNLOAD_BASE_URL?.trim() || DEFAULT_UPDATE_BASE_URL;
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
        throw new Error("Runner update base URL must use HTTPS outside localhost");
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new Error("Runner update base URL cannot include credentials, query, or fragment");
    }
    return raw.replace(/\/+$/, "");
}
async function downloadArchive(manifest, archivePath, dependencies) {
    const response = await (dependencies.fetchImpl ?? fetch)(`${updateBaseUrl(dependencies.env)}/downloads/v${manifest.version}/${encodeURIComponent(manifest.artifact.file)}`, { signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (!response.ok || !response.body) {
        throw new Error(`Runner update download failed: ${response.status} ${response.statusText}`);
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
            if (size > MAX_ARCHIVE_BYTES || size > manifest.artifact.size) {
                throw new Error("Runner update archive exceeds the manifest size");
            }
            hash.update(buffer);
            let offset = 0;
            while (offset < buffer.length) {
                const { bytesWritten } = await file.write(buffer, offset, buffer.length - offset);
                if (bytesWritten <= 0) {
                    throw new Error("Runner update archive write made no progress");
                }
                offset += bytesWritten;
            }
        }
    }
    finally {
        await file.close();
    }
    if (size !== manifest.artifact.size) {
        throw new Error(`Runner update archive size mismatch: expected ${manifest.artifact.size}, got ${size}`);
    }
    const digest = hash.digest("hex");
    if (digest !== manifest.artifact.sha256) {
        throw new Error("Runner update archive checksum mismatch");
    }
}
async function extractArchive(archivePath, extractRoot, expectedRoot) {
    const cwd = dirname(archivePath);
    const archive = basename(archivePath);
    const listed = await execFileAsync("tar", ["-tzf", archive], {
        cwd,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
    });
    // Preserve spaces exactly as tar reports them. In particular, trimming here
    // would turn a Windows-unsafe `name ` entry into the apparently safe `name`
    // before isSafeArchiveEntry() gets a chance to reject it. Only remove the CR
    // from CRLF-formatted command output.
    const entries = listed.stdout
        .split("\n")
        .map((entry) => (entry.endsWith("\r") ? entry.slice(0, -1) : entry))
        .filter((entry) => entry.length > 0);
    if (entries.length === 0)
        throw new Error("Runner update archive is empty");
    for (const entry of entries) {
        if (!isSafeArchiveEntry(entry, expectedRoot)) {
            throw new Error(`Runner update archive contains an unsafe path: ${entry}`);
        }
    }
    const verbose = await execFileAsync("tar", ["-tvzf", archive], {
        cwd,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
    });
    for (const line of verbose.stdout.split("\n")) {
        const entryType = line[0];
        if (entryType === "l" || entryType === "h") {
            throw new Error("Runner update archive cannot contain links");
        }
    }
    await execFileAsync("tar", ["-xzf", archive, "-C", relative(cwd, extractRoot)], {
        cwd,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
    });
}
export function isSafeArchiveEntry(entry, expectedRoot) {
    if (entry.startsWith("/") || entry.includes("\\") || entry.includes(":")) {
        return false;
    }
    const normalized = entry.replace(/\/$/, "");
    const parts = normalized.split("/");
    const windowsDeviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
    return (parts.length > 0 &&
        parts[0] === expectedRoot &&
        parts.every((part) => part.length > 0 &&
            part !== "." &&
            part !== ".." &&
            !/[. ]$/.test(part) &&
            !windowsDeviceName.test(part)));
}
async function validateReleaseDirectory(path, version, platform = process.platform, expectedArtifact) {
    const isWindows = platform === "win32";
    const releaseRoot = await realpath(path);
    const storedVersion = (await readFile(join(path, "VERSION"), "utf8")).trim();
    if (storedVersion !== version) {
        throw new Error(`Runner release VERSION mismatch: expected ${version}, got ${storedVersion}`);
    }
    const executables = isWindows
        ? [
            join(path, "bin", "ilands-runner.cmd"),
            join(path, "runtime", "node.exe"),
            join(path, "host", "ilands-runner.exe"),
            join(path, "host", "ilands-runner-service.exe"),
        ]
        : [join(path, "bin", "ilands-runner"), join(path, "runtime", "bin", "node")];
    for (const executable of executables) {
        await assertPathInsideRelease(executable, releaseRoot);
        const metadata = await stat(executable);
        // The executable bit does not exist on NTFS.
        if (!metadata.isFile() || (!isWindows && (metadata.mode & 0o111) === 0)) {
            throw new Error(`Runner release executable is invalid: ${executable}`);
        }
    }
    const cliPath = join(path, "app", "dist", "cli.js");
    await assertPathInsideRelease(cliPath, releaseRoot);
    await access(cliPath, constants.R_OK);
    if (isWindows) {
        const rawHostContract = JSON.parse(await readFile(join(path, "HOST_PROTOCOL"), "utf8"));
        if (!isRecord(rawHostContract) ||
            typeof rawHostContract.hostProtocol !== "number" ||
            !Number.isSafeInteger(rawHostContract.hostProtocol) ||
            rawHostContract.hostProtocol <= 0 ||
            typeof rawHostContract.minHostProtocol !== "number" ||
            !Number.isSafeInteger(rawHostContract.minHostProtocol) ||
            rawHostContract.minHostProtocol <= 0 ||
            rawHostContract.minHostProtocol > rawHostContract.hostProtocol ||
            (expectedArtifact !== undefined &&
                (rawHostContract.hostProtocol !== expectedArtifact.hostProtocol ||
                    rawHostContract.minHostProtocol !== expectedArtifact.minHostProtocol ||
                    expectedArtifact.hostFile !== "host/ilands-runner.exe"))) {
            throw new Error("Runner release HOST_PROTOCOL is invalid or does not match manifest");
        }
    }
    const wrapperPath = isWindows
        ? join(path, "bin", "ilands-runner.cmd")
        : join(path, "bin", "ilands-runner");
    const invocation = resolveSpawnInvocation(wrapperPath, ["--version"], { platform });
    const probe = await execFileAsync(invocation.command, invocation.args, {
        encoding: "utf8",
        windowsVerbatimArguments: invocation.windowsVerbatimArguments,
        env: isWindows
            ? {
                SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
                COMSPEC: process.env.COMSPEC ?? "C:\\Windows\\System32\\cmd.exe",
                PATHEXT: process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD",
                USERPROFILE: process.env.USERPROFILE ?? homedir(),
            }
            : {
                HOME: process.env.HOME ?? homedir(),
                PATH: "/usr/bin:/bin",
            },
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
    });
    if (probe.stdout.trim() !== version) {
        throw new Error(`Runner release launch probe mismatch: expected ${version}, got ${probe.stdout.trim() || "empty output"}`);
    }
}
async function assertPathInsideRelease(path, releaseRoot) {
    const target = await realpath(path);
    const targetRelative = relative(releaseRoot, target);
    if (targetRelative === ".." ||
        targetRelative.startsWith(`..${sep}`) ||
        resolve(releaseRoot, targetRelative) !== target) {
        throw new Error(`Runner release path escapes its root: ${path}`);
    }
}
async function assertReleaseTarget(target, releasesRoot) {
    // Windows realpath may canonicalize one side to an 8.3 short path (for
    // example C:\\Users\\RUNNER~1) even when LOCALAPPDATA supplied the long
    // spelling. Canonicalize both sides before comparing; mixing real and
    // lexical paths falsely rejects a valid per-user managed release.
    const [normalizedTarget, normalizedRoot] = await Promise.all([
        realpath(target),
        realpath(releasesRoot),
    ]);
    const targetRelative = relative(normalizedRoot, normalizedTarget);
    if (targetRelative === ".." ||
        targetRelative.startsWith(`..${sep}`) ||
        resolve(normalizedRoot, targetRelative) !== normalizedTarget ||
        !isSemver(basename(normalizedTarget))) {
        throw new Error("Runner rollback target is outside the managed releases directory");
    }
    return { target: normalizedTarget, releasesRoot: normalizedRoot };
}
async function saveUpdateState(state, dependencies) {
    const path = updatePaths(dependencies).statePath;
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFile(path, `${JSON.stringify(state, null, 2)}\n`);
    return state;
}
async function replaceSymlink(path, target, platform = process.platform) {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        if (platform === "win32") {
            // Junctions need no privilege (directory symlinks require Developer
            // Mode) but rename cannot atomically replace an existing directory
            // reparse point, so drop the old link first. The running release stays
            // usable throughout: its files are opened by real path, not through the
            // link.
            await symlink(target, temporary, "junction");
            await removeLinkIfExists(path);
            try {
                await rename(temporary, path);
            }
            catch (renameError) {
                // The old link is already gone; leaving nothing at `path` would brick
                // the install (the finally block below removes the temp junction).
                // Recover by creating the junction directly at its final location.
                try {
                    await symlink(target, path, "junction");
                }
                catch {
                    throw renameError;
                }
            }
            return;
        }
        await symlink(target, temporary);
        await rename(temporary, path);
    }
    finally {
        try {
            await removeLinkIfExists(temporary);
        }
        catch {
            // best effort
        }
    }
}
async function removeLinkIfExists(path) {
    try {
        await unlink(path);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return;
        if (isNodeError(error) && (error.code === "EPERM" || error.code === "EISDIR")) {
            // Directory junctions must be removed with rmdir on some Node versions.
            await rm(path, { recursive: false, force: true });
            return;
        }
        throw error;
    }
}
async function withUpdateLock(paths, now, callback) {
    await clearStaleLock(paths.lockPath, now);
    let lock;
    try {
        lock = await open(paths.lockPath, "wx", 0o600);
        await lock.writeFile(`${JSON.stringify({ pid: process.pid, createdAt: now().toISOString() })}\n`);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "EEXIST") {
            throw new Error("Another Runner update is already in progress");
        }
        throw error;
    }
    try {
        return await callback();
    }
    finally {
        await lock.close();
        await unlink(paths.lockPath).catch((error) => {
            if (!(isNodeError(error) && error.code === "ENOENT"))
                throw error;
        });
    }
}
async function clearStaleLock(path, now) {
    try {
        const metadata = await lstat(path);
        if (now().getTime() - metadata.mtimeMs > UPDATE_LOCK_STALE_MS) {
            await unlink(path);
        }
    }
    catch (error) {
        if (!(isNodeError(error) && error.code === "ENOENT"))
            throw error;
    }
}
function defaultUpdateSettings() {
    return { schemaVersion: 1, autoUpdate: true };
}
function isUpdateSettings(value) {
    return isRecord(value) && value.schemaVersion === 1 && typeof value.autoUpdate === "boolean";
}
function isUpdateState(value) {
    return (isRecord(value) &&
        value.schemaVersion === 1 &&
        (value.status === "pending" || value.status === "healthy" || value.status === "rolled_back" || value.status === "failed") &&
        isSemver(value.fromVersion) &&
        isSemver(value.toVersion) &&
        typeof value.previousTarget === "string" &&
        typeof value.newTarget === "string" &&
        typeof value.attempts === "number" &&
        Number.isSafeInteger(value.attempts) &&
        value.attempts >= 0 &&
        typeof value.updatedAt === "string" &&
        (value.error === undefined || typeof value.error === "string") &&
        (value.previousRuntimeBinding === undefined ||
            parseRuntimeBinding(value.previousRuntimeBinding) !== undefined) &&
        (value.newRuntimeBinding === undefined ||
            parseRuntimeBinding(value.newRuntimeBinding) !== undefined) &&
        ((value.previousRuntimeBinding === undefined &&
            value.newRuntimeBinding === undefined) ||
            (value.previousRuntimeBinding !== undefined &&
                value.newRuntimeBinding !== undefined)));
}
function isSemver(value) {
    return typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
}
function isManagedRuntimeVersion(value) {
    return (typeof value === "string" &&
        /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(value));
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
async function pathExists(path) {
    try {
        await lstat(path);
        return true;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return false;
        throw error;
    }
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=update.js.map
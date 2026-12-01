import { createHash, randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { ensurePrivateDirectory, ensurePrivateFileMode, writePrivateFileAtomic } from "../private-files.js";
const REFRESH_ATTEMPT_FILE = "device-refresh-attempt.json";
export async function loadOrCreateDeviceRefreshAttempt(input) {
    const refreshTokenHash = hashRefreshToken(input.refreshToken);
    const existing = await loadDeviceRefreshAttempt(input.runnerHome);
    if (existing?.authorizationId === input.authorizationId &&
        existing.runnerId === input.runnerId &&
        existing.refreshTokenHash === refreshTokenHash) {
        return existing;
    }
    const attempt = {
        version: 1,
        authorizationId: input.authorizationId,
        runnerId: input.runnerId,
        requestId: input.requestId ?? randomUUID(),
        refreshTokenHash,
        createdAt: (input.now ?? (() => new Date()))().toISOString()
    };
    await ensurePrivateDirectory(input.runnerHome);
    await writePrivateFileAtomic(refreshAttemptPath(input.runnerHome), `${JSON.stringify(attempt, null, 2)}\n`);
    return attempt;
}
export async function clearDeviceRefreshAttempt(runnerHome, requestId) {
    const existing = await loadDeviceRefreshAttempt(runnerHome);
    if (!existing || existing.requestId !== requestId)
        return;
    await unlink(refreshAttemptPath(runnerHome)).catch((error) => {
        if (!(isNodeError(error) && error.code === "ENOENT"))
            throw error;
    });
}
export async function loadDeviceRefreshAttempt(runnerHome) {
    const path = refreshAttemptPath(runnerHome);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        const attempt = parseRefreshAttempt(parsed);
        await ensurePrivateFileMode(path);
        return attempt;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return null;
        throw error;
    }
}
export function deviceRefreshAttemptPath(runnerHome) {
    return refreshAttemptPath(runnerHome);
}
function hashRefreshToken(refreshToken) {
    return createHash("sha256").update(refreshToken, "utf8").digest("hex");
}
function refreshAttemptPath(runnerHome) {
    return join(runnerHome, REFRESH_ATTEMPT_FILE);
}
function parseRefreshAttempt(value) {
    if (!isRecord(value) ||
        value.version !== 1 ||
        typeof value.authorizationId !== "string" ||
        typeof value.runnerId !== "string" ||
        typeof value.requestId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.requestId) ||
        typeof value.refreshTokenHash !== "string" ||
        !/^[a-f0-9]{64}$/.test(value.refreshTokenHash) ||
        typeof value.createdAt !== "string" ||
        !Number.isFinite(new Date(value.createdAt).getTime())) {
        throw new Error("Runner device refresh attempt is invalid");
    }
    return value;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=refresh-attempt.js.map
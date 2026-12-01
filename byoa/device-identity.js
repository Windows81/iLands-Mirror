import { createHash, createPrivateKey, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveRunnerHome } from "../runner-home.js";
import { ensurePrivateDirectory, ensurePrivateFileMode, writePrivateFileIfMissing } from "../private-files.js";
const DEVICE_IDENTITY_FILE = "device-identity.json";
export async function loadDeviceIdentity(home = resolveRunnerHome()) {
    const path = join(home, DEVICE_IDENTITY_FILE);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        const identity = parseDeviceIdentity(parsed);
        if (!identity) {
            throw new Error(`Invalid Runner device identity at ${path}`);
        }
        await ensurePrivateFileMode(path);
        return identity;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return null;
        }
        throw error;
    }
}
export async function loadOrCreateDeviceIdentity(home = resolveRunnerHome()) {
    const existing = await loadDeviceIdentity(home);
    if (existing)
        return existing;
    const path = join(home, DEVICE_IDENTITY_FILE);
    const { privateKey, publicKey } = generateKeyPairSync("ec", {
        namedCurve: "prime256v1"
    });
    const identity = {
        version: 1,
        runnerId: randomUUID(),
        privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        publicKey: publicKey.export({ format: "jwk" }),
        createdAt: new Date().toISOString()
    };
    await ensurePrivateDirectory(home);
    await writePrivateFileIfMissing(path, `${JSON.stringify(identity, null, 2)}\n`);
    const published = await loadDeviceIdentity(home);
    if (!published)
        throw new Error("Runner device identity disappeared after publication; preserve Runner data and retry.");
    return published;
}
export function signDevicePayload(identity, payload) {
    return createSign("SHA256")
        .update(payload)
        .end()
        .sign({
        key: createPrivateKey(identity.privateKeyPem),
        dsaEncoding: "ieee-p1363"
    })
        .toString("base64url");
}
export function createDeviceProof(identity, activationId, nowSeconds = Math.floor(Date.now() / 1000)) {
    const nonce = randomBytes(18).toString("base64url");
    const payload = `${activationId}\n${nonce}\n${nowSeconds}`;
    const signature = signDevicePayload(identity, payload);
    return { nonce, timestamp: nowSeconds, signature };
}
export function runnerDeviceRefreshProofPayload(input) {
    const refreshHash = createHash("sha256")
        .update(input.refreshToken, "utf8")
        .digest("hex");
    return [
        "ilands-runner-refresh:v1",
        input.authorizationId,
        input.runnerId,
        input.requestId,
        input.nonce,
        String(input.timestamp),
        refreshHash
    ].join("\n");
}
export function createDeviceRefreshProof(identity, authorizationId, requestId, refreshToken, nowSeconds = Math.floor(Date.now() / 1000)) {
    const nonce = randomBytes(18).toString("base64url");
    const payload = runnerDeviceRefreshProofPayload({
        authorizationId,
        runnerId: identity.runnerId,
        requestId,
        nonce,
        timestamp: nowSeconds,
        refreshToken
    });
    return {
        runnerId: identity.runnerId,
        requestId,
        nonce,
        timestamp: nowSeconds,
        signature: signDevicePayload(identity, payload)
    };
}
export function publicDeviceJwk(identity) {
    return JSON.stringify({
        kty: identity.publicKey.kty,
        crv: identity.publicKey.crv,
        x: identity.publicKey.x,
        y: identity.publicKey.y
    });
}
function parseDeviceIdentity(value) {
    if (!isRecord(value) || value.version !== 1)
        return null;
    if (typeof value.runnerId !== "string" ||
        value.runnerId.length === 0 ||
        typeof value.privateKeyPem !== "string" ||
        value.privateKeyPem.length === 0 ||
        typeof value.createdAt !== "string" ||
        value.createdAt.length === 0 ||
        !isRecord(value.publicKey) ||
        value.publicKey.kty !== "EC" ||
        value.publicKey.crv !== "P-256" ||
        typeof value.publicKey.x !== "string" ||
        typeof value.publicKey.y !== "string") {
        return null;
    }
    try {
        createPrivateKey(value.privateKeyPem);
    }
    catch {
        return null;
    }
    return {
        version: 1,
        runnerId: value.runnerId,
        privateKeyPem: value.privateKeyPem,
        publicKey: value.publicKey,
        createdAt: value.createdAt
    };
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=device-identity.js.map
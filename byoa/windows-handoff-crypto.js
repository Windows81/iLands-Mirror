import { randomBytes, webcrypto } from "node:crypto";
import { passportHash } from "../passport.js";
const WINDOWS_HANDOFF_TTL_MS = 2 * 60 * 60 * 1_000;
const WINDOWS_HANDOFF_COMPONENT_BYTES = 24;
export async function encryptWindowsHandoff(input) {
    const now = input.nowMilliseconds ?? Date.now();
    if (!Number.isSafeInteger(now) || now < 0) {
        throw new Error("Windows handoff time is invalid");
    }
    const keyId = input.keyId.trim();
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(keyId)) {
        throw new Error("Windows handoff key id is invalid");
    }
    assertPublicEncryptionJwk(input.publicKeyJwk);
    const handoffRef = input.handoffRef ?? randomComponent();
    const claimToken = input.claimToken ?? randomComponent();
    if (!isHandoffComponent(handoffRef) || !isHandoffComponent(claimToken)) {
        throw new Error("Windows handoff reference is invalid");
    }
    const expiresAt = new Date(now + WINDOWS_HANDOFF_TTL_MS).toISOString();
    const hash = passportHash(input.passport);
    const aad = {
        schemaVersion: 1,
        handoffRef,
        runtimeTarget: "native-windows-user",
        harness: input.harness,
        passportHash: hash,
        expiresAt,
    };
    const plaintext = new TextEncoder().encode(JSON.stringify(input.passport));
    const aadBytes = new TextEncoder().encode(JSON.stringify(aad));
    const nonce = webcrypto.getRandomValues(new Uint8Array(12));
    const rawDataKey = webcrypto.getRandomValues(new Uint8Array(32));
    try {
        const dataKey = await webcrypto.subtle.importKey("raw", rawDataKey, { name: "AES-GCM" }, false, ["encrypt"]);
        const wrappingKey = await webcrypto.subtle.importKey("jwk", input.publicKeyJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
        const [ciphertext, wrappedKey] = await Promise.all([
            webcrypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aadBytes, tagLength: 128 }, dataKey, plaintext),
            webcrypto.subtle.encrypt({ name: "RSA-OAEP" }, wrappingKey, rawDataKey),
        ]);
        return {
            handoffRef,
            claimToken,
            expiresAt,
            passportHash: hash,
            envelope: {
                keyId,
                algorithm: "RSA-OAEP-256+A256GCM",
                wrappedKey: base64Url(new Uint8Array(wrappedKey)),
                nonce: base64Url(nonce),
                ciphertext: base64Url(new Uint8Array(ciphertext)),
                aad,
            },
        };
    }
    finally {
        plaintext.fill(0);
        aadBytes.fill(0);
        rawDataKey.fill(0);
        nonce.fill(0);
    }
}
export function windowsHandoffToken(handoffRef, claimToken) {
    if (!isHandoffComponent(handoffRef) || !isHandoffComponent(claimToken)) {
        throw new Error("Windows handoff token is invalid");
    }
    return `${handoffRef}.${claimToken}`;
}
function assertPublicEncryptionJwk(value) {
    if (value.kty !== "RSA" ||
        value.alg !== "RSA-OAEP-256" ||
        value.use !== "enc" ||
        typeof value.n !== "string" ||
        typeof value.e !== "string" ||
        value.d !== undefined) {
        throw new Error("Windows handoff public key is invalid");
    }
}
function randomComponent() {
    return randomBytes(WINDOWS_HANDOFF_COMPONENT_BYTES).toString("base64url");
}
function isHandoffComponent(value) {
    return /^[A-Za-z0-9_-]{22,64}$/.test(value);
}
function base64Url(value) {
    return Buffer.from(value).toString("base64url");
}
//# sourceMappingURL=windows-handoff-crypto.js.map
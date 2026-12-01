import { randomBytes } from "node:crypto";
import { postJson } from "../http.js";
import { assertPassportHarness, passportHash, } from "../passport.js";
const WINDOWS_HANDOFF_TTL_MS = 2 * 60 * 60 * 1_000;
const WINDOWS_HANDOFF_COMPONENT_BYTES = 24;
export function requireWindowsHandoffHarness(harness) {
    if (harness !== "claude-code" && harness !== "codex") {
        throw new Error(`${harness} is not certified for native Windows handoff onboarding`);
    }
    return harness;
}
export async function createWindowsOnboardingHandoff(input) {
    const harness = requireWindowsHandoffHarness(input.harness);
    assertPassportHarness(input.passport, harness);
    const handoffRef = randomComponent();
    const claimSecret = randomComponent();
    const expiresAt = new Date(Date.now() + WINDOWS_HANDOFF_TTL_MS).toISOString();
    const hash = passportHash(input.passport);
    const handoffToken = windowsHandoffToken(handoffRef, claimSecret);
    const created = parseCreateResponse(await postJson(`${input.gatewayUrl}/byoa/runner/windows-handoffs`, {
        schemaVersion: 1,
        handoffRef,
        claimSecret,
        runtimeTarget: "native-windows-user",
        harness,
        passportPreview: input.passport.preview,
        passport: input.passport,
        passportHash: hash,
        expiresAt,
    }));
    if (created.handoffRef !== handoffRef ||
        created.expiresAt !== expiresAt ||
        !created.bootstrapCommand.includes(`-HandoffToken '${handoffToken}'`)) {
        throw new Error("Windows handoff create response binding is invalid");
    }
    return {
        state: "interactive_host_handoff_required",
        handoffRef: created.handoffRef,
        expiresAt: created.expiresAt,
        bootstrapCommand: created.bootstrapCommand,
    };
}
export function windowsHandoffToken(handoffRef, claimSecret) {
    if (!isHandoffComponent(handoffRef) || !isHandoffComponent(claimSecret)) {
        throw new Error("Windows handoff token is invalid");
    }
    return `${handoffRef}.${claimSecret}`;
}
function randomComponent() {
    return randomBytes(WINDOWS_HANDOFF_COMPONENT_BYTES).toString("base64url");
}
function isHandoffComponent(value) {
    return /^[A-Za-z0-9_-]{22,64}$/.test(value);
}
function parseCreateResponse(value) {
    const root = strictRecord(value, [
        "schemaVersion",
        "status",
        "handoffRef",
        "expiresAt",
        "bootstrapCommand",
    ]);
    if (root["schemaVersion"] !== 1 ||
        root["status"] !== "handoff_created" ||
        typeof root["handoffRef"] !== "string" ||
        !/^[A-Za-z0-9_-]{22,64}$/.test(root["handoffRef"]) ||
        typeof root["expiresAt"] !== "string" ||
        !Number.isFinite(Date.parse(root["expiresAt"])) ||
        typeof root["bootstrapCommand"] !== "string" ||
        root["bootstrapCommand"].length > 4_096 ||
        /[\r\n]/.test(root["bootstrapCommand"])) {
        throw new Error("Windows handoff create response is invalid");
    }
    return {
        handoffRef: root["handoffRef"],
        expiresAt: new Date(Date.parse(root["expiresAt"])).toISOString(),
        bootstrapCommand: root["bootstrapCommand"],
    };
}
function strictRecord(value, allowedKeys) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Windows handoff response is invalid");
    }
    const record = value;
    if (Object.keys(record).some((key) => !allowedKeys.includes(key))) {
        throw new Error("Windows handoff response is invalid");
    }
    return record;
}
//# sourceMappingURL=windows-handoff.js.map
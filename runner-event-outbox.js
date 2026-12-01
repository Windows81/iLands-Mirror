import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { ensurePrivateDirectory, ensurePrivateFileMode, writePrivateFileAtomic } from "./private-files.js";
import { isIlandsId } from "./ids.js";
const OUTBOX_FILE = "runner-event-outbox.json";
const QUARANTINE_FILE = "runner-event-quarantine.json";
const OUTBOX_MAX_EVENTS = 100;
const QUARANTINE_MAX_EVENTS = 100;
const EVENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAYLOAD_PATTERN = /^[A-Za-z0-9_-]{1,5464}$/;
const outboxLocks = new Map();
export async function withRunnerEventOutboxLock(runnerHome, work) {
    const previous = outboxLocks.get(runnerHome) ?? Promise.resolve();
    let release = () => undefined;
    const current = new Promise((resolve) => {
        release = resolve;
    });
    const chain = previous.then(() => current);
    outboxLocks.set(runnerHome, chain);
    await previous;
    try {
        return await work();
    }
    finally {
        release();
        if (outboxLocks.get(runnerHome) === chain)
            outboxLocks.delete(runnerHome);
    }
}
export async function loadRunnerDeviceEventOutbox(runnerHome) {
    const path = outboxPath(runnerHome);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        const outbox = parseOutbox(parsed);
        await ensurePrivateFileMode(path);
        return outbox;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return { schemaVersion: 1, events: [] };
        }
        throw error;
    }
}
export async function saveRunnerDeviceEventOutbox(runnerHome, outbox) {
    const path = outboxPath(runnerHome);
    if (outbox.events.length === 0) {
        await unlink(path).catch((error) => {
            if (!(isNodeError(error) && error.code === "ENOENT"))
                throw error;
        });
        return;
    }
    if (outbox.events.length > OUTBOX_MAX_EVENTS) {
        throw new Error(`Runner device event outbox is full (${OUTBOX_MAX_EVENTS} events)`);
    }
    await ensurePrivateDirectory(runnerHome);
    await writePrivateFileAtomic(path, `${JSON.stringify(outbox, null, 2)}\n`);
}
export function appendRunnerDeviceEvent(outbox, event) {
    const last = outbox.events.at(-1);
    if (last?.authorizationId === event.authorizationId &&
        last.eventType === event.eventType &&
        last.payload === event.payload) {
        return last;
    }
    if (outbox.events.length >= OUTBOX_MAX_EVENTS) {
        throw new Error(`Runner device event outbox is full (${OUTBOX_MAX_EVENTS} events)`);
    }
    outbox.events.push(event);
    return event;
}
export function runnerDeviceEventOutboxPath(runnerHome) {
    return outboxPath(runnerHome);
}
export async function quarantineRunnerDeviceEvent(input) {
    const quarantine = await loadRunnerDeviceEventQuarantine(input.runnerHome);
    const existing = quarantine.events.find((entry) => entry.event.authorizationId === input.event.authorizationId &&
        entry.event.eventId === input.event.eventId);
    if (existing)
        return existing;
    // Keep the newest bounded evidence without letting a full quarantine become
    // another poison FIFO head. The event being moved is always persisted before
    // it is removed from the outbox.
    if (quarantine.events.length >= QUARANTINE_MAX_EVENTS) {
        quarantine.events.shift();
    }
    const entry = {
        schemaVersion: 1,
        event: input.event,
        reason: input.reason,
        status: input.status,
        quarantinedAt: (input.now ?? (() => new Date()))().toISOString()
    };
    quarantine.events.push(entry);
    await saveRunnerDeviceEventQuarantine(input.runnerHome, quarantine);
    return entry;
}
export async function loadRunnerDeviceEventQuarantine(runnerHome) {
    const path = quarantinePath(runnerHome);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        const quarantine = parseQuarantine(parsed);
        await ensurePrivateFileMode(path);
        return quarantine;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return { schemaVersion: 1, events: [] };
        }
        throw error;
    }
}
export function runnerDeviceEventQuarantinePath(runnerHome) {
    return quarantinePath(runnerHome);
}
function outboxPath(runnerHome) {
    return join(runnerHome, OUTBOX_FILE);
}
function quarantinePath(runnerHome) {
    return join(runnerHome, QUARANTINE_FILE);
}
async function saveRunnerDeviceEventQuarantine(runnerHome, quarantine) {
    if (quarantine.events.length > QUARANTINE_MAX_EVENTS) {
        throw new Error(`Runner device event quarantine is full (${QUARANTINE_MAX_EVENTS} events)`);
    }
    await ensurePrivateDirectory(runnerHome);
    await writePrivateFileAtomic(quarantinePath(runnerHome), `${JSON.stringify(quarantine, null, 2)}\n`);
}
function parseOutbox(value) {
    if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.events)) {
        throw new Error("Runner device event outbox is invalid");
    }
    const events = value.events.map(parseStoredEvent);
    if (events.length > OUTBOX_MAX_EVENTS) {
        throw new Error("Runner device event outbox exceeds its bounded capacity");
    }
    return { schemaVersion: 1, events };
}
function parseQuarantine(value) {
    if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.events)) {
        throw new Error("Runner device event quarantine is invalid");
    }
    const events = value.events.map(parseQuarantinedEvent);
    if (events.length > QUARANTINE_MAX_EVENTS) {
        throw new Error("Runner device event quarantine exceeds its bounded capacity");
    }
    return { schemaVersion: 1, events };
}
function parseQuarantinedEvent(value) {
    if (!isRecord(value) ||
        value.schemaVersion !== 1 ||
        !isQuarantineReason(value.reason) ||
        typeof value.status !== "number" ||
        !Number.isSafeInteger(value.status) ||
        value.status < 0 ||
        value.status > 599 ||
        typeof value.quarantinedAt !== "string" ||
        !Number.isFinite(new Date(value.quarantinedAt).getTime())) {
        throw new Error("Runner device event quarantine entry is invalid");
    }
    return {
        schemaVersion: 1,
        event: parseStoredEvent(value.event),
        reason: value.reason,
        status: value.status,
        quarantinedAt: value.quarantinedAt
    };
}
function isQuarantineReason(value) {
    return (value === "AUTHORIZATION_NOT_REPORTABLE" ||
        value === "INVALID_DEVICE_PROOF" ||
        value === "RUNNER_EVENT_ID_CONFLICT" ||
        value === "DEVICE_IDENTITY_MISMATCH");
}
function parseStoredEvent(value) {
    if (!isRecord(value) ||
        value.schemaVersion !== 1 ||
        !isIlandsId(value.authorizationId) ||
        typeof value.runnerId !== "string" ||
        value.runnerId.length === 0 ||
        value.runnerId.length > 128 ||
        typeof value.gatewayUrl !== "string" ||
        !isHttpUrl(value.gatewayUrl) ||
        typeof value.eventId !== "string" ||
        !EVENT_ID_PATTERN.test(value.eventId) ||
        value.eventType !== "runner.device_auth_state" ||
        value.eventVersion !== 1 ||
        typeof value.occurredAt !== "number" ||
        !Number.isSafeInteger(value.occurredAt) ||
        value.occurredAt <= 0 ||
        typeof value.payload !== "string" ||
        !PAYLOAD_PATTERN.test(value.payload)) {
        throw new Error("Runner device event outbox entry is invalid");
    }
    return value;
}
function isHttpUrl(value) {
    try {
        const url = new URL(value);
        return ((url.protocol === "https:" || url.protocol === "http:") &&
            url.username === "" &&
            url.password === "");
    }
    catch {
        return false;
    }
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=runner-event-outbox.js.map
const MAX_POSTGRES_BIGINT = 9223372036854775807n;
export function parseIlandsId(value, label) {
    const normalized = value.trim();
    if (!/^[1-9]\d*$/.test(normalized)) {
        throw new Error(`${label} must be a positive decimal ID`);
    }
    if (BigInt(normalized) > MAX_POSTGRES_BIGINT) {
        throw new Error(`${label} exceeds the PostgreSQL BIGINT range`);
    }
    return normalized;
}
export function isIlandsId(value) {
    if (typeof value !== "string") {
        return false;
    }
    try {
        parseIlandsId(value, "ID");
        return true;
    }
    catch {
        return false;
    }
}
export function stableIlandsId(input) {
    let hash = 1469598103934665603n;
    const prime = 1099511628211n;
    const mask = (1n << 63n) - 1n;
    for (let index = 0; index < input.length; index += 1) {
        hash ^= BigInt(input.charCodeAt(index));
        hash = (hash * prime) & mask;
    }
    return parseIlandsId((800000000000000000n + (hash % 99999999999999999n)).toString(), "stable ID");
}
//# sourceMappingURL=ids.js.map
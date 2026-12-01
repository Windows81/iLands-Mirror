const REQUEST_TIMEOUT_MS = 30_000;
export class RunnerHttpError extends Error {
    status;
    body;
    url;
    constructor(message, status, body, url) {
        super(responseErrorMessage(message, body));
        this.name = "RunnerHttpError";
        this.status = status;
        this.body = body;
        this.url = url;
    }
}
function responseErrorMessage(message, body) {
    if (!isRecord(body) || !isRecord(body.error))
        return message;
    const code = body.error.code;
    if (typeof code !== "string" || !/^[A-Z][A-Z0-9_]{1,79}$/.test(code)) {
        return message;
    }
    // The structured code is part of the public API contract and is safe to
    // surface. Do not append the server message: an upstream may accidentally
    // include internal detail even when the code itself is sanitized.
    return `${message} [${code}]`;
}
function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
export async function postJson(url, body, options = {}) {
    const headers = {
        "content-type": "application/json"
    };
    if (options.token) {
        headers.authorization = `Bearer ${options.token}`;
    }
    const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS)
    });
    const responseBody = await readResponseBody(response);
    if (!response.ok) {
        throw new RunnerHttpError(buildErrorMessage(url, response.status, response.statusText, responseBody), response.status, responseBody, url);
    }
    return responseBody;
}
export async function getJson(url, options = {}) {
    const headers = {};
    if (options.token) {
        headers.authorization = `Bearer ${options.token}`;
    }
    const response = await fetch(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const responseBody = await readResponseBody(response);
    if (!response.ok) {
        throw new RunnerHttpError(buildErrorMessage(url, response.status, response.statusText, responseBody), response.status, responseBody, url);
    }
    return responseBody;
}
function buildErrorMessage(url, status, statusText, responseBody) {
    const base = `Request failed: ${status} ${statusText} for ${url}`;
    if (status === 404 && new URL(url).pathname.startsWith("/byoa/runner/")) {
        return `${base}. The configured API base is reachable, but the BYOA runner route is not exposed there. Check ILANDS_RUNNER_API_BASE_URL or the staging gateway deployment.`;
    }
    // The message is what the local harness model reads on stderr; the server's
    // `error.message` is the only place it learns *why* (e.g. RUN_NOT_ACTIVE).
    const detail = serverErrorDetail(responseBody);
    return detail ? `${base}: ${detail}` : base;
}
function serverErrorDetail(responseBody) {
    if (responseBody === null || typeof responseBody !== "object")
        return undefined;
    const error = responseBody["error"];
    if (error === null || typeof error !== "object")
        return undefined;
    const { code, message } = error;
    const parts = [code, message].filter((part) => typeof part === "string" && part.length > 0);
    return parts.length > 0 ? parts.join(" — ").slice(0, 400) : undefined;
}
async function readResponseBody(response) {
    const text = await response.text();
    if (!text) {
        return {};
    }
    try {
        return JSON.parse(text);
    }
    catch {
        return text;
    }
}
//# sourceMappingURL=http.js.map
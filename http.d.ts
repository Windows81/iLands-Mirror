import type { JsonObject } from "./types.js";
export declare class RunnerHttpError extends Error {
    readonly status: number;
    readonly body: unknown;
    readonly url: string;
    constructor(message: string, status: number, body: unknown, url: string);
}
export declare function postJson<T>(url: string, body: JsonObject, options?: {
    token?: string;
    timeoutMs?: number;
}): Promise<T>;
export declare function getJson<T>(url: string, options?: {
    token?: string;
}): Promise<T>;

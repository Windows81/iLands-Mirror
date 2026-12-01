import type { IlandsId } from "./types.js";
export declare function parseIlandsId(value: string, label: string): IlandsId;
export declare function isIlandsId(value: unknown): value is IlandsId;
export declare function stableIlandsId(input: string): IlandsId;

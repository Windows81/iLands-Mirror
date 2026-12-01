import { type PreparedRuntimeSelection } from "./types.js";
export declare function preparedRuntimePath(home?: string): string;
export declare function loadPreparedRuntime(home?: string): Promise<PreparedRuntimeSelection | undefined>;
export declare function savePreparedRuntime(runtime: Omit<PreparedRuntimeSelection, "schemaVersion" | "preparedAt">, home?: string, nowIso?: string): Promise<PreparedRuntimeSelection>;
export declare function clearPreparedRuntime(home?: string): Promise<void>;

export declare const WINDOWS_HOST_START_BARRIER_ENV = "ILANDS_RUNNER_HOST_START_BARRIER";
export declare const WINDOWS_HOST_SHUTDOWN_REQUEST_ENV = "ILANDS_RUNNER_HOST_SHUTDOWN_REQUEST";
type WindowsHostStartBarrierDependencies = {
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    pollIntervalMs?: number;
};
type WindowsHostShutdownMonitorDependencies = {
    env?: NodeJS.ProcessEnv;
    pollIntervalMs?: number;
};
export type WindowsHostShutdownMonitor = {
    signal: AbortSignal;
    close(): Promise<void>;
};
/**
 * The Windows Host starts the daemon before it can assign that process to a
 * kill-on-close Job Object. The daemon must not enter runtime logic (and thus
 * cannot spawn a Harness) until the Host creates this marker after successful
 * assignment. A Host crash leaves the child bounded by this timeout instead
 * of allowing it to run unsupervised.
 */
export declare function releaseWindowsHostStartBarrier(dependencies?: WindowsHostStartBarrierDependencies): Promise<void>;
/**
 * Convert the native Host's private shutdown request into the AbortSignal used
 * by the daemon and every active Harness epoch. The Host waits a bounded grace
 * period after writing this marker, then closes its kill-on-close Job Object as
 * a last resort. The marker path is restricted to Runner home/service so a
 * caller cannot use the environment variable as an arbitrary file reader or
 * remover.
 */
export declare function monitorWindowsHostShutdownRequest(dependencies?: WindowsHostShutdownMonitorDependencies): WindowsHostShutdownMonitor | undefined;
export {};

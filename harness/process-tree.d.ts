import type { ChildProcess } from "node:child_process";
/** One bounded termination request per owned process group. Direct child close
 * does not prove its descendants stopped, so escalation keeps the original PID. */
export declare function terminateHarnessProcess(child: ChildProcess, signal?: NodeJS.Signals): void;
/** A normal completion with no termination request retains its old lifecycle. */
export declare function finishHarnessTermination(child: ChildProcess): Promise<void>;

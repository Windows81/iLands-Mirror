import { killProcessTree } from "../platform.js";
const terminationTasks = new WeakMap();
const TERMINATION_GRACE_MS = 250;
const TERMINATION_CONFIRM_MS = 1_000;
/** One bounded termination request per owned process group. Direct child close
 * does not prove its descendants stopped, so escalation keeps the original PID. */
export function terminateHarnessProcess(child, signal = "SIGTERM") {
    if (terminationTasks.has(child))
        return;
    const task = terminateOwnedGroup(child, signal);
    terminationTasks.set(child, task);
    // Register a handler immediately: the adapter may still be unwinding its RPC.
    // Its finally awaits the original task and receives any confirmation failure.
    void task.catch(() => undefined);
}
/** A normal completion with no termination request retains its old lifecycle. */
export async function finishHarnessTermination(child) {
    await terminationTasks.get(child);
}
async function terminateOwnedGroup(child, signal) {
    const pid = child.pid;
    killProcessTree(pid, signal, (fallbackSignal) => child.kill(fallbackSignal));
    // Windows keeps its existing taskkill /T /F boundary. This does not claim a
    // verified Windows descendant drain or change the wire drain receipt.
    if (process.platform === "win32" || pid === undefined)
        return;
    const groupExists = () => {
        try {
            process.kill(-pid, 0);
            return true;
        }
        catch (error) {
            if (error.code === "ESRCH")
                return false;
            throw error;
        }
    };
    const graceDeadline = Date.now() + TERMINATION_GRACE_MS;
    while (groupExists() && Date.now() < graceDeadline)
        await delay(10);
    if (!groupExists())
        return;
    // The group may still contain a TERM-ignoring descendant after parent close.
    killProcessTree(pid, "SIGKILL", (fallbackSignal) => child.kill(fallbackSignal));
    const confirmDeadline = Date.now() + TERMINATION_CONFIRM_MS;
    while (groupExists() && Date.now() < confirmDeadline)
        await delay(10);
    if (groupExists())
        throw new Error("owned harness process group termination unconfirmed");
}
function delay(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}
//# sourceMappingURL=process-tree.js.map
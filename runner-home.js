import { homedir } from "node:os";
import { join } from "node:path";
export function resolveRunnerHome(env = process.env) {
    const explicit = env.ILANDS_RUNNER_HOME?.trim();
    return explicit && explicit.length > 0
        ? explicit
        : join(homedir(), ".ilands-runner");
}
//# sourceMappingURL=runner-home.js.map
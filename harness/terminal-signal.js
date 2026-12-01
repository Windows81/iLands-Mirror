import { unwatchFile, watchFile } from "node:fs";
export function watchTerminalSignal(path, onSignal) {
    if (!path)
        return () => { };
    let delivered = false;
    watchFile(path, { interval: 25, persistent: false }, (current) => {
        if (delivered || current.size === 0)
            return;
        delivered = true;
        unwatchFile(path);
        onSignal();
    });
    return () => unwatchFile(path);
}
//# sourceMappingURL=terminal-signal.js.map
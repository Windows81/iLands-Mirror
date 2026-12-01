import { randomUUID } from "node:crypto";
import { chmod, link, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
export const PRIVATE_DIR_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;
export const PRIVATE_EXECUTABLE_MODE = 0o700;
export async function ensurePrivateDirectory(path) {
    await mkdir(path, { recursive: true, mode: PRIVATE_DIR_MODE });
    await chmod(path, PRIVATE_DIR_MODE);
}
export async function writePrivateFile(path, contents) {
    await writeFile(path, contents, {
        encoding: "utf8",
        mode: PRIVATE_FILE_MODE
    });
    await chmod(path, PRIVATE_FILE_MODE);
}
export async function writePrivateFileAtomic(path, contents) {
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        const handle = await open(temporary, "wx", PRIVATE_FILE_MODE);
        try {
            await handle.writeFile(contents, { encoding: "utf8" });
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        await rename(temporary, path);
        await chmod(path, PRIVATE_FILE_MODE);
    }
    finally {
        await rm(temporary, { force: true });
    }
}
export async function writePrivateExecutable(path, contents) {
    await writeFile(path, contents, {
        encoding: "utf8",
        mode: PRIVATE_EXECUTABLE_MODE
    });
    await chmod(path, PRIVATE_EXECUTABLE_MODE);
}
export async function ensurePrivateFileMode(path) {
    await chmod(path, PRIVATE_FILE_MODE);
}
/** Publish a completely written file only if no identity has been published yet. */
export async function writePrivateFileIfMissing(path, contents) {
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        const handle = await open(temporary, "wx", PRIVATE_FILE_MODE);
        try {
            await handle.writeFile(contents, "utf8");
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        try {
            // A hard link is an atomic create-if-absent; readers never see partial JSON.
            await link(temporary, path);
            return true;
        }
        catch (error) {
            if (error instanceof Error && "code" in error && error.code === "EEXIST")
                return false;
            throw error;
        }
    }
    finally {
        await rm(temporary, { force: true });
    }
}
//# sourceMappingURL=private-files.js.map
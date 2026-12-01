export declare const PRIVATE_DIR_MODE = 448;
export declare const PRIVATE_FILE_MODE = 384;
export declare const PRIVATE_EXECUTABLE_MODE = 448;
export declare function ensurePrivateDirectory(path: string): Promise<void>;
export declare function writePrivateFile(path: string, contents: string): Promise<void>;
export declare function writePrivateFileAtomic(path: string, contents: string): Promise<void>;
export declare function writePrivateExecutable(path: string, contents: string): Promise<void>;
export declare function ensurePrivateFileMode(path: string): Promise<void>;
/** Publish a completely written file only if no identity has been published yet. */
export declare function writePrivateFileIfMissing(path: string, contents: string): Promise<boolean>;

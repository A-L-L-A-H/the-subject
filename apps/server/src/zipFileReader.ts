// @effect-diagnostics nodeBuiltinImport:off -- standalone file-handle reader shared with worker threads.
import * as NodeFSP from "node:fs/promises";
import { Reader } from "@zip.js/zip.js/index-native.cjs";

export class FileHandleReader extends Reader<string> {
  private readonly filePath: string;
  private handle: NodeFSP.FileHandle | undefined;

  constructor(filePath: string) {
    super(filePath);
    this.filePath = filePath;
  }

  override async init(): Promise<void> {
    this.handle = await NodeFSP.open(this.filePath, "r");
    const info = await this.handle.stat();
    this.size = info.size;
  }

  override async readUint8Array(index: number, length: number): Promise<Uint8Array> {
    if (!this.handle) throw new Error("Archive handle is closed.");
    const remaining = Math.max(0, this.size - index);
    const toRead = Math.min(length, remaining);
    if (toRead <= 0) return new Uint8Array(0);
    const buffer = Buffer.allocUnsafe(toRead);
    let totalRead = 0;
    while (totalRead < toRead) {
      const { bytesRead } = await this.handle.read(
        buffer,
        totalRead,
        toRead - totalRead,
        index + totalRead,
      );
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }
    return buffer.subarray(0, totalRead);
  }

  async close(): Promise<void> {
    const handle = this.handle;
    this.handle = undefined;
    if (handle) await handle.close();
  }
}

/** Rejects backslashes, NUL bytes, rooted paths, and traversal segments (`..`). */
export function isStrictZipFilename(name: string): boolean {
  if (!name || name.includes("\\") || name.includes("\0") || name.startsWith("/")) {
    return false;
  }
  return !name.split("/").includes("..");
}

import * as Effect from "effect/Effect";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- adapts zip.js WritableStream into Node Readable for FS sinks.
import * as NodeStream from "node:stream";
import { ZipReader, type Entry } from "@zip.js/zip.js/index-native.cjs";

import { FileHandleReader, isStrictZipFilename } from "./zipFileReader.ts";

export interface ZipArchiveEntry {
  readonly fileName: string;
  readonly directory: boolean;
  readonly externalFileAttributes: number;
  readonly encrypted: boolean;
  readonly compressionMethod: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly _raw: Entry;
}

/** Closing the scope closes the archive and underlying file descriptor. */
export const openZipArchive = Effect.fn("zipArchive.open")(function* <E>(
  archivePath: string,
  makeError: (detail: string, cause: unknown) => E,
) {
  const readerResource = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const fileReader = new FileHandleReader(archivePath);
        const zipReader = new ZipReader(fileReader, { useWebWorkers: false });
        const entries = await zipReader.getEntries({
          decodeText: (value) => new TextDecoder("utf-8", { fatal: false }).decode(value),
        });
        return { fileReader, zipReader, entries };
      },
      catch: (cause) => makeError("Could not open the verified archive.", cause),
    }),
    ({ zipReader, fileReader }) =>
      Effect.promise(async () => {
        await zipReader.close().catch(() => undefined);
        await fileReader.close().catch(() => undefined);
      }),
  );

  let cursor = 0;

  const next = Effect.try({
    try: (): ZipArchiveEntry | null => {
      if (cursor >= readerResource.entries.length) return null;
      const entry = readerResource.entries[cursor++]!;
      if (!isStrictZipFilename(entry.filename)) {
        throw new Error(`Unsafe archive entry name: ${entry.filename}`);
      }
      return {
        fileName: entry.filename,
        directory: entry.directory,
        externalFileAttributes: entry.externalFileAttributes,
        encrypted: entry.encrypted,
        compressionMethod: entry.compressionMethod,
        compressedSize: entry.compressedSize,
        uncompressedSize: entry.uncompressedSize,
        _raw: entry,
      };
    },
    catch: (cause) => makeError("The archive could not be read.", cause),
  });

  const streamEntry = (entry: ZipArchiveEntry) =>
    Effect.acquireRelease(
      Effect.try({
        try: (): NodeStream.Readable => {
          if (entry._raw.directory) {
            throw new Error("Cannot stream a directory entry.");
          }
          const controller = new AbortController();
          const passThrough = new NodeStream.PassThrough();
          let written = 0;

          const writable = new WritableStream<Uint8Array>({
            write(chunk) {
              written += chunk.byteLength;
              if (written > entry.uncompressedSize) {
                throw new Error("Archive member exceeded declared uncompressed size.");
              }
              passThrough.write(chunk);
            },
            close() {
              passThrough.end();
            },
          });

          const rawDestroy = passThrough.destroy.bind(passThrough);
          passThrough.destroy = ((error?: Error) => {
            controller.abort(error);
            return rawDestroy(error);
          }) as typeof passThrough.destroy;

          void entry._raw
            .getData(writable, {
              checkCrc32: true,
              signal: controller.signal,
            })
            .catch((cause: unknown) => {
              const err = cause instanceof Error ? cause : new Error(String(cause));
              if (!passThrough.destroyed) {
                passThrough.destroy(err);
              }
            });

          return passThrough;
        },
        catch: (cause) => makeError("Could not read an archive member.", cause),
      }),
      (readable) =>
        Effect.sync(() => {
          readable.destroy();
        }),
    );

  return { entryCount: readerResource.entries.length, next, streamEntry };
});

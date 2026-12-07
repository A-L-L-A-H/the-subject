// @effect-diagnostics nodeBuiltinImport:off -- Builds and inspects an ELF file on disk with the synchronous fs/path APIs.
// TEMPORARY one-time Node fix. Remove when fixed: https://github.com/nodejs/node/issues/67048
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  assertLinuxArm64PageCompatibility,
  findSection,
  readGnuHashTableSync,
  restoreGnuHashTableSync,
} from "./linux-arm64-sea.ts";

function elf(loads: Array<{ offset: bigint; address: bigint; size: bigint }>) {
  const bytes = new Uint8Array(64 + loads.length * 56);
  const view = new DataView(bytes.buffer);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  view.setUint16(18, 183, true);
  view.setBigUint64(32, 64n, true);
  view.setUint16(54, 56, true);
  view.setUint16(56, loads.length, true);
  loads.forEach((load, index) => {
    const start = 64 + index * 56;
    view.setUint32(start, 1, true);
    view.setBigUint64(start + 8, load.offset, true);
    view.setBigUint64(start + 16, load.address, true);
    view.setBigUint64(start + 40, load.size, true);
    view.setBigUint64(start + 48, 0x1000n, true);
  });
  return bytes;
}

describe("Linux ARM64 SEA page compatibility", () => {
  it("rejects the relocated SEA note from nightly 3512", () => {
    expect(() =>
      assertLinuxArm64PageCompatibility(
        elf([{ offset: 0x8faf000n, address: 0x1015d000n, size: 0x1003000n }]),
      ),
    ).toThrow(/64 KiB/);
  });

  it("accepts congruent offsets even with a smaller declared alignment", () => {
    expect(() =>
      assertLinuxArm64PageCompatibility(
        elf([
          { offset: 0n, address: 0x400000n, size: 0x10000n },
          { offset: 0x20000n, address: 0x420000n, size: 0x10000n },
        ]),
      ),
    ).not.toThrow();
  });

  it("rejects segments that share a 64 KiB page", () => {
    expect(() =>
      assertLinuxArm64PageCompatibility(
        elf([
          { offset: 0n, address: 0x400000n, size: 0x11000n },
          { offset: 0x11000n, address: 0x411000n, size: 0x1000n },
        ]),
      ),
    ).toThrow(/overlap/);
  });

  it("rejects missing or malformed program headers", () => {
    expect(() => assertLinuxArm64PageCompatibility(elf([]))).toThrow();
    expect(() => assertLinuxArm64PageCompatibility(new Uint8Array(64))).toThrow();
    expect(() =>
      assertLinuxArm64PageCompatibility(
        elf([{ offset: 0n, address: 0x400000n, size: 1n }]).subarray(0, 70),
      ),
    ).toThrow();
  });
});

describe("GNU hash restoration", () => {
  it("restores the original .gnu.hash after postject zeroes it", () => {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sea-hash-test-"));
    try {
      // Minimal ELF64 profile: e_shoff=0, 2 section headers at 0x40.
      const bytes = new Uint8Array(0x200);
      const view = new DataView(bytes.buffer);
      bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
      view.setBigUint64(40, 0x40n, true); // e_shoff
      view.setUint16(58, 64, true); // e_shentsize
      view.setUint16(60, 2, true); // e_shnum
      view.setUint16(62, 1, true); // e_shstrndx
      // Null header at 0, then .gnu.hash at 0x40 (sh_name=1, sh_offset=0x100).
      view.setUint32(0x40, 1, true);
      view.setBigUint64(0x40 + 24, 0x100n, true);
      view.setBigUint64(0x40 + 32, 0x40n, true);
      // .shstrtab name table at 0x180. Section 2 is the null name entry.
      view.setBigUint64(0x80 + 24, 0x180n, true);
      bytes.set([0, 0x2e, 0x67, 0x6e, 0x75, 0x2e, 0x68, 0x61, 0x73, 0x68, 0], 0x180);
      const source = NodePath.join(dir, "source");
      const output = NodePath.join(dir, "output");
      const original = new Uint8Array(0x40).fill(0xab);
      bytes.set(original, 0x100);
      NodeFS.writeFileSync(source, bytes);
      const table = readGnuHashTableSync(source);
      expect(table.offset).toBe(0x100);
      expect([...table.bytes]).toEqual([...original]);
      // LIEF zeroes the table but keeps its offset/size unchanged.
      bytes.fill(0, 0x100, 0x140);
      NodeFS.writeFileSync(output, bytes);
      expect(findSection(NodeFS.readFileSync(output), ".gnu.hash").offset).toBe(0x100);
      restoreGnuHashTableSync(output, table);
      expect([...NodeFS.readFileSync(output).subarray(0x100, 0x140)]).toEqual([...original]);
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });
});

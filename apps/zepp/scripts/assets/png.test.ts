import { describe, expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import { crc32, createImage, encodePng } from "./png";

describe("encodePng", () => {
  test("crc32 matches the IEND chunk constant", () => {
    expect(crc32(new TextEncoder().encode("IEND"))).toBe(0xae426082);
  });

  test("writes a valid RGBA PNG whose pixels round-trip", () => {
    const image = createImage(3, 2);
    image.data.set([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0], 0);
    image.data.set([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120], 12);
    const png = encodePng(image);

    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(3);
    expect(view.getUint32(20)).toBe(2);
    expect(png[25]).toBe(6);

    const idatLength = view.getUint32(33);
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    expect(raw.length).toBe((3 * 4 + 1) * 2);

    // Undo the per-row filters and compare with the source pixels.
    const stride = 12;
    const out = new Uint8Array(stride * 2);
    for (let y = 0; y < 2; y += 1) {
      const type = raw[y * (stride + 1)];
      for (let i = 0; i < stride; i += 1) {
        const x = raw[y * (stride + 1) + 1 + i] ?? 0;
        const a = i >= 4 ? (out[y * stride + i - 4] ?? 0) : 0;
        const b = y > 0 ? (out[(y - 1) * stride + i] ?? 0) : 0;
        const c = y > 0 && i >= 4 ? (out[(y - 1) * stride + i - 4] ?? 0) : 0;
        const p = a + b - c;
        const paeth =
          Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
            ? a
            : Math.abs(p - b) <= Math.abs(p - c)
              ? b
              : c;
        const predicted = [0, a, b, (a + b) >> 1, paeth][type ?? 0] ?? 0;
        out[y * stride + i] = (x + predicted) & 0xff;
      }
    }
    expect(Array.from(out)).toEqual(Array.from(image.data));
  });
});

// Decision 48: photo type and size from the header bytes (magic bytes, PNG IHDR, JPEG start-of-frame).
import { describe, expect, it } from "vitest";

import { imageInfo } from "../src/lib/imageInfo.js";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function png(width, height) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return Buffer.concat([Buffer.from(PNG_MAGIC), ihdr]);
}

const segment = (marker, body) => Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]);
const frame = (marker, width, height) => segment(marker, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0]);

describe("imageInfo (decision 48)", () => {
  it("PNG: size from IHDR", () => {
    expect(imageInfo(png(640, 480))).toEqual({ mime: "image/png", ext: "png", width: 640, height: 480 });
  });

  it("JPEG baseline (SOF0) after APP0 / APP1 (EXIF) / DQT / DHT segments", () => {
    const file = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xe0, [...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
      segment(0xe1, [...Buffer.from("Exif\0\0"), ...new Array(40).fill(0)]),
      segment(0xdb, new Array(65).fill(1)),
      segment(0xc4, new Array(20).fill(0)), // DHT is 0xC4: not a frame
      frame(0xc0, 1200, 1600),
    ]);
    expect(imageInfo(file)).toEqual({ mime: "image/jpeg", ext: "jpg", width: 1200, height: 1600 });
  });

  it("JPEG progressive (SOF2), with fill bytes before the marker", () => {
    const file = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), frame(0xc2, 400, 401)]);
    expect(imageInfo(file)).toMatchObject({ mime: "image/jpeg", width: 400, height: 401 });
  });

  it.each([
    ["a GIF", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)])],
    ["a PDF", Buffer.from("%PDF-1.7\n")],
    ["random bytes", Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
    ["a truncated PNG", Buffer.from(PNG_MAGIC)],
    ["a JPEG that ends before any frame", Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, [0, 0, 0])])],
    ["a JPEG with scan data before any frame", Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xda, [0, 0, 0])])],
    ["not a buffer", "not bytes"],
  ])("%s → null", (_label, input) => {
    expect(imageInfo(input)).toBeNull();
  });
});

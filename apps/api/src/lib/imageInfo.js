// Decision 48: type and size of an uploaded photo from its header bytes (magic bytes, never the file name or the
// browser's mimetype alone). Headers only: no decoding, no extra dependency. Item 82 adds WebP (profile photos still
// accept only JPG and PNG: uploadImage checks PROFILE_PHOTO.TYPES).

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG: the IHDR chunk comes first; width and height are its first two 4-byte numbers. */
function pngInfo(buffer) {
  if (buffer.length < 24 || buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  return { mime: "image/png", ext: "png", width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** JPEG: walk the segments (FF xx + 2-byte length) to the first start-of-frame (SOF0–SOF15 except DHT, JPG, DAC). */
function jpegInfo(buffer) {
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1; // fill byte
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      if (offset + 9 > buffer.length) return null;
      return { mime: "image/jpeg", ext: "jpg", height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd9 || marker === 0xda || length < 2) return null; // end of image / scan data before any frame
    offset += 2 + length;
  }
  return null;
}

/**
 * WebP (item 82): "RIFF" <size> "WEBP", then the first chunk says how the size is stored:
 * - "VP8X" (extended): canvas width − 1 and height − 1, 3 bytes each (little-endian), at bytes 24 and 27;
 * - "VP8L" (lossless): signature 0x2F at byte 20, then width − 1 and height − 1 as two 14-bit numbers;
 * - "VP8 " (lossy): start code 9D 01 2A at byte 23, then width and height (low 14 bits of 2 bytes each).
 */
function webpInfo(buffer) {
  if (buffer.length < 30 || buffer.toString("ascii", 8, 12) !== "WEBP") return null;
  const chunk = buffer.toString("ascii", 12, 16);
  let size = null;
  if (chunk === "VP8X") {
    size = { width: buffer.readUIntLE(24, 3) + 1, height: buffer.readUIntLE(27, 3) + 1 };
  } else if (chunk === "VP8L" && buffer[20] === 0x2f) {
    const bits = buffer.readUInt32LE(21);
    size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  } else if (chunk === "VP8 " && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
    size = { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  return size && { mime: "image/webp", ext: "webp", ...size };
}

/**
 * @param {Buffer} buffer the uploaded file
 * @returns {{ mime: "image/jpeg"|"image/png"|"image/webp", ext: "jpg"|"png"|"webp", width: number, height: number } | null}
 */
export function imageInfo(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.subarray(0, 8).equals(PNG_MAGIC)) return pngInfo(buffer);
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return jpegInfo(buffer);
  if (buffer.toString("ascii", 0, 4) === "RIFF") return webpInfo(buffer);
  return null;
}

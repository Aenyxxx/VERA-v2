// Decision 48: type and size of an uploaded photo from its header bytes (magic bytes, never the file name or the
// browser's mimetype alone). Headers only: no decoding, no extra dependency.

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
 * @param {Buffer} buffer the uploaded file
 * @returns {{ mime: "image/jpeg"|"image/png", ext: "jpg"|"png", width: number, height: number } | null}
 */
export function imageInfo(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.subarray(0, 8).equals(PNG_MAGIC)) return pngInfo(buffer);
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return jpegInfo(buffer);
  return null;
}

// Company logo rules (item 82): the same limits and messages on the web and in the API. The messages are built from
// the numbers, so a limit change changes its message too.

export const COMPANY_LOGO = Object.freeze({
  MAX_BYTES: 1024 * 1024, // 1 MB (bucket logos file_size_limit)
  MIN_PIXELS: 64, // both sides at least 64 px
  TYPES: Object.freeze({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }),
});

const MAX_MB = COMPANY_LOGO.MAX_BYTES / (1024 * 1024);
const MIN_PX = COMPANY_LOGO.MIN_PIXELS;

export const LOGO_ERRORS = Object.freeze({
  TYPE: "Only PNG, JPG or WebP logos are accepted.",
  SIZE: `The logo is larger than ${MAX_MB} MB. Choose a smaller file.`,
  SMALL: `The logo must be at least ${MIN_PX} × ${MIN_PX} pixels.`,
  UNREADABLE: "This logo could not be read. Choose another PNG, JPG or WebP file.",
  MISSING: "Choose a logo to upload.",
});

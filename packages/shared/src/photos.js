// Profile photo rules (decision 48, p3): the same limits and messages on the web and in the API.

export const PROFILE_PHOTO = Object.freeze({
  MAX_BYTES: 2 * 1024 * 1024, // 2 MB (bucket photos file_size_limit)
  MIN_PIXELS: 400, // both sides at least 400 px
  MAX_SHORT_SIDE: 1024, // the browser scales the short side down to this before upload
  TYPES: Object.freeze({ "image/jpeg": "jpg", "image/png": "png" }),
});

export const PHOTO_ERRORS = Object.freeze({
  TYPE: "Only JPG or PNG photos are accepted.",
  SIZE: "The photo is larger than 2 MB. Choose a smaller photo.",
  SMALL: "The photo must be at least 400 × 400 pixels.",
  UNREADABLE: "This photo could not be read. Choose another JPG or PNG.",
  MISSING: "Choose a photo to upload.",
});

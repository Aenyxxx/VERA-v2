import { PHOTO_ERRORS, PROFILE_PHOTO } from "@vera/shared";

export const PHOTO_ACCEPT = Object.keys(PROFILE_PHOTO.TYPES).join(","); // image/jpeg,image/png
// Item 78: built from the limits, so the text follows them: "JPG or PNG · up to 2 MB · at least 400 × 400 px"
const PHOTO_TYPE_NAMES = Object.values(PROFILE_PHOTO.TYPES).map((extension) => extension.toUpperCase()).join(" or ");
const PHOTO_MAX_MB = PROFILE_PHOTO.MAX_BYTES / (1024 * 1024);
export const PHOTO_RULES = `${PHOTO_TYPE_NAMES} · up to ${PHOTO_MAX_MB} MB · at least ${PROFILE_PHOTO.MIN_PIXELS} × ${PROFILE_PHOTO.MIN_PIXELS} px`;

/** Decision 48: the checks on the CHOSEN file (the API checks the uploaded one again). "" when it is fine. */
export function photoProblem(file) {
  if (!PROFILE_PHOTO.TYPES[file.type]) return PHOTO_ERRORS.TYPE;
  if (file.size > PROFILE_PHOTO.MAX_BYTES) return PHOTO_ERRORS.SIZE;
  return "";
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(PHOTO_ERRORS.UNREADABLE));
    image.src = url;
  });
}

/**
 * Decision 48: the photo as it is uploaded. The browser draws the image upright (a phone photo's rotation tag is
 * applied), checks the 400 × 400 minimum, scales the short side down to 1024 px, and saves it as a JPG on white.
 * Re-drawing drops all EXIF data (camera, GPS location), so none of it reaches the score sheet PDF the client receives
 * (item 92; it replaced the endorsement packet).
 * @param {File} file a file that passed photoProblem
 * @returns {Promise<{ blob: Blob, previewUrl: string }>} the caller revokes previewUrl
 * @throws {Error} with a PHOTO_ERRORS message
 */
export async function preparePhoto(file) {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(sourceUrl);
    const { naturalWidth: width, naturalHeight: height } = image;
    if (Math.min(width, height) < PROFILE_PHOTO.MIN_PIXELS) throw new Error(PHOTO_ERRORS.SMALL);

    const scale = Math.min(1, PROFILE_PHOTO.MAX_SHORT_SIDE / Math.min(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff"; // a PNG's transparent parts become white
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error(PHOTO_ERRORS.UNREADABLE);
    if (blob.size > PROFILE_PHOTO.MAX_BYTES) throw new Error(PHOTO_ERRORS.SIZE);
    return { blob, previewUrl: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

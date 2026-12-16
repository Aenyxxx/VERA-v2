import { COMPANY_LOGO, LOGO_ERRORS, PHOTO_ERRORS, PROFILE_PHOTO } from "@vera/shared";
import multer from "multer";

import { RESUME_TYPE_MESSAGE, resumeTypeOf } from "../lib/fileTypes.js";
import { imageInfo } from "../lib/imageInfo.js";
import { validationError } from "../lib/errors.js";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB (FR-PROF-01, FR-DOC-*)
const PDF_MAGIC = Buffer.from("%PDF");

/**
 * One PDF in field `field`, kept in memory, ≤ 10 MB, with a real PDF signature (TRD §10). Used for supporting
 * documents only; a resume goes through uploadResume (decision 43).
 * Multer size errors are turned into 400 by errorHandler.
 */
export function uploadPdf(field) {
  const single = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  }).single(field);

  return [
    single,
    (req, res, next) => {
      if (!req.file) throw validationError("Choose a PDF file to upload.");
      const looksLikePdf = req.file.buffer.subarray(0, 4).equals(PDF_MAGIC);
      if (req.file.mimetype !== "application/pdf" || !looksLikePdf) {
        throw validationError("Only PDF files are accepted. Save your document as a PDF and try again.");
      }
      next();
    },
  ];
}

/**
 * Decision 43: one RESUME in field `field`: PDF, Word (DOCX), JPG or PNG, in memory, ≤ 10 MB. The type comes from the
 * file's first bytes (lib/fileTypes.js), never from the browser's mimetype. Sets req.fileType = { mime, ext, label }.
 * Supporting documents keep uploadPdf (PDF only).
 */
export function uploadResume(field) {
  const single = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  }).single(field);

  return [
    single,
    (req, res, next) => {
      if (!req.file) throw validationError("Choose your resume file to upload.");
      const type = resumeTypeOf(req.file.buffer);
      if (!type) throw validationError(RESUME_TYPE_MESSAGE);
      req.fileType = type;
      next();
    },
  ];
}

/**
 * Decision 48: one JPG or PNG photo in field `field`, in memory, ≤ 2 MB, with matching magic bytes, at least
 * 400 × 400 px. Multer errors get photo messages here (errorHandler's multer messages are for PDFs).
 * Sets req.image = { mime, ext, width, height }.
 */
export function uploadImage(field) {
  const single = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: PROFILE_PHOTO.MAX_BYTES, files: 1 },
  }).single(field);

  return [
    (req, res, next) =>
      single(req, res, (err) => {
        if (err instanceof multer.MulterError) {
          return next(validationError(err.code === "LIMIT_FILE_SIZE" ? PHOTO_ERRORS.SIZE : PHOTO_ERRORS.MISSING));
        }
        return next(err);
      }),
    (req, res, next) => {
      if (!req.file) throw validationError(PHOTO_ERRORS.MISSING);
      const info = imageInfo(req.file.buffer);
      if (!PROFILE_PHOTO.TYPES[req.file.mimetype] || !info || info.mime !== req.file.mimetype) {
        throw validationError(PHOTO_ERRORS.TYPE);
      }
      if (info.width < PROFILE_PHOTO.MIN_PIXELS || info.height < PROFILE_PHOTO.MIN_PIXELS) {
        throw validationError(PHOTO_ERRORS.SMALL);
      }
      req.image = info;
      next();
    },
  ];
}

/**
 * Item 82: one company logo in field `field`, in memory, ≤ 1 MB, PNG / JPG / WebP, at least 64 × 64 px. The type comes
 * from the file's bytes only (lib/imageInfo.js): the file name and the browser's mimetype are ignored, so an SVG, an
 * HTML page or any other file renamed .png is refused. Sets req.image = { mime, ext, width, height }.
 */
export function uploadLogo(field) {
  const single = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: COMPANY_LOGO.MAX_BYTES, files: 1 },
  }).single(field);

  return [
    (req, res, next) =>
      single(req, res, (err) => {
        if (err instanceof multer.MulterError) {
          return next(validationError(err.code === "LIMIT_FILE_SIZE" ? LOGO_ERRORS.SIZE : LOGO_ERRORS.MISSING));
        }
        return next(err);
      }),
    (req, res, next) => {
      if (!req.file) throw validationError(LOGO_ERRORS.MISSING);
      const info = imageInfo(req.file.buffer);
      if (!info || !COMPANY_LOGO.TYPES[info.mime]) throw validationError(LOGO_ERRORS.TYPE);
      if (info.width < COMPANY_LOGO.MIN_PIXELS || info.height < COMPANY_LOGO.MIN_PIXELS) {
        throw validationError(LOGO_ERRORS.SMALL);
      }
      req.image = info;
      next();
    },
  ];
}

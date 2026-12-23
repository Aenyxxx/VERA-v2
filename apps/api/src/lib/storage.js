// Supabase Storage (private buckets: resumes, documents, endorsements, photos). Tables store the path only.
// Item 92: nothing writes to `endorsements` (the packet was never stored and is removed); old files stay untouched.
import { isConnectionProblem } from "./connectionErrors.js";
import { AppError, connectionProblem } from "./errors.js";
import { logger } from "./logger.js";
import { supabaseAdmin } from "./supabaseAdmin.js";

// Item 87: the request never got a storage answer (network, timeout: StorageUnknownError) or storage itself failed
// (5xx) → 503 "Connection problem". Any other refusal stays the 500 below.
const failedOnNetwork = (error) => error?.name === "StorageUnknownError" || Number(error?.status) >= 500 || isConnectionProblem(error);
// Storage's "Object not found" (statusCode "404"; HTTP 400 or 404 depending on the storage version).
const isMissing = (error) => String(error?.statusCode) === "404" || Number(error?.status) === 404;

function fail(action, error) {
  // Item 87: class and codes only (rule 9): no message, path or link (paths contain user and applicant ids).
  logger.error({ action, name: error?.name, status: error?.status, statusCode: error?.statusCode }, "storage error");
  if (failedOnNetwork(error)) return connectionProblem();
  return new AppError(500, "INTERNAL", "The file could not be saved. Please try again.");
}

export async function uploadFile(bucket, path, buffer, contentType = "application/pdf") {
  const { error } = await supabaseAdmin.storage.from(bucket).upload(path, buffer, { contentType, upsert: false });
  if (error) throw fail("upload", error);
}

/**
 * Item 87: copies a file inside the bucket (the draft resume stays where it is until the save has committed). A
 * missing source throws an error with `fileMissing: true`, so the caller can say what to do (upload again).
 */
export async function copyFile(bucket, from, to) {
  const { error } = await supabaseAdmin.storage.from(bucket).copy(from, to);
  if (!error) return;
  if (isMissing(error)) {
    logger.warn({ action: "copy", status: error.status, statusCode: error.statusCode }, "storage: source file not found");
    throw Object.assign(new AppError(404, "NOT_FOUND", "The file was not found."), { fileMissing: true });
  }
  throw fail("copy", error);
}

export async function removeFiles(bucket, paths) {
  if (paths.length === 0) return;
  const { error } = await supabaseAdmin.storage.from(bucket).remove(paths);
  if (error) throw fail("remove", error);
}

/** A private file's bytes, read by the API itself (the score sheet PDF's photo and resume, item 92; never a link). */
export async function downloadFile(bucket, path) {
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(path);
  if (error) throw fail("download", error);
  return Buffer.from(await data.arrayBuffer());
}

/** Short-lived link to a private file (TRD §10: 10 minutes), returned only after an ownership/role check. */
export async function signedUrl(bucket, path, seconds = 600) {
  const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUrl(path, seconds);
  if (error) throw fail("signed-url", error);
  return data.signedUrl;
}

/** Decision 48: many short-lived links in ONE storage call (avatar discs on HR lists). Returns Map path → URL. */
export async function signedUrls(bucket, paths, seconds = 600) {
  if (paths.length === 0) return new Map();
  const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUrls(paths, seconds);
  if (error) throw fail("signed-urls", error);
  return new Map(data.filter((item) => !item.error && item.signedUrl).map((item) => [item.path, item.signedUrl]));
}

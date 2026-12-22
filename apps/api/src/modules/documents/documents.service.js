import { randomUUID } from "node:crypto";

import { DOCUMENT_TYPE_LABELS, MULTI_DOCUMENT_TYPES, NOTIFICATION_TYPE as N } from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import { notifyStaff } from "../../domain/notify.js";
import { commitUnknown } from "../../lib/connectionErrors.js";
import { notFound, validationError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { removeFiles, signedUrl, uploadFile } from "../../lib/storage.js";
import { lockApplicant } from "../applications/applications.repository.js";

import {
  deleteUnusedDocuments,
  findApplicantId,
  findApplicantName,
  findCurrentDocument,
  findDocumentByPath,
  fulfilPendingRequests,
  insertDocument,
  listCurrentDocuments,
  listMyRequests,
  retireDocument,
  retireDocumentsOfType,
} from "./documents.repository.js";

const BUCKET = "documents";

async function requireApplicantId(userId) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw notFound("Your profile is not set up yet.");
  return applicantId;
}

export async function listDocuments(userId) {
  return listCurrentDocuments(await requireApplicantId(userId));
}

/**
 * Upload a supporting document (FR-DOC-01/02) or re-upload one (FR-DOC-04).
 * One current document per type, except certificate/other, which are replaced only through their own row.
 * The file is stored before the transaction and removed again if the transaction fails.
 * Oct 19 change 7: the replaced row is deleted in the same transaction when nothing needs it (deleteUnusedDocuments),
 * and its file is removed after the commit; a failed file removal is only logged (ids), never rolled back.
 * Item 87: a lost COMMIT answer is settled by a read (saved → the normal answer; else the new file is kept, 503).
 */
export async function uploadDocument({ userId, file, documentType, label, replacesDocumentId }) {
  const applicantId = await requireApplicantId(userId);

  if (replacesDocumentId) {
    const old = await findCurrentDocument(applicantId, replacesDocumentId);
    if (!old) throw notFound("That document was not found.");
    if (old.documentType !== documentType) throw validationError("A re-upload must be the same document type.");
  }

  const filePath = `${applicantId}/${randomUUID()}.pdf`;
  await uploadFile(BUCKET, filePath, file.buffer);

  let result;
  try {
    result = await withTransaction(userId, async (client) => {
      // DATABASE_SCHEMA §8: the applicant lock that apply takes before it links current documents, so a document is
      // never linked to an application while it is being replaced and deleted.
      await lockApplicant(client, applicantId);
      let retiredIds = [];
      if (replacesDocumentId) retiredIds = await retireDocument(client, applicantId, replacesDocumentId);
      else if (!MULTI_DOCUMENT_TYPES.includes(documentType)) retiredIds = await retireDocumentsOfType(client, applicantId, documentType);

      const document = await insertDocument(client, {
        applicantId,
        documentType,
        label,
        filePath,
        fileName: file.originalname.slice(0, 255),
        fileSizeBytes: file.size,
      });

      // FR-DOC-03: the upload fulfils a pending request for this type; HR is told it is ready to verify.
      const fulfilled = await fulfilPendingRequests(client, {
        applicantId,
        documentType,
        documentId: document.documentId,
        replacesDocumentId,
        multi: MULTI_DOCUMENT_TYPES.includes(documentType),
      });
      if (fulfilled.length > 0) {
        const applicantName = await findApplicantName(applicantId, client);
        for (const request of fulfilled) {
          await notifyStaff(client, {
            type: N.HR_DOCUMENT_UPLOADED,
            applicationId: request.applicationId,
            vars: { applicantName, documentLabel: DOCUMENT_TYPE_LABELS[documentType], jobTitle: request.jobTitle },
            linkPath: `/admin/screening/${request.vacancyId}/${request.applicationId}`,
          });
        }
      }
      // Last: the request fulfilment above may point at the replaced row (target_document_id), which then stays.
      const deleted = await deleteUnusedDocuments(client, retiredIds);
      return { document, deleted };
    });
  } catch (error) {
    if (!commitUnknown(error)) {
      await removeFiles(BUCKET, [filePath]).catch(() => {});
      throw error;
    }
    // Item 87: the COMMIT answer was lost. Never remove the new file: read whether a document row points at it.
    const saved = await findDocumentByPath(applicantId, filePath).catch(() => null);
    if (!saved) {
      logger.warn({ applicantId }, "document save unknown: new file kept");
      throw error; // 503 "check if it was saved"
    }
    // Saved. Which replaced rows the lost transaction deleted is not known any more: their files stay (unreferenced).
    logger.warn({ applicantId, documentId: saved.documentId }, "document saved after a lost answer; replaced files kept");
    result = { document: saved, deleted: [] };
  }

  if (result.deleted.length > 0) {
    try {
      await removeFiles(BUCKET, result.deleted.map((d) => d.filePath));
    } catch {
      logger.error({ documentIds: result.deleted.map((d) => d.documentId) }, "replaced document file not removed from storage");
    }
  }
  return result.document;
}

/** Signed link (10 min) to one of the applicant's own current documents. */
export async function getDocumentUrl(userId, documentId) {
  const document = await findCurrentDocument(await requireApplicantId(userId), documentId);
  if (!document) throw notFound("That document was not found.");
  return { url: await signedUrl(BUCKET, document.filePath) };
}

/** GET /api/applicant/document-requests (FR-DOC-03): pending requests with reason and deadline, then history. */
export async function listDocumentRequests(userId) {
  return listMyRequests(await requireApplicantId(userId));
}

import { DOCUMENT_TYPE, DOCUMENT_TYPE_LABELS, MULTI_DOCUMENT_TYPES, SUPPORTING_DOCUMENT_TYPES } from "@vera/shared";
import { Info, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { FileDropzone } from "@/components/shared/FileDropzone";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { useUploadDocument } from "./api";

/**
 * Upload or re-upload a supporting document (from the legacy UploadDocumentModal; FR-DOC-01/04).
 * One current document per type, except Certificate/Other (several, each with a label): uploading a
 * single-instance type the applicant already has replaces it. `replacing` = the row being re-uploaded;
 * `initialType` pre-selects the type an HR request asked for (FR-DOC-03). Decision 49: Upload document asks first.
 */
export function UploadDocumentDialog({ open, onOpenChange, documents = [], replacing = null, initialType = "" }) {
  const upload = useUploadDocument();
  const [documentType, setDocumentType] = useState(replacing?.documentType ?? initialType);
  const [label, setLabel] = useState(replacing?.label ?? "");
  const [file, setFile] = useState(null);
  const [labelError, setLabelError] = useState("");

  const typeLabel = DOCUMENT_TYPE_LABELS[documentType];
  const isMulti = MULTI_DOCUMENT_TYPES.includes(documentType);
  const willReplace = Boolean(replacing) || (!isMulti && documents.some((d) => d.documentType === documentType));
  const confirm = useConfirmedSubmit(send);

  function submit(event) {
    event.preventDefault();
    if (documentType === DOCUMENT_TYPE.OTHER && !label.trim()) {
      setLabelError("Name this document");
      return;
    }
    confirm.ask({ file });
  }

  function send() {
    upload.mutate(
      { file, documentType, label: label.trim(), replacesDocumentId: replacing?.documentId },
      {
        onSuccess: () => {
          toast.success("Document uploaded");
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{replacing ? `Re-upload ${typeLabel}` : "Upload document"}</DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="documentType">Document type</Label>
            <select
              id="documentType"
              className={SELECT_CLASS}
              value={documentType}
              disabled={Boolean(replacing) || upload.isPending}
              onChange={(event) => {
                setDocumentType(event.target.value);
                setLabelError("");
              }}
            >
              <option value="">Select a document type</option>
              {SUPPORTING_DOCUMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {DOCUMENT_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>

          {isMulti && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="documentLabel">
                {documentType === DOCUMENT_TYPE.OTHER ? "Document name" : "Certificate name (optional)"}
              </Label>
              <Input
                id="documentLabel"
                value={label}
                maxLength={100}
                placeholder={documentType === DOCUMENT_TYPE.OTHER ? "e.g. Barangay residency certificate" : "e.g. Food safety training"}
                aria-invalid={Boolean(labelError)}
                aria-describedby={labelError ? "documentLabel-error" : undefined}
                onChange={(event) => {
                  setLabel(event.target.value);
                  setLabelError("");
                }}
              />
              <FieldError id="documentLabel-error" message={labelError} />
            </div>
          )}

          {documentType && willReplace && (
            <p className="flex gap-3 rounded-lg bg-info-soft px-4 py-3 text-body text-info ring-1 ring-info/15">
              <Info className="size-5 shrink-0" aria-hidden="true" />
              This replaces your current {typeLabel}; it will need verification again.
            </p>
          )}

          {documentType && (
            <FileDropzone
              title="Choose the PDF"
              description="Upload your document as a PDF, up to 10 MB."
              hideFormatNote
              busy={upload.isPending}
              busyText="Uploading…"
              error={upload.error?.message}
              onFile={setFile}
            />
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={upload.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!documentType || !file || upload.isPending}>
              {upload.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Upload document
            </Button>
          </DialogFooter>
        </form>
        <ConfirmDialog
          {...confirm.confirmProps}
          title={`Upload ${typeLabel ?? "this document"}?`}
          description={
            willReplace
              ? `${confirm.values?.file?.name ?? "The file"} replaces your current ${typeLabel}; it will need verification again.`
              : `${confirm.values?.file?.name ?? "The file"} is added to your documents. The agency verifies each document.`
          }
          confirmLabel="Upload"
        />
      </DialogContent>
    </Dialog>
  );
}

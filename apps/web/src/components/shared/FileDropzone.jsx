import { FileText, Loader2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { pdfProblem } from "@/lib/files";
import { cn } from "@/lib/utils";

/**
 * Upload area: drag and drop or "Choose file", ≤ 10 MB (UI_GUIDELINES §3 file upload). PDF only by default (supporting
 * documents); decision 43: the resume dropzones pass lib/files.js RESUME_UPLOAD (PDF, DOCX, JPG, PNG) as
 * `accept` / `problem` / `formatNote` / `inputLabel`.
 * Calls onFile(file) as soon as a valid file is chosen. `busy` shows the upload/parsing state; `error`
 * shows the server's message (e.g. a scanned PDF). `hideFormatNote` drops the appended "PDF only, up to 10 MB." when
 * the description already says it (decision 35).
 */
export function FileDropzone({
  title,
  description,
  busy = false,
  busyText = "Uploading…",
  error,
  onFile,
  hideFormatNote = false,
  accept = "application/pdf,.pdf",
  problem: checkFile = pdfProblem,
  formatNote = "PDF only, up to 10 MB.",
  inputLabel = "Choose a PDF file",
}) {
  const inputId = useId();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState("");
  const [fileName, setFileName] = useState("");

  function choose(file) {
    if (!file || busy) return;
    const problem = checkFile(file);
    setLocalError(problem);
    setFileName(file.name);
    if (!problem) onFile(file);
  }

  const message = localError || error;

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        choose(event.dataTransfer.files[0]);
      }}
      className={cn(
        "flex flex-col items-center rounded-xl border-2 border-dashed border-primary/40 bg-surface-blue px-4 py-10 text-center transition-colors duration-150 hover:border-primary sm:px-6",
        dragging && "border-primary bg-primary-soft",
        message && "border-error hover:border-error",
      )}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-primary-soft text-primary ring-4 ring-card">
        {busy ? <Loader2 className="size-6 animate-spin" aria-hidden="true" /> : <FileText className="size-6" aria-hidden="true" />}
      </span>

      <p className="mt-4 font-heading text-card-title font-bold text-heading">{busy ? busyText : title}</p>
      {!busy && <p className="mt-1 text-body text-muted-foreground">{hideFormatNote ? description : `${description} ${formatNote}`}</p>}
      {fileName && !message && <p className="mt-2 text-body-sm font-medium text-heading">{fileName}</p>}

      {message && (
        <p role="alert" className="mt-3 max-w-md text-body text-error">
          {message}
        </p>
      )}

      <label htmlFor={inputId} className="sr-only">
        {inputLabel}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          choose(event.target.files[0]);
          event.target.value = ""; // allow choosing the same file again after an error
        }}
      />
      <Button type="button" className="mt-5" disabled={busy} onClick={() => inputRef.current?.click()}>
        <Upload aria-hidden="true" />
        {fileName ? "Choose another file" : "Choose file"}
      </Button>
    </div>
  );
}

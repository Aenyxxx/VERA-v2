import { CheckCircle2, FileImage, FileText, FileType2, Lightbulb, RefreshCw, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

import { captureChecklist } from "./checklist";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** How the file was read, in words, and its icon. */
function fileKind({ source, mimeType }) {
  if (source === "ocr" && mimeType === "application/pdf") return { label: "Scanned PDF (read by OCR)", icon: FileImage };
  if (source === "ocr") return { label: "Image (read by OCR)", icon: FileImage };
  if (source === "docx" || mimeType === DOCX) return { label: "Word document", icon: FileType2 };
  return { label: "PDF", icon: FileText };
}

/** Strip punctuation so "Kabayam," matches the OCR word "Kabayam". */
const bare = (token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** The text VERA read, with every low-confidence OCR word marked (yellow). */
function ReadText({ text, lowWords }) {
  const lowest = new Map();
  for (const word of lowWords) {
    const key = bare(word.text);
    if (key && (!lowest.has(key) || word.confidence < lowest.get(key))) lowest.set(key, word.confidence);
  }
  return (
    <div
      role="region"
      aria-label="What we read"
      tabIndex={0}
      className="max-h-80 overflow-y-auto rounded-lg bg-surface-subtle p-3 text-body-sm whitespace-pre-wrap text-heading ring-1 ring-border outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      {text.split(/(\s+)/).map((token, i) => {
        const confidence = lowest.get(bare(token));
        return confidence === undefined ? (
          token
        ) : (
          <mark key={i} title={`Low confidence (${confidence}%)`} className="rounded-sm bg-warning-soft px-0.5 text-heading">
            {token}
          </mark>
        );
      })}
    </div>
  );
}

/**
 * Capture check (decision 43, p2): after a resume is read, before the details are reviewed. The file and how it was read
 * (PDF, Word, or OCR for an image / scanned PDF), "What we read" with low-confidence OCR words highlighted, the
 * checklist with Completeness % (equal weight per item shown, A21), scan tips for OCR reads, and Replace file.
 * `capture` = the parse response's capture block. `onContinue` is optional (the Replace dialog has its own button).
 */
export function CaptureCheck({ capture, onReplace, onContinue, continueLabel = "Review extracted details", disabled = false }) {
  const kind = fileKind(capture);
  const KindIcon = kind.icon;
  const { items, completeness } = captureChecklist(capture);
  const ocr = capture.source === "ocr" ? capture.ocr : null;
  const details = [
    kind.label,
    capture.pageCount ? `${capture.pageCount} ${capture.pageCount === 1 ? "page" : "pages"}` : null,
    formatBytes(capture.fileSizeBytes),
  ].filter(Boolean);

  return (
    <section aria-labelledby="capture-check-title" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="capture-check-title" className="font-heading text-card-title font-bold text-heading">
          Check your file
        </h2>
        <div className="flex min-w-48 flex-col gap-1">
          <span className="text-body-sm font-semibold text-heading">Completeness {completeness}%</span>
          <div
            role="progressbar"
            aria-label="Completeness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={completeness}
            className="h-2 overflow-hidden rounded-full bg-surface-subtle"
          >
            <div className={cn("h-full rounded-full", completeness === 100 ? "bg-success" : "bg-primary")} style={{ width: `${completeness}%` }} />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-xl bg-surface-blue p-4 ring-1 ring-border">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary" aria-hidden="true">
          <KindIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-heading">{capture.fileName}</p>
          <p className="text-body-sm text-muted-foreground">{details.join(" · ")}</p>
          {ocr && <p className="text-body-sm text-muted-foreground">Read with {ocr.meanConfidence}% average confidence.</p>}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-body font-semibold text-heading">What we read</h3>
        {ocr && ocr.lowConfidenceWords.length > 0 && (
          <p className="text-body-sm text-muted-foreground">Highlighted words were hard to read. Check them in the next step.</p>
        )}
        <ReadText text={capture.text} lowWords={ocr?.lowConfidenceWords ?? []} />
      </div>

      <ul aria-label="Checklist" className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-2 text-body">
            {item.ok ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            )}
            <span>
              {item.label}
              <span className="sr-only">{item.ok ? ": found" : ": not found"}</span>
              {!item.ok && item.key !== "lowConfidence" && (
                <span className="text-muted-foreground"> — {item.hint ?? "you can add it in the next step."}</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      {ocr && (
        <div className="flex gap-3 rounded-xl bg-info-soft p-4 text-body text-info ring-1 ring-info/15">
          <Lightbulb className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">For a cleaner scan</p>
            <ul className="mt-1 list-disc pl-5 text-body-sm text-text">
              <li>Use good, even light and avoid shadows.</li>
              <li>Lay the page flat and fill the photo with it, straight on.</li>
              <li>Scan at 300 dpi, or upload the original PDF or Word file if you have it.</li>
            </ul>
          </div>
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" disabled={disabled} onClick={onReplace}>
          <RefreshCw aria-hidden="true" />
          Replace file
        </Button>
        {onContinue && (
          <Button type="button" disabled={disabled} onClick={onContinue}>
            {continueLabel}
          </Button>
        )}
      </div>
    </section>
  );
}

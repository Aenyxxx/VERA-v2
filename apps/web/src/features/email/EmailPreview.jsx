import { Loader2 } from "lucide-react";

/**
 * Item 65: the email exactly as sent (subject, then the text with the footer), from the server's renderEmail with sample
 * values. `preview` is the useEmailPreview query; `blocked` = the draft has errors, so no preview is shown for it;
 * `updating` = the draft changed and the new preview is on its way.
 */
export function EmailPreview({ preview, blocked, updating }) {
  return (
    <section aria-labelledby="email-preview-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id="email-preview-heading" className="font-heading text-body font-bold text-heading">
          Preview (as sent, with sample values)
        </h3>
        {!blocked && (updating || preview.isFetching) && (
          <span className="flex items-center gap-1 text-body-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Updating…
          </span>
        )}
      </div>
      {blocked ? (
        <p className="rounded-md bg-surface-subtle px-3 py-2 text-body-sm text-muted-foreground">Fix the text above to see the preview.</p>
      ) : preview.isError ? (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body-sm text-error">
          {preview.error.message}
        </p>
      ) : (
        preview.data && (
          <div className="flex flex-col gap-1 rounded-md ring-1 ring-border/80">
            <p className="border-b border-border/70 px-3 py-2 text-body font-semibold text-heading" aria-label="Preview subject">
              {preview.data.subject}
            </p>
            <pre aria-label="Preview message" className="px-3 py-2 font-sans text-body-sm whitespace-pre-wrap text-text">
              {preview.data.text}
            </pre>
          </div>
        )
      )}
    </section>
  );
}

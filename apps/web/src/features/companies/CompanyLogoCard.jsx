import { STAFF_ROLES } from "@vera/shared";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";

import { CompanyAvatar } from "./CompanyAvatar";
import {
  LOGO_ACCEPT,
  LOGO_RULES,
  logoProblem,
  useCompanyLogos,
  useRemoveCompanyLogo,
  useSignedInRole,
  useUploadCompanyLogo,
} from "./logo";

/**
 * Item 82: the company logo in the company window (HR and admin only; nothing renders for any other role). Upload
 * logo / Replace logo opens the file picker; the chosen file is checked in the browser (type, size, readable, minimum
 * pixels: the shared LOGO_ERRORS messages, nothing sent) and saved only after a confirm (decision 49). Remove logo
 * asks first too. Staff avatars and the client's header show the logo; applicants never see it (rule 4).
 */
export function CompanyLogoCard({ company }) {
  const role = useSignedInRole();
  if (!STAFF_ROLES.includes(role)) return null;
  return <LogoCard company={company} />;
}

function LogoCard({ company }) {
  const inputId = useId();
  const inputRef = useRef(null);
  const logos = useCompanyLogos();
  const upload = useUploadCompanyLogo(company.companyId);
  const remove = useRemoveCompanyLogo(company.companyId);
  const [chosen, setChosen] = useState(null); // { file, previewUrl } waiting for the confirm
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(null); // "upload" | "remove"

  // Free the preview URL when it is replaced or the card closes.
  useEffect(() => () => chosen && URL.revokeObjectURL(chosen.previewUrl), [chosen]);

  const hasLogo = Boolean(logos.data?.[company.companyId]);
  const busy = checking || upload.isPending || remove.isPending;

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = ""; // the same file can be chosen again
    if (!file) return;
    setChecking(true);
    const issue = await logoProblem(file);
    setChecking(false);
    setProblem(issue);
    if (issue) return;
    setChosen({ file, previewUrl: URL.createObjectURL(file) });
    setConfirming("upload");
  }

  function closeConfirm() {
    upload.reset();
    remove.reset();
    setConfirming(null);
    setChosen(null);
  }

  return (
    <section aria-labelledby={`${inputId}-title`} className="overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80">
      <h3 id={`${inputId}-title`} className="bg-surface-subtle px-4 py-3 font-heading text-body font-bold text-heading">
        Company logo
      </h3>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <CompanyAvatar name={company.companyName} companyId={company.companyId} className="size-16 text-body" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-body-sm text-muted-foreground">
            Shown to agency staff and to this company&apos;s client account. Applicants never see it.
          </p>
          <p className="text-body-sm text-muted-foreground">{LOGO_RULES}</p>
          <label htmlFor={inputId} className="sr-only">
            Choose a company logo
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={LOGO_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            disabled={busy}
            aria-invalid={Boolean(problem)}
            aria-describedby={problem ? `${inputId}-error` : undefined}
            onChange={choose}
          />
          {problem && (
            <p id={`${inputId}-error`} role="alert" className="text-body-sm text-error">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
              {checking ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ImageUp aria-hidden="true" />}
              {hasLogo ? "Replace logo" : "Upload logo"}
            </Button>
            {hasLogo && (
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming("remove")}>
                <Trash2 aria-hidden="true" />
                Remove logo
              </Button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming === "upload" && Boolean(chosen)}
        onOpenChange={(open) => !open && closeConfirm()}
        title={`Save this logo for ${company.companyName}?`}
        description="It replaces the current logo on agency screens and in the client's header. Applicants never see it."
        confirmLabel="Save logo"
        pending={upload.isPending}
        error={upload.error?.message}
        onConfirm={() =>
          upload.mutate(chosen.file, {
            onSuccess: () => {
              toast.success("Logo saved"); // { url: null } too: the logo is saved and the refetch brings its link
              closeConfirm();
            },
          })
        }
      >
        {chosen && (
          <img
            src={chosen.previewUrl}
            alt="Chosen logo preview"
            className="mx-auto size-24 rounded-lg bg-white object-contain ring-1 ring-border/80"
          />
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "remove"}
        onOpenChange={(open) => !open && closeConfirm()}
        title={`Remove the logo of ${company.companyName}?`}
        description="The company's initials are shown instead. You can upload a logo again at any time."
        confirmLabel="Remove logo"
        destructive
        pending={remove.isPending}
        error={remove.error?.message}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success("Logo removed");
              closeConfirm();
            },
          })
        }
      />
    </section>
  );
}

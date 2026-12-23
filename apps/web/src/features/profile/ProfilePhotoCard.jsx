import { ImageUp, Loader2, Trash2, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { useProfile, useProfilePhoto, useRemoveProfilePhoto, useUploadProfilePhoto } from "./api";
import { initials as initialsOf } from "./initials";
import { PHOTO_ACCEPT, PHOTO_RULES, photoProblem, preparePhoto } from "./photo";
import { PhotoRequirementsDialog } from "./PhotoRequirementsDialog";
import { usePhotoRequirements } from "./usePhotoRequirements";

/**
 * Decision 48 (p3): the applicant's profile photo on My Profile. Choose or drop a JPG or PNG (≤ 2 MB, ≥ 400 × 400 px);
 * the browser prepares it (upright, EXIF removed, JPG) and shows it in the avatar; Upload photo saves it after a
 * confirm (decision 49). Remove (confirm) brings the initials back. The photo appears on the score sheet PDF (item 92;
 * it replaced the endorsement packet) and the printable endorsement the client receives, and in HR's lists.
 * Item 78: browse and a drop first show the Photo requirements card (browse → Choose photo opens the file picker; a
 * dropped photo waits for Use this photo). The hidden input is out of the Tab order; a file reaching it another way
 * opens the card holding it.
 */
export function ProfilePhotoCard() {
  const inputId = useId();
  const inputRef = useRef(null);
  const profile = useProfile();
  const photo = useProfilePhoto();
  const upload = useUploadProfilePhoto();
  const remove = useRemoveProfilePhoto();
  const [chosen, setChosen] = useState(null); // { blob, previewUrl } waiting for Upload photo
  const [problem, setProblem] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState(null); // "upload" | "remove"

  // Free the preview URL when it is replaced or the card closes.
  useEffect(() => () => chosen && URL.revokeObjectURL(chosen.previewUrl), [chosen]);

  async function choose(file) {
    if (!file || preparing) return;
    const issue = photoProblem(file);
    if (issue) {
      setProblem(issue);
      setChosen(null);
      return;
    }
    setPreparing(true);
    try {
      setChosen(await preparePhoto(file));
      setProblem("");
    } catch (error) {
      setProblem(error.message);
      setChosen(null);
    } finally {
      setPreparing(false);
    }
  }

  const requirements = usePhotoRequirements(inputRef, choose);

  function closeConfirm() {
    upload.reset();
    remove.reset();
    setConfirming(null);
  }

  if (profile.isPending || photo.isPending) {
    return (
      <section className="flex items-center gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6" aria-busy="true">
        <Skeleton className="size-20 rounded-full" />
        <Skeleton className="h-24 flex-1" />
      </section>
    );
  }

  const storedUrl = photo.data?.url ?? null;
  const shownUrl = chosen?.previewUrl ?? storedUrl;
  const busy = preparing || upload.isPending || remove.isPending;

  return (
    <section aria-labelledby="profile-photo-title" className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <Avatar className="size-20 sm:size-24">
          {shownUrl ? (
            <img
              src={shownUrl}
              alt={chosen ? "Chosen photo preview" : "Your profile photo"}
              className="size-full rounded-full object-cover"
            />
          ) : (
            <AvatarFallback className="bg-nav font-heading text-section-title font-bold text-white">
              {profile.data ? initialsOf(profile.data.firstName, profile.data.lastName) : ""}
            </AvatarFallback>
          )}
        </Avatar>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div>
            <h2 id="profile-photo-title" className="text-card-title font-bold">
              Profile photo
            </h2>
            <p className="text-body-sm text-muted-foreground">
              A clear, front-facing photo with a plain background. It appears on your endorsement form.
            </p>
          </div>

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files[0];
              if (file && !preparing) requirements.open(file); // item 78: held until "Use this photo"
            }}
            className={cn(
              "flex flex-col items-center gap-1 rounded-xl border-2 border-dashed border-primary/40 bg-surface-blue px-4 py-5 text-center transition-colors duration-150 hover:border-primary",
              dragging && "border-primary bg-primary-soft",
              problem && "border-error hover:border-error",
            )}
          >
            {preparing ? (
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
            ) : (
              <ImageUp className="size-5 text-primary" aria-hidden="true" />
            )}
            <p className="text-body text-heading">
              Drop a photo here or{" "}
              <button
                type="button"
                className="font-semibold text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
                disabled={busy}
                onClick={() => requirements.open()}
              >
                browse
              </button>
            </p>
            <p className="text-body-sm text-muted-foreground">{PHOTO_RULES}</p>
            <label htmlFor={inputId} className="sr-only">
              Choose a profile photo
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept={PHOTO_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              disabled={busy}
              aria-invalid={Boolean(problem)}
              aria-describedby={problem ? `${inputId}-error` : undefined}
              onChange={requirements.onInputChange}
            />
          </div>
          {problem && (
            <p id={`${inputId}-error`} role="alert" className="text-body-sm text-error">
              {problem}
            </p>
          )}
          {photo.isError && <p className="text-body-sm text-muted-foreground">Your photo could not be loaded. Refresh to try again.</p>}

          <div className="flex flex-wrap gap-3">
            <Button type="button" disabled={!chosen || busy} onClick={() => setConfirming("upload")}>
              <Upload aria-hidden="true" />
              Upload photo
            </Button>
            {chosen && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setChosen(null)}>
                Cancel
              </Button>
            )}
            {!chosen && storedUrl && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirming("remove")}>
                <Trash2 aria-hidden="true" />
                Remove
              </Button>
            )}
          </div>
        </div>
      </div>

      <PhotoRequirementsDialog {...requirements.dialogProps} />
      <ConfirmDialog
        open={confirming === "upload"}
        onOpenChange={(open) => !open && closeConfirm()}
        title="Upload this photo?"
        description="It replaces your current photo and appears on your endorsement form."
        confirmLabel="Upload photo"
        pending={upload.isPending}
        error={upload.error?.message}
        onConfirm={() =>
          upload.mutate(chosen.blob, {
            onSuccess: () => {
              toast.success("Photo saved");
              setChosen(null);
              setConfirming(null);
            },
          })
        }
      />
      <ConfirmDialog
        open={confirming === "remove"}
        onOpenChange={(open) => !open && closeConfirm()}
        title="Remove your photo?"
        description="Your initials are shown instead. You can upload a new photo at any time."
        confirmLabel="Remove photo"
        destructive
        pending={remove.isPending}
        error={remove.error?.message}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success("Photo removed");
              setConfirming(null);
            },
          })
        }
      />
    </section>
  );
}

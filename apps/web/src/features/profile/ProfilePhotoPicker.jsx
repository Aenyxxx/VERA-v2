import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FieldError } from "@/components/shared/FieldError";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

import { PHOTO_ACCEPT, PHOTO_RULES, photoProblem, preparePhoto } from "./photo";

/**
 * Setup's profile photo (decision 35, made real by decision 48): the initials avatar and an "Upload photo" button.
 * The chosen photo is checked (JPG or PNG, ≤ 2 MB, ≥ 400 × 400 px), prepared by the browser, previewed in the avatar,
 * and handed to Setup through onChange(blob | null). Nothing is sent here: Setup uploads it after Confirm profile
 * (the profile must exist first).
 */
export function ProfilePhotoPicker({ initials, onChange, disabled = false }) {
  const inputRef = useRef(null);
  const [chosen, setChosen] = useState(null); // { blob, previewUrl }
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);

  // Free the preview URL when it is replaced or the page closes.
  useEffect(() => () => chosen && URL.revokeObjectURL(chosen.previewUrl), [chosen]);

  function keep(next) {
    setChosen(next);
    onChange?.(next?.blob ?? null);
  }

  async function choose(file) {
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setPreparing(true);
    try {
      keep(await preparePhoto(file));
      setError("");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar className="size-20">
        {chosen ? (
          <img src={chosen.previewUrl} alt="Profile photo preview" className="size-full rounded-full object-cover" />
        ) : (
          <AvatarFallback className="bg-nav font-heading text-section-title font-bold text-white">{initials}</AvatarFallback>
        )}
      </Avatar>
      <div className="flex flex-col items-start gap-1">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={disabled || preparing} onClick={() => inputRef.current?.click()}>
            <Camera aria-hidden="true" />
            Upload photo
          </Button>
          {chosen && (
            <Button type="button" variant="ghost" disabled={disabled} onClick={() => keep(null)}>
              Remove
            </Button>
          )}
        </div>
        <p className="text-body-sm text-muted-foreground">{PHOTO_RULES}. Saved with your profile.</p>
        <label htmlFor="profile-photo" className="sr-only">
          Choose a profile photo
        </label>
        <input
          ref={inputRef}
          id="profile-photo"
          type="file"
          accept={PHOTO_ACCEPT}
          className="sr-only"
          disabled={disabled || preparing}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "profile-photo-error" : undefined}
          onChange={(event) => {
            choose(event.target.files[0]);
            event.target.value = ""; // allow choosing the same file again
          }}
        />
        <FieldError id="profile-photo-error" message={error} />
      </div>
    </div>
  );
}

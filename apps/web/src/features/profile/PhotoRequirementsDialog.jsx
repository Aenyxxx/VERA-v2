import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

import { PHOTO_RULES } from "./photo";

// Item 78 (adviser revision): what a profile photo for an endorsement should look like. VERA shows these lines; it
// does not check the picture itself (only the type, size and pixels, decision 48). The last line comes from the limits.
const REQUIREMENTS = [
  "Taken within the last 6 months",
  "Plain white background",
  "Formal attire (collared shirt, blouse or blazer)",
  "Face the camera, head and shoulders visible and centered",
  "Neutral expression, eyes open",
  "No hats, sunglasses or filters (religious head coverings are fine)",
  "Clear and well lit, not blurry, not edited",
  "Only you in the photo (no group photos or cropped selfies)",
  PHOTO_RULES,
];

/**
 * Item 78: the "Photo requirements" card shown every time before a profile photo is taken (Setup and My Profile).
 * `holdsFile` = a photo was already dropped (or given to the file input): "Use this photo" continues with it;
 * otherwise "Choose photo" opens the file picker. Cancel, Escape and × call onCancel. ConfirmDialog gives the
 * bottom sheet on phones (decision 61) and moves focus into the card and back to the opener.
 */
export function PhotoRequirementsDialog({ open, holdsFile, onContinue, onCancel }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title="Photo requirements"
      description="Your photo goes on your endorsement to employers. Use a formal, ID-style photo."
      confirmLabel={holdsFile ? "Use this photo" : "Choose photo"}
      onConfirm={onContinue}
    >
      <ul aria-label="Photo requirements" className="flex list-disc flex-col gap-1.5 pl-5 text-body text-heading">
        {REQUIREMENTS.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}

import { useState } from "react";

import { initialsOf } from "@/lib/auth";
import { cn } from "@/lib/utils";

/**
 * Decision 48: the decorative applicant disc on HR screens: the applicant's photo (a short signed URL from the API) or,
 * without one, the initials. Hidden from screen readers: the name is always next to it. A link that fails to load
 * (expired, file gone) falls back to the initials. `as` keeps each screen's element (span or div); `className` keeps
 * its size and colours.
 */
export function PhotoDisc({ as: Tag = "div", name, photoUrl, className }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const showPhoto = Boolean(photoUrl) && failedUrl !== photoUrl;

  return (
    <Tag aria-hidden="true" data-slot="photo-disc" className={cn("overflow-hidden", className)}>
      {showPhoto ? (
        <img src={photoUrl} alt="" className="size-full object-cover" onError={() => setFailedUrl(photoUrl)} />
      ) : (
        initialsOf(name)
      )}
    </Tag>
  );
}

import { useState } from "react";

import { cn } from "@/lib/utils";

import { useCompanyLogos } from "./logo";

/**
 * Decorative company tile (design 03/05). Hidden from screen readers: the name is always next to it. Item 82: on staff
 * screens it shows the company's logo (`companyId`; a 10-minute signed link from GET /api/admin/companies/logos);
 * without one, for any other role, or when the link fails to load (expired, file gone), the initials.
 */
export function CompanyAvatar({ name, companyId, className }) {
  const logos = useCompanyLogos();
  const [failedUrl, setFailedUrl] = useState(null);
  const url = (companyId && logos.data?.[companyId]) || null;
  const showLogo = Boolean(url) && failedUrl !== url;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

  return (
    <span
      aria-hidden="true"
      data-slot="company-avatar"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg font-heading text-body-sm font-bold",
        showLogo ? "bg-white ring-1 ring-border/80" : "bg-nav text-white",
        className,
      )}
    >
      {showLogo ? <img src={url} alt="" className="size-full object-contain" onError={() => setFailedUrl(url)} /> : initials}
    </span>
  );
}

import { Navigate, useLocation } from "react-router-dom";

/**
 * Decision 71: the old Application Board address. Item 81: the board is each vacancy's endorsement page, so
 * `?vacancyId=X` → /admin/endorsements/X (item 85: the page is the board, no `?view=board`) and anything else → the
 * Endorsement Management list; the other old params (companyId, cityCode, view, …) are dropped. Replace, so Back skips
 * the old address. Inside the staff role guard.
 */
export function BoardRedirect() {
  const { search } = useLocation();
  const vacancyId = new URLSearchParams(search).get("vacancyId");
  const to = vacancyId ? `/admin/endorsements/${encodeURIComponent(vacancyId)}` : "/admin/endorsements";
  return <Navigate to={to} replace />;
}

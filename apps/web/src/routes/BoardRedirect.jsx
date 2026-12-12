import { Navigate, useLocation } from "react-router-dom";

/**
 * Decision 71: the old Application Board address → the Board view of Endorsement Management, keeping every query
 * param (vacancyId, companyId, cityCode, …). Replace, so Back skips the old address. Inside the staff role guard.
 */
export function BoardRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.delete("view");
  return <Navigate to={`/admin/endorsements?${new URLSearchParams([["view", "board"], ...params])}`} replace />;
}

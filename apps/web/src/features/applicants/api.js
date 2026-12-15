import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

/**
 * GET /api/admin/applicants?search=&notApplied=&page=&pageSize= → { data, meta: { page, pageSize, total } } (FR-ADM-02,
 * S18). Decision 74: the Applicant Management page is gone; the board uses this list for "Not applied to a job"
 * (`notApplied`) and the "Other jobs" search (`enabled` only from 2 characters). The server pages the list.
 * Item 80: User Management → Applicant accounts adds `account` ("active" | "inactive") and `hasApplication` (true = any
 * application, false = never applied); each is sent only when given, so the board's requests are unchanged.
 */
export function useApplicants({ search, notApplied = false, account = "", hasApplication = null, page, pageSize, enabled = true }) {
  const query = new URLSearchParams({ search });
  if (notApplied) query.set("notApplied", "true");
  if (account) query.set("account", account);
  if (hasApplication !== null) query.set("hasApplication", String(hasApplication));
  query.set("page", String(page));
  query.set("pageSize", String(pageSize));
  return useQuery({
    queryKey: ["applicants", "list", { search, notApplied, account, hasApplication, page, pageSize }],
    queryFn: () => api.list(`/admin/applicants?${query}`),
    placeholderData: keepPreviousData, // keep the rows visible while the next page or search loads
    enabled,
  });
}

/**
 * Decision 48: GET /api/admin/applicants/:applicantId/photo/url → { url } (HR and admin; a 10-minute signed link, or
 * null without a photo). Used by the review sheet and the evaluation page headers; lists get photoUrl with their rows.
 */
export function useApplicantPhotoUrl(applicantId) {
  return useQuery({
    queryKey: ["applicants", "photo", applicantId],
    queryFn: () => api.get(`/admin/applicants/${applicantId}/photo/url`),
    enabled: Boolean(applicantId),
    staleTime: 5 * 60_000, // the link lives 10 minutes
  });
}

/**
 * Decision 39-4: PATCH /api/admin/applicants/:applicantId/account { accountStatus, reason? } → { accountStatus,
 * signInBlocked, closedApplication?, expiredOffers? } (HR and admin; any applicant). Deactivating may close an ongoing
 * application, end a pending offer or invitation, and refresh a shortlist, so those views refresh too (decision 74: and
 * the board, where the control now is).
 */
export function useChangeApplicantAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ applicantId, ...body }) => api.patch(`/admin/applicants/${applicantId}/account`, body),
    onSettled: () => {
      for (const key of [["applicants"], ["board"], ["pool"], ["vacancies"], ["endorsements"], ["ranking"], ["screening"], ["interviews"]]) {
        queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

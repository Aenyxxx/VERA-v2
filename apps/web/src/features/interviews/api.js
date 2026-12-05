import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { screeningKey } from "@/features/screening/api";
import { api } from "@/lib/apiClient";

// Interview scheduling (S13). HR actions refresh the interview list and Resume Screening (the application
// leaves the shortlist when scheduled; a no-show refills it).
export const interviewsKey = ["interviews"];
export const myInterviewsKey = ["applicant", "interviews"];

/** GET /api/admin/interviews → open attempts across vacancies (company, scores, and the link for HR). */
export function useInterviews() {
  return useQuery({ queryKey: [...interviewsKey, "list"], queryFn: () => api.get("/admin/interviews") });
}

/** GET /api/admin/interviews/:id → one live attempt (decision 53: the Schedule interview page, Edit time / Approve). */
export function useInterview(interviewId) {
  return useQuery({
    queryKey: [...interviewsKey, "one", interviewId],
    queryFn: () => api.get(`/admin/interviews/${interviewId}`),
    enabled: Boolean(interviewId),
  });
}

/**
 * POST /api/admin/interviews/email-preview (decision 53, read-only) → { emailEnabled, active, subject, text,
 * attachInvite, notice }: the exact email the applicant gets (the notice wrapped by its template). `body` null = off.
 */
export function useEmailPreview(body) {
  return useQuery({
    queryKey: [...interviewsKey, "email-preview", body],
    queryFn: () => api.post("/admin/interviews/email-preview", body),
    enabled: Boolean(body),
    placeholderData: (previous) => previous,
  });
}

/** GET /api/admin/interviewers → active HR and admin accounts. */
export function useInterviewers() {
  return useQuery({
    queryKey: [...interviewsKey, "interviewers"],
    queryFn: () => api.get("/admin/interviewers"),
    staleTime: 5 * 60 * 1000,
  });
}

function useHrInterviewMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: interviewsKey });
      queryClient.invalidateQueries({ queryKey: screeningKey });
    },
  });
}

/** POST /api/admin/interviews { applicationId, scheduledAt (+08:00), durationMinutes, interviewerId, linkMode, meetingLink?, reminders } */
export function useScheduleInterview() {
  return useHrInterviewMutation((body) => api.post("/admin/interviews", body));
}

/** PATCH /api/admin/interviews/:id — edit the time in place, also after it passed (decision 37). */
export function useEditInterview() {
  return useHrInterviewMutation(({ interviewId, ...body }) => api.patch(`/admin/interviews/${interviewId}`, body));
}

/** POST /api/admin/interviews/:id/no-show → { interviewStatus, status: "dropped", promoted[] } */
export function useMarkNoShow() {
  return useHrInterviewMutation((interviewId) => api.post(`/admin/interviews/${interviewId}/no-show`));
}

/** Phase 4: POST /api/admin/interviews/:id/reschedule/approve — the same body as Edit time (decision 53: linkMode, reminders) */
export function useApproveReschedule() {
  return useHrInterviewMutation(({ interviewId, ...body }) => api.post(`/admin/interviews/${interviewId}/reschedule/approve`, body));
}

/** Phase 4: POST /api/admin/interviews/:id/reschedule/decline → the time stays */
export function useDeclineReschedule() {
  return useHrInterviewMutation((interviewId) => api.post(`/admin/interviews/${interviewId}/reschedule/decline`));
}

/**
 * GET /api/applicant/interviews → job title only. kind "agency": the agency's online interview with its meeting
 * link (set at once, decision 37); kind "final": the client's final interview (time + details, never the company).
 */
export function useMyInterviews() {
  return useQuery({ queryKey: myInterviewsKey, queryFn: () => api.get("/applicant/interviews") });
}

/** Phase 4: POST /api/applicant/interviews/:id/reschedule-request { reason } → { status, requestsLeft } */
export function useRequestReschedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ interviewId, reason }) => api.post(`/applicant/interviews/${interviewId}/reschedule-request`, { reason }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: myInterviewsKey });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

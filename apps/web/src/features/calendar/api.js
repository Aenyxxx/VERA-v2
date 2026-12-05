import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 53: System Settings → Google Calendar and Interview defaults. The token never reaches the browser.

const KEY = ["calendar-status"];

/**
 * GET /api/admin/integrations/google → { configured, missingKeys, state: connected | reconnect_needed | not_connected,
 * accountEmail, calendarId, connectedAt, connectedByName, expiresAround, lastOkAt, lastError, settings,
 * defaultDurationMinutes, defaultReminders, emailEnabled }.
 */
export function useCalendarStatus() {
  return useQuery({ queryKey: KEY, queryFn: () => api.get("/admin/integrations/google") });
}

/** POST …/connect (admin) → { url }: the browser then goes to Google's consent page. */
export function useConnectCalendar() {
  return useMutation({ mutationFn: () => api.post("/admin/integrations/google/connect") });
}

/** DELETE … (admin): revoke and forget the account. */
export function useDisconnectCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete("/admin/integrations/google"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** PUT …/settings { autoMeet, inviteWithNotice, addInterviewerGuest } (HR and admin). */
export function useSaveCalendarSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.put("/admin/integrations/google/settings", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** PUT /api/admin/interview-defaults { defaultDurationMinutes, reminders } (HR and admin). */
export function useSaveInterviewDefaults() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.put("/admin/interview-defaults", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** POST …/test-invite → { eventLink, meetLink, sentTo } (HR and admin). */
export function useSendTestInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post("/admin/integrations/google/test-invite"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

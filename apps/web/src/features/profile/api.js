import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

export const profileKey = ["applicant", "profile"];
export const profilePhotoKey = ["applicant", "profile", "photo"];

/** POST /api/applicant/resume/parse → { profile, warnings, fileName, yearsExperience } (draft saved server-side). */
export function useParseResume() {
  return useMutation({
    mutationFn: (file) => {
      const form = new FormData();
      form.append("resume", file);
      return api.post("/applicant/resume/parse", form);
    },
  });
}

/** POST /api/applicant/profile/confirm → { applicantId } (applicant + resume + extraction saved together). */
export function useConfirmProfile() {
  return useMutation({ mutationFn: (profile) => api.post("/applicant/profile/confirm", profile) });
}

/** GET /api/applicant/profile → the confirmed profile card + account email. */
export function useProfile() {
  return useQuery({ queryKey: profileKey, queryFn: () => api.get("/applicant/profile") });
}

/** PATCH /api/applicant/consents/talent-pool { optIn } (decision 42, A8). Refreshes /me (talentPoolOptIn). */
export function useSetTalentPool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (optIn) => api.patch("/applicant/consents/talent-pool", { optIn }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
}

/** PATCH /api/applicant/profile (FR-PROF-05). Refreshes /me so the header shows the new name. */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profile) => api.patch("/applicant/profile", profile),
    onSuccess: (profile) => {
      queryClient.setQueryData(profileKey, profile);
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

/**
 * GET /api/applicant/profile/photo/url → { url } (decision 48: a 10-minute signed link, or null without a photo).
 * Item 75: the header reads it too (`enabled` only for an applicant with a confirmed profile).
 */
export function useProfilePhoto({ enabled = true } = {}) {
  return useQuery({ queryKey: profilePhotoKey, queryFn: () => api.get("/applicant/profile/photo/url"), staleTime: 5 * 60_000, enabled });
}

/**
 * Item 75: the saved answer is written into the shared photo cache, so the header and My Profile change at once. A
 * lookup still on its way (e.g. the header's, started when Setup's Confirm set hasProfile) is cancelled first, so it
 * cannot overwrite the new photo with the old answer.
 */
async function setOwnPhoto(queryClient, url) {
  await queryClient.cancelQueries({ queryKey: profilePhotoKey });
  queryClient.setQueryData(profilePhotoKey, { url });
}

/** PUT /api/applicant/profile/photo (multipart `photo`, the prepared JPG) → { url, updatedAt }. */
export function useUploadProfilePhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (blob) => {
      const form = new FormData();
      form.append("photo", blob, "photo.jpg");
      return api.put("/applicant/profile/photo", form);
    },
    onSuccess: (photo) => setOwnPhoto(queryClient, photo.url),
  });
}

/** DELETE /api/applicant/profile/photo → { url: null } (initials are shown again). */
export function useRemoveProfilePhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete("/applicant/profile/photo"),
    onSuccess: () => setOwnPhoto(queryClient, null),
  });
}

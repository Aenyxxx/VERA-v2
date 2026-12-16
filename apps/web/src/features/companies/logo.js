import { COMPANY_LOGO, LOGO_ERRORS, ROLES, STAFF_ROLES } from "@vera/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext } from "react";

import { AuthContext } from "@/hooks/authContext";
import { api } from "@/lib/apiClient";

// Item 82: the company logo. HR and the admin upload it in the company window; staff avatars and the client's own
// header show it; an applicant never does (rule 4). Only through the API (rule 6). The links are signed for 10
// minutes, so they go stale at 5 and are refetched every 8; they live only in the react-query memory cache (never in
// localStorage / sessionStorage, never in a form draft).

export const companyLogosKey = ["companies", "logos"];
export const clientCompanyLogoKey = ["client", "company-logo"];
export const LOGO_STALE_MS = 5 * 60_000;
export const LOGO_REFETCH_MS = 8 * 60_000;

/**
 * The signed-in role from the cached GET /api/me (the route guards load it before any page renders); undefined with no
 * session or outside <AuthProvider>. It never fetches by itself. The key and fetch are useMe's own (hooks/useMe.js
 * meQueryOptions: ["me", userId], GET /me), written out here so pages whose tests mock that module still render.
 */
export function useSignedInRole() {
  const session = useContext(AuthContext)?.session;
  const me = useQuery({ queryKey: ["me", session?.user.id], queryFn: () => api.get("/me"), enabled: false });
  return session ? me.data?.role : undefined;
}

/** GET /api/admin/companies/logos → { [companyId]: url } (HR and admin only; the staff avatars). */
export function useCompanyLogos() {
  const role = useSignedInRole();
  return useQuery({
    queryKey: companyLogosKey,
    queryFn: () => api.get("/admin/companies/logos"),
    enabled: STAFF_ROLES.includes(role),
    staleTime: LOGO_STALE_MS,
    refetchInterval: LOGO_REFETCH_MS,
  });
}

/** GET /api/client/company/logo → url | null (role client only: the logo of the client's own company, its header). */
export function useClientCompanyLogo() {
  const role = useSignedInRole();
  return useQuery({
    queryKey: clientCompanyLogoKey,
    queryFn: async () => (await api.get("/client/company/logo")).url,
    enabled: role === ROLES.CLIENT,
    staleTime: LOGO_STALE_MS,
    refetchInterval: LOGO_REFETCH_MS,
  });
}

/** After an upload or a remove, both logo queries load again (the staff avatars and a signed-in client's header). */
function useRefreshLogos() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: companyLogosKey });
    queryClient.invalidateQueries({ queryKey: clientCompanyLogoKey });
  };
}

/** PUT /api/admin/companies/:id/logo (multipart field `logo`) → { url } (url null: saved, the link comes with the refetch). */
export function useUploadCompanyLogo(companyId) {
  const refresh = useRefreshLogos();
  return useMutation({
    mutationFn: (file) => {
      const form = new FormData();
      form.append("logo", file, file.name);
      return api.put(`/admin/companies/${companyId}/logo`, form);
    },
    onSuccess: refresh,
  });
}

/** DELETE /api/admin/companies/:id/logo → { url: null }. */
export function useRemoveCompanyLogo(companyId) {
  const refresh = useRefreshLogos();
  return useMutation({ mutationFn: () => api.delete(`/admin/companies/${companyId}/logo`), onSuccess: refresh });
}

// The file rules, built from @vera/shared COMPANY_LOGO: "PNG, JPG or WebP · up to 1 MB · at least 64 × 64 px".
const TYPE_NAMES = { png: "PNG", jpg: "JPG", webp: "WebP" }; // display names of COMPANY_LOGO.TYPES' extensions
const typeNames = Object.values(COMPANY_LOGO.TYPES).map((ext) => TYPE_NAMES[ext] ?? ext.toUpperCase());
const MAX_MB = COMPANY_LOGO.MAX_BYTES / (1024 * 1024);
const MIN_PX = COMPANY_LOGO.MIN_PIXELS;
export const LOGO_ACCEPT = Object.keys(COMPANY_LOGO.TYPES).join(","); // image/png,image/jpeg,image/webp
export const LOGO_RULES = `${typeNames.slice(0, -1).join(", ")} or ${typeNames.at(-1)} · up to ${MAX_MB} MB · at least ${MIN_PX} × ${MIN_PX} px`;

/** The decoded width and height of an image file; rejects when the browser cannot read it. */
function readImageSize(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error(LOGO_ERRORS.UNREADABLE));
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/**
 * The checks on the CHOSEN file, in this order: type, size, readable, pixels (the API checks the bytes again). The
 * file is uploaded as it is (no re-encoding: a PNG or WebP keeps its transparency).
 * @returns {Promise<string>} a LOGO_ERRORS message, or "" when the file is fine
 */
export async function logoProblem(file) {
  if (!COMPANY_LOGO.TYPES[file.type]) return LOGO_ERRORS.TYPE;
  if (file.size > COMPANY_LOGO.MAX_BYTES) return LOGO_ERRORS.SIZE;
  let size;
  try {
    size = await readImageSize(file);
  } catch {
    return LOGO_ERRORS.UNREADABLE;
  }
  if (Math.min(size.width, size.height) < COMPANY_LOGO.MIN_PIXELS) return LOGO_ERRORS.SMALL;
  return "";
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { companiesKey } from "@/features/companies/api";
import { api } from "@/lib/apiClient";

// User Management (decision 19, admin only; decision 59 adds client accounts, HR and admin).
export const usersKey = ["users"];
export const clientAccountsKey = ["client-accounts"];

/** GET /api/admin/users → staff accounts with isSelf. */
export function useStaffUsers() {
  return useQuery({ queryKey: usersKey, queryFn: () => api.get("/admin/users") });
}

/** POST /api/admin/users { email, fullName, temporaryPassword } → the new HR account. */
export function useCreateHrAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post("/admin/users", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

/** PATCH /api/admin/users/:id { fullName?, password? } → the staff row with passwordChanged (Oct 19 change 1b). */
export function useUpdateStaff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, ...body }) => api.patch(`/admin/users/${userId}`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

/** PATCH /api/admin/users/:id/status { accountStatus } → { userId, accountStatus, signInBlocked }. */
export function useSetAccountStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, accountStatus }) => api.patch(`/admin/users/${userId}/status`, { accountStatus }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

// Decision 59: client accounts (HR and admin). A change also refreshes the companies (the drawer's active count).
function useClientAccountMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: clientAccountsKey });
      queryClient.invalidateQueries({ queryKey: companiesKey });
    },
  });
}

/** GET /api/admin/client-accounts → [{ userId, email, fullName, companyId, companyName, accountStatus, createdAt, lastSignInAt }]. */
export function useClientAccounts() {
  return useQuery({ queryKey: clientAccountsKey, queryFn: () => api.get("/admin/client-accounts") });
}

/** POST /api/admin/client-accounts { companyId, email, fullName, password } → the new client account. */
export function useCreateClientAccount() {
  return useClientAccountMutation((body) => api.post("/admin/client-accounts", body));
}

/** PATCH /api/admin/client-accounts/:id { fullName?, password? } → the account with passwordChanged. */
export function useUpdateClientAccount() {
  return useClientAccountMutation(({ userId, ...body }) => api.patch(`/admin/client-accounts/${userId}`, body));
}

/** PATCH /api/admin/client-accounts/:id/status { accountStatus } → { userId, accountStatus, signInBlocked }. */
export function useSetClientAccountStatus() {
  return useClientAccountMutation(({ userId, accountStatus }) => api.patch(`/admin/client-accounts/${userId}/status`, { accountStatus }));
}

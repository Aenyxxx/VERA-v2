import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_HINT } from "@vera/shared";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FieldError } from "@/components/shared/FieldError";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAllCompanies } from "@/features/companies/api";

import { useCreateClientAccount } from "./api";
import { createClientSchema } from "./schemas";

/**
 * Add client account (decision 59; HR and admin): company, full name, email, password + confirm (only the password is
 * sent; decision 22 rules). The account belongs to that one company for good (to move it, deactivate it and add a new
 * one). VERA sends no email, so HR shares the password with the client. Asks first (decision 49); the API's message
 * (e.g. 409 email taken) is shown in the dialog. The parent remounts the dialog (key) each time it opens.
 * Decision 70: `defaultCompanyId` chooses that company once the list has loaded, only if it is in the list (an unknown
 * or malformed id leaves "Choose the company") and HR has not chosen one yet. The company can still be changed.
 */
export function CreateClientDialog({ open, onOpenChange, defaultCompanyId = "" }) {
  const create = useCreateClientAccount();
  const companies = useAllCompanies(); // every company, not only the first page
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createClientSchema),
    defaultValues: { companyId: "", fullName: "", email: "", password: "", confirmPassword: "" },
  });
  const confirm = useConfirmedSubmit(submit);
  const companyRows = companies.data ?? [];

  // The options load after the dialog opens, so the preset is set then (a default value would not show in the select).
  const preset = useRef(false);
  useEffect(() => {
    if (preset.current || !defaultCompanyId || !companies.data) return;
    if (!companies.data.some((c) => c.companyId === defaultCompanyId)) return; // a newer list may still bring it
    preset.current = true;
    if (getValues("companyId") === "") setValue("companyId", defaultCompanyId);
  }, [companies.data, defaultCompanyId, getValues, setValue]);
  const companyName = companyRows.find((c) => c.companyId === confirm.values?.companyId)?.companyName ?? "";

  const field = (name) => ({
    id: name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    ...register(name),
  });

  function submit({ companyId, fullName, email, password }) {
    create.mutate(
      { companyId, fullName, email, password },
      {
        onSuccess: (account) => {
          toast.success(`Client account created for ${account.fullName}`);
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[520px]">
        <form noValidate onSubmit={handleSubmit(confirm.ask)} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Add client account</DialogTitle>
            <DialogDescription>The client signs in to approve this company&apos;s job vacancies. Nothing else is shown to them.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="companyId">Company</Label>
            <select className={SELECT_CLASS} disabled={companies.isPending} {...field("companyId")}>
              <option value="">{companies.isPending ? "Loading companies…" : "Choose the company"}</option>
              {companyRows.map((c) => (
                <option key={c.companyId} value={c.companyId}>
                  {c.companyName}
                </option>
              ))}
            </select>
            {companies.isError && <p className="text-body-sm text-error">The companies could not be loaded. Close and try again.</p>}
            <FieldError id="companyId-error" message={errors.companyId?.message} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="fullName">Full name</Label>
            <Input autoComplete="off" {...field("fullName")} />
            <FieldError id="fullName-error" message={errors.fullName?.message} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input type="email" autoComplete="off" {...field("email")} />
            <FieldError id="email-error" message={errors.email?.message} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <PasswordInput autoComplete="new-password" {...field("password")} />
            <p className="text-body-sm text-muted-foreground">{PASSWORD_HINT}.</p>
            <FieldError id="password-error" message={errors.password?.message} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <PasswordInput autoComplete="new-password" {...field("confirmPassword")} />
            <FieldError id="confirmPassword-error" message={errors.confirmPassword?.message} />
          </div>
          {create.error && (
            <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
              {create.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Create client account
            </Button>
          </DialogFooter>
        </form>
        <ConfirmDialog
          {...confirm.confirmProps}
          title={`Create the client account for ${confirm.values?.fullName ?? ""}?`}
          description={`${confirm.values?.email ?? ""} can sign in right away and approve the job vacancies of ${companyName}. Share the password with them; VERA sends no email.`}
          confirmLabel="Create client account"
        />
      </DialogContent>
    </Dialog>
  );
}

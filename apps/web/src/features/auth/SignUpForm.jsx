import { zodResolver } from "@hookform/resolvers/zod";
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";
import { LockKeyhole, Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FieldError } from "@/components/shared/FieldError";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/lib/supabase";

import { PASSWORD_RULE, signUpSchema } from "./schemas";
import { PRIVACY_CONSENT, signUpPayload, TALENT_POOL_CONSENT, TERMS_CONSENT } from "./signUp";
import { VerifyCodeStep } from "./VerifyCodeStep";

// Decorative icon inside the start of an input (design 01).
const FIELD_ICON = "pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground";

function messageFor(error) {
  if (error.status === 429 || /rate limit/i.test(error.message)) {
    return "Too many sign-up attempts. Wait a few minutes and try again.";
  }
  if (error.name === "AuthRetryableFetchError" || error.status === 0) {
    return "Can't reach VERA right now. Check your connection and try again.";
  }
  if (/password/i.test(error.message)) return error.message;
  return "We couldn't create your account. Please try again.";
}

function TextField({ id, label, error, hint, icon: Icon, register, ...props }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        {Icon && <Icon className={FIELD_ICON} aria-hidden="true" />}
        <Input
          id={id}
          className={Icon ? "pl-10" : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error || hint ? `${id}-help` : undefined}
          {...register}
          {...props}
        />
      </div>
      {error ? (
        <FieldError id={`${id}-help`} message={error} />
      ) : (
        hint && (
          <p id={`${id}-help`} className="text-body-sm text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/**
 * The sign-up form (owner change 2, Dec 2, 2026: email and password only, as in v1; names and the contact number are
 * typed in Setup). Create account opens the consent pop-up; nothing is sent yet.
 */
function DetailsForm({ defaultValues, onNext }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(signUpSchema),
    defaultValues: defaultValues ?? { email: "", password: "", confirmPassword: "" },
  });

  return (
    <form noValidate onSubmit={handleSubmit(onNext)} className="flex flex-col gap-4">
      <TextField id="email" label="Email address" type="email" autoComplete="email" icon={Mail} register={register("email")} error={errors.email?.message} />
      <TextField
        id="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        icon={LockKeyhole}
        hint={`${PASSWORD_RULE}.`}
        register={register("password")}
        error={errors.password?.message}
      />
      <TextField
        id="confirmPassword"
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        icon={LockKeyhole}
        register={register("confirmPassword")}
        error={errors.confirmPassword?.message}
      />
      <Button type="submit" className="mt-2 w-full">
        Create account
      </Button>
    </form>
  );
}

function LegalText({ doc, label }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="max-h-56 overflow-y-auto rounded-lg bg-surface-blue p-4 text-body text-text ring-1 ring-border outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {doc.sections.map((section) => (
        <section key={section.title} className="mb-3 last:mb-0">
          <h3 className="text-body font-semibold text-heading">{section.title}</h3>
          <p>{section.body}</p>
        </section>
      ))}
      <p className="mt-3 text-body-sm text-muted-foreground">
        Version {doc.version} · Updated {doc.updated}
      </p>
    </div>
  );
}

function ConsentBox({ checked, onChange, children }) {
  return (
    <Label className="items-start gap-3 py-1 font-normal leading-normal">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      <span>{children}</span>
    </Label>
  );
}

const NO_CONSENT = { privacy: false, terms: false, talentPool: false };

/**
 * Owner change to decision 42 (Dec 2, 2026): the "Data Privacy Notice and Consent" pop-up (a bottom sheet on phones).
 * It is the decision 49 confirmation: Agree and continue stays disabled until the privacy and terms boxes are ticked,
 * then signs up once; Cancel sends nothing and leaves the form filled. The boxes start unticked each time it opens.
 */
function ConsentDialog({ details, open, onClose, onCreated }) {
  const [consent, setConsent] = useState(NO_CONSENT);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const tick = (name) => (value) => setConsent((current) => ({ ...current, [name]: value }));

  async function agree() {
    setError("");
    setCreating(true);
    const { error: failure } = await supabase.auth.signUp(signUpPayload(details, consent));
    setCreating(false);
    // An already-registered email also lands here without an error, so the form never reveals who has an account.
    if (failure) setError(messageFor(failure));
    else onCreated();
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (next || creating) return; // closing is ignored while the account is being created
        setConsent(NO_CONSENT);
        setError("");
        onClose();
      }}
      title="Data Privacy Notice and Consent"
      description={`Read the notice and the terms. When you agree, we send a 6-digit code to ${details?.email ?? "your email"} to verify it.`}
      confirmLabel="Agree and continue"
      pending={creating}
      confirmDisabled={!(consent.privacy && consent.terms)}
      error={error}
      onConfirm={agree}
    >
      <Tabs defaultValue="privacy" className="min-w-0">
        <TabsList aria-label="Legal texts">
          <TabsTrigger value="privacy">Data Privacy Notice</TabsTrigger>
          <TabsTrigger value="terms">Terms and Conditions</TabsTrigger>
        </TabsList>
        <TabsContent value="privacy">
          <LegalText doc={PRIVACY_NOTICE} label="Data Privacy Notice" />
        </TabsContent>
        <TabsContent value="terms">
          <LegalText doc={TERMS} label="Terms and Conditions" />
        </TabsContent>
      </Tabs>
      <div className="flex flex-col gap-1">
        <ConsentBox checked={consent.privacy} onChange={tick("privacy")}>
          {PRIVACY_CONSENT}
        </ConsentBox>
        <ConsentBox checked={consent.terms} onChange={tick("terms")}>
          {TERMS_CONSENT}
        </ConsentBox>
        <ConsentBox checked={consent.talentPool} onChange={tick("talentPool")}>
          {TALENT_POOL_CONSENT} <span className="text-muted-foreground">(Optional. You can change this later.)</span>
        </ConsentBox>
      </div>
    </ConfirmDialog>
  );
}

/**
 * Applicant sign-up (decisions 41 and 42; owner changes Dec 2, 2026: like v1 plus a consent pop-up): one form (email
 * and password) → Create account opens the Data Privacy Notice and Consent pop-up (the decision 49 confirmation) →
 * Agree and continue signs up and shows the 6-digit code screen (no link). The account (user_account) is created only once the code is
 * verified (DB trigger), which also stores the consent evidence (consent_record). Old confirmation links still open
 * /auth/callback.
 */
export function SignUpForm() {
  const [details, setDetails] = useState(null);
  const [consenting, setConsenting] = useState(false);
  const [verifying, setVerifying] = useState(false);

  if (verifying) return <VerifyCodeStep email={details.email} onStartOver={() => setVerifying(false)} />;

  return (
    <div>
      <DetailsForm
        defaultValues={details}
        onNext={(values) => {
          setDetails(values);
          setConsenting(true);
        }}
      />
      <ConsentDialog
        details={details}
        open={consenting}
        onClose={() => setConsenting(false)}
        onCreated={() => {
          setConsenting(false);
          setVerifying(true);
        }}
      />
    </div>
  );
}

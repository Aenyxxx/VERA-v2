import { zodResolver } from "@hookform/resolvers/zod";
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";
import { Loader2, LockKeyhole, Mail, Phone } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FieldError } from "@/components/shared/FieldError";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

import { consentSchema, detailsSchema, PASSWORD_RULE } from "./schemas";
import { PRIVACY_CONSENT, SIGN_UP_STEPS, signUpPayload, TALENT_POOL_CONSENT, TERMS_CONSENT } from "./signUp";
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

function Stepper({ step }) {
  return (
    <ol aria-label="Sign-up steps" className="mb-6 flex items-start justify-between gap-2">
      {SIGN_UP_STEPS.map((label, index) => {
        const number = index + 1;
        const state = number < step ? "done" : number === step ? "current" : "next";
        return (
          <li
            key={label}
            aria-current={state === "current" ? "step" : undefined}
            className="flex flex-1 flex-col items-center gap-1.5 text-center"
          >
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-full font-heading text-body font-bold",
                state === "current" && "bg-primary text-primary-foreground ring-4 ring-primary-soft",
                state === "done" && "bg-primary-soft text-primary",
                state === "next" && "bg-surface-subtle text-muted-foreground",
              )}
            >
              {number}
            </span>
            <span className={cn("text-label-sm", state === "current" ? "font-semibold text-heading" : "text-muted-foreground")}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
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

/** Step 1: names, email, mobile and password. Nothing is sent yet. */
function DetailsStep({ defaultValues, onNext }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(detailsSchema),
    defaultValues: defaultValues ?? { firstName: "", lastName: "", email: "", mobile: "", password: "", confirmPassword: "" },
  });

  return (
    <form noValidate onSubmit={handleSubmit(onNext)} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField id="firstName" label="First name" autoComplete="given-name" register={register("firstName")} error={errors.firstName?.message} />
        <TextField id="lastName" label="Last name" autoComplete="family-name" register={register("lastName")} error={errors.lastName?.message} />
      </div>
      <TextField id="email" label="Email address" type="email" autoComplete="email" icon={Mail} register={register("email")} error={errors.email?.message} />
      <TextField
        id="mobile"
        label="Mobile number"
        type="tel"
        autoComplete="tel"
        icon={Phone}
        hint="Used only for application updates."
        register={register("mobile")}
        error={errors.mobile?.message}
      />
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
        Continue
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

function ConsentBox({ control, name, error, children }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex flex-col gap-1.5">
          <Label className="items-start gap-3 py-1 font-normal leading-normal">
            <Checkbox
              className="mt-0.5"
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              aria-invalid={Boolean(error)}
            />
            <span>{children}</span>
          </Label>
          {error && <FieldError id={`${name}-error`} message={error} />}
        </div>
      )}
    />
  );
}

/** Step 2: the notice and the terms (tabs), two required agreements, the optional talent pool; Create account asks first. */
function ConsentStep({ details, onBack, onCreated }) {
  const [formError, setFormError] = useState("");
  const [creating, setCreating] = useState(false);
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(consentSchema), defaultValues: { privacy: false, terms: false, talentPool: false } });

  const confirm = useConfirmedSubmit(async (consent) => {
    setFormError("");
    setCreating(true);
    const { error } = await supabase.auth.signUp(signUpPayload(details, consent));
    setCreating(false);
    // An already-registered email also lands here without an error, so the form never reveals who has an account.
    if (error) setFormError(messageFor(error));
    else onCreated(details.email);
  });

  return (
    <>
      <form noValidate onSubmit={handleSubmit(confirm.ask)} className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
            {formError}
          </p>
        )}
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

        <ConsentBox control={control} name="privacy" error={errors.privacy?.message}>
          {PRIVACY_CONSENT}
        </ConsentBox>
        <ConsentBox control={control} name="terms" error={errors.terms?.message}>
          {TERMS_CONSENT}
        </ConsentBox>
        <ConsentBox control={control} name="talentPool">
          {TALENT_POOL_CONSENT} <span className="text-muted-foreground">(Optional. You can change this later.)</span>
        </ConsentBox>

        <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row">
          <Button type="button" variant="secondary" className="sm:flex-1" onClick={onBack} disabled={creating}>
            Back
          </Button>
          <Button type="submit" className="sm:flex-1" disabled={creating}>
            {creating && <Loader2 className="animate-spin" aria-hidden="true" />}
            Create account
          </Button>
        </div>
      </form>
      <ConfirmDialog
        {...confirm.confirmProps}
        title="Create your account?"
        description={`We send a 6-digit code to ${details.email}. Enter it on the next step to verify your email.`}
        confirmLabel="Create account"
      />
    </>
  );
}

/**
 * Applicant sign-up wizard (decisions 41 and 42, mockup p1): 1 Your details · 2 Privacy notice and consent ·
 * 3 Verify your email (a 6-digit code, no link). The account (user_account) is created only once the code is verified
 * (DB trigger), which also stores the consent evidence (consent_record). Old confirmation links still open /auth/callback.
 */
export function SignUpForm() {
  const [step, setStep] = useState(1);
  const [details, setDetails] = useState(null);

  return (
    <div>
      <Stepper step={step} />
      {step === 1 && (
        <DetailsStep
          defaultValues={details}
          onNext={(values) => {
            setDetails(values);
            setStep(2);
          }}
        />
      )}
      {step === 2 && <ConsentStep details={details} onBack={() => setStep(1)} onCreated={() => setStep(3)} />}
      {step === 3 && <VerifyCodeStep email={details.email} onStartOver={() => setStep(1)} />}
    </div>
  );
}

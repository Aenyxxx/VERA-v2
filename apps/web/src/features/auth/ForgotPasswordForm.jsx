import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Loader2, Mail, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";

import { FieldError } from "@/components/shared/FieldError";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { requestResetCode, saveNewPassword, verifyResetCode } from "./api";
import { CODE_LENGTH, CodeInput } from "./CodeInput";
import { PASSWORD_RULE, resetEmailSchema, resetPasswordSchema } from "./schemas";
import { CODE_EXPIRY_NOTE, RESEND_COOLDOWN_SECONDS } from "./VerifyCodeStep";

// Decorative icon inside the start of an input (design 01).
const FIELD_ICON = "pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground";
const FAILED = "Something went wrong. Please try again.";

// The API's message (the owner's texts, item 87's connection texts) or a plain fallback.
const messageOf = (error) => error?.message || FAILED;

function FormAlert({ message }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
      {message}
    </p>
  );
}

function StepHeading({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-linear-to-br from-primary-soft to-cyan/20">
        <Icon className="size-6 text-primary" aria-hidden="true" />
      </span>
      <h2 className="text-section-title font-bold">{title}</h2>
      {children}
    </div>
  );
}

/** Step 1: the email. The API decides whether this account may reset (admin and applicant only). */
function EmailStep({ defaultEmail, onSent }) {
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(resetEmailSchema), defaultValues: { email: defaultEmail } });

  async function onSubmit({ email }) {
    setFormError("");
    try {
      await requestResetCode(email);
      onSent(email);
    } catch (error) {
      setFormError(messageOf(error));
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <FormAlert message={formError} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email address</Label>
        <div className="relative">
          <Mail className={FIELD_ICON} aria-hidden="true" />
          <Input
            id="email"
            type="email"
            autoComplete="email"
            className="pl-10"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
            {...register("email")}
          />
        </div>
        <FieldError id="email-error" message={errors.email?.message} />
      </div>
      <Button type="submit" disabled={isSubmitting} className="mt-2 w-full">
        {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
        Send code
      </Button>
    </form>
  );
}

/** Step 2: the 6-digit code, checked by the API (never by Supabase in the browser, so nobody is signed in). */
function CodeStep({ email, onVerified, onStartOver }) {
  const [digits, setDigits] = useState(() => Array(CODE_LENGTH).fill(""));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS); // a code was just sent

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const code = digits.join("");

  async function verify(event) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || verifying) return;
    setError("");
    setNotice("");
    setVerifying(true);
    try {
      const { ticket } = await verifyResetCode(email, code);
      onVerified(ticket);
    } catch (failure) {
      setError(messageOf(failure));
      setVerifying(false);
    }
  }

  async function resend() {
    setError("");
    setNotice("");
    setResending(true);
    try {
      await requestResetCode(email);
      setNotice(`We sent a new code to ${email}.`);
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (failure) {
      setError(messageOf(failure));
    }
    setResending(false);
  }

  return (
    <form noValidate onSubmit={verify} className="flex flex-col gap-4">
      <StepHeading icon={MailCheck} title="Check your email">
        <p className="text-body text-muted-foreground">
          We sent a code to <span className="font-semibold text-heading">{email}</span>. Enter the 6-digit code from the email.
        </p>
        <p className="text-body-sm text-muted-foreground">{CODE_EXPIRY_NOTE}</p>
      </StepHeading>

      <CodeInput digits={digits} setDigits={setDigits} invalid={Boolean(error)} />

      <FormAlert message={error} />
      {notice && !error && (
        <p role="status" className="text-center text-body-sm text-success">
          {notice}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={code.length !== CODE_LENGTH || verifying}>
        {verifying && <Loader2 className="animate-spin" aria-hidden="true" />}
        Verify
      </Button>
      <div className="flex flex-col items-center gap-1 text-body-sm">
        <Button type="button" variant="link" onClick={resend} disabled={cooldown > 0 || resending || verifying}>
          {cooldown > 0 ? `Resend code in ${cooldown} s` : "Resend code"}
        </Button>
        <Button type="button" variant="link" onClick={onStartOver} disabled={verifying}>
          Wrong email? Start over
        </Button>
      </div>
    </form>
  );
}

function PasswordField({ id, label, autoComplete, hint, error, register }) {
  const helpId = `${id}-help`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <PasswordInput id={id} autoComplete={autoComplete} aria-invalid={Boolean(error)} aria-describedby={error || hint ? helpId : undefined} {...register} />
      {error ? (
        <FieldError id={helpId} message={error} />
      ) : (
        hint && (
          <p id={helpId} className="text-body-sm text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/** Step 3: the new password (the sign-up rule). Saving signs the account out everywhere; then the user signs in. */
function NewPasswordStep({ ticket, onSaved, onStartOver }) {
  const [formError, setFormError] = useState("");
  const [expired, setExpired] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: "", confirmPassword: "" } });

  async function onSubmit({ password, confirmPassword }) {
    setFormError("");
    try {
      await saveNewPassword(ticket, password, confirmPassword);
      onSaved();
    } catch (error) {
      if (error?.code === "RESET_EXPIRED") setExpired(true);
      const fields = (error?.details ?? []).filter((detail) => detail.path === "password" || detail.path === "confirmPassword");
      if (fields.length > 0) fields.forEach((detail) => setError(detail.path, { message: detail.message }));
      else setFormError(messageOf(error));
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <StepHeading icon={KeyRound} title="Choose a new password">
        <p className="text-body text-muted-foreground">After saving, sign in again with your new password.</p>
      </StepHeading>
      <FormAlert message={formError} />
      <PasswordField
        id="password"
        label="New password"
        autoComplete="new-password"
        hint={`${PASSWORD_RULE}.`}
        error={errors.password?.message}
        register={register("password")}
      />
      <PasswordField
        id="confirmPassword"
        label="Confirm password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        register={register("confirmPassword")}
      />
      {expired ? (
        <Button type="button" className="mt-2 w-full" onClick={onStartOver}>
          Start again
        </Button>
      ) : (
        <Button type="submit" disabled={isSubmitting} className="mt-2 w-full">
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save password
        </Button>
      )}
    </form>
  );
}

/**
 * Items 93 + 94 (owner, Dec 24, 2026): Forgot password for admin and applicant accounts. Email → the 6-digit code
 * (expires in 5 minutes; Resend 60 s after each send) → the new password → /login with "Password changed. …". Every
 * step goes through the API, which checks the account each time; the reset ticket lives only in this component's state
 * (never in storage or the address), and the browser is never signed in by a reset.
 */
export function ForgotPasswordForm() {
  const navigate = useNavigate();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [ticket, setTicket] = useState(null);

  function startOver() {
    setTicket(null);
    setStep("email");
  }

  if (step === "code") {
    return (
      <CodeStep
        email={email}
        onVerified={(next) => {
          setTicket(next);
          setStep("password");
        }}
        onStartOver={startOver}
      />
    );
  }
  if (step === "password") {
    return (
      <NewPasswordStep
        ticket={ticket}
        onSaved={() => navigate("/login", { replace: true, state: { passwordChanged: true } })}
        onStartOver={startOver}
      />
    );
  }
  return (
    <EmailStep
      defaultEmail={email}
      onSent={(sent) => {
        setEmail(sent);
        setStep("code");
      }}
    />
  );
}

import { Loader2, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

import { CODE_LENGTH, CodeInput } from "./CodeInput";

export { CODE_LENGTH };
export const RESEND_COOLDOWN_SECONDS = 60;
export const WRONG_CODE = "The code is wrong or has expired. Check it, or send a new code.";
// Item 94: true once the owner sets Supabase's Email OTP Expiration to 300 s (sign-up and reset codes alike).
export const CODE_EXPIRY_NOTE = "The code expires in 5 minutes.";

function messageFor(error) {
  if (error.status === 429 || /rate limit/i.test(error.message)) return "Too many tries. Wait a few minutes and try again.";
  if (error.name === "AuthRetryableFetchError" || error.status === 0) return "Can't reach VERA right now. Check your connection and try again.";
  return WRONG_CODE;
}

/**
 * Step 3 of sign-up (decision 41): the 6-digit code Supabase emails (Confirm signup template with {{ .Token }}).
 * Six one-digit boxes (CodeInput), Verify → verifyOtp(type "signup") → signed in → /applicant
 * (the guards send a new applicant to Setup). A code was just sent, so Resend waits 60 s, and again after each resend.
 */
export function VerifyCodeStep({ email, onStartOver }) {
  const navigate = useNavigate();
  const [digits, setDigits] = useState(() => Array(CODE_LENGTH).fill(""));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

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
    setVerifying(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code, type: "signup" });
    setVerifying(false);
    if (verifyError) {
      setError(messageFor(verifyError));
      return;
    }
    navigate("/applicant", { replace: true });
  }

  async function resend() {
    setError("");
    setNotice("");
    setResending(true);
    const { error: resendError } = await supabase.auth.resend({ type: "signup", email });
    setResending(false);
    if (resendError) {
      setError(messageFor(resendError) === WRONG_CODE ? "We couldn't send a new code. Please try again." : messageFor(resendError));
      return;
    }
    setNotice(`We sent a new code to ${email}.`);
    setCooldown(RESEND_COOLDOWN_SECONDS);
  }

  return (
    <form noValidate onSubmit={verify} className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-linear-to-br from-primary-soft to-cyan/20">
          <MailCheck className="size-6 text-primary" aria-hidden="true" />
        </span>
        <h2 className="text-section-title font-bold">Verify your email</h2>
        <p className="text-body text-muted-foreground">
          Enter the 6-digit code we sent to <span className="font-semibold text-heading">{email}</span>.
        </p>
        <p className="text-body-sm text-muted-foreground">{CODE_EXPIRY_NOTE}</p>
      </div>

      <CodeInput digits={digits} setDigits={setDigits} invalid={Boolean(error)} />

      {error && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {error}
        </p>
      )}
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
        <Button type="button" variant="link" onClick={resend} disabled={cooldown > 0 || resending}>
          {cooldown > 0 ? `Resend code in ${cooldown} s` : "Resend code"}
        </Button>
        <Button type="button" variant="link" onClick={onStartOver} disabled={verifying}>
          Wrong email? Start over
        </Button>
      </div>
    </form>
  );
}

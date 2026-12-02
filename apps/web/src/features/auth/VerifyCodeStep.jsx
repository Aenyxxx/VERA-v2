import { Loader2, MailCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabase";

export const CODE_LENGTH = 6;
export const RESEND_COOLDOWN_SECONDS = 60;
export const WRONG_CODE = "The code is wrong or has expired. Check it, or send a new code.";

function messageFor(error) {
  if (error.status === 429 || /rate limit/i.test(error.message)) return "Too many tries. Wait a few minutes and try again.";
  if (error.name === "AuthRetryableFetchError" || error.status === 0) return "Can't reach VERA right now. Check your connection and try again.";
  return WRONG_CODE;
}

/**
 * Step 3 of sign-up (decision 41): the 6-digit code Supabase emails (Confirm signup template with {{ .Token }}).
 * Six one-digit boxes (typing moves on, pasting fills all), Verify → verifyOtp(type "signup") → signed in → /applicant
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
  const boxes = useRef([]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const code = digits.join("");

  function fill(index, text) {
    const incoming = text.replace(/\D/g, "").slice(0, CODE_LENGTH - index).split("");
    if (incoming.length === 0) return;
    setDigits((current) => current.map((digit, i) => (i >= index && i < index + incoming.length ? incoming[i - index] : digit)));
    boxes.current[Math.min(index + incoming.length, CODE_LENGTH - 1)]?.focus();
  }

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
      </div>

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="sr-only">Verification code</legend>
        <div className="flex justify-center gap-2">
          {digits.map((digit, index) => (
            <Input
              key={index} // the six boxes never reorder
              ref={(el) => {
                boxes.current[index] = el;
              }}
              aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
              aria-invalid={Boolean(error)}
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              maxLength={CODE_LENGTH}
              value={digit}
              className="h-12 w-11 text-center font-heading text-section-title font-bold tabular"
              onChange={(event) => {
                const text = event.target.value;
                if (text === "") {
                  setDigits((current) => current.map((d, i) => (i === index ? "" : d)));
                  return;
                }
                fill(index, text.slice(digit ? 1 : 0) || text);
              }}
              onPaste={(event) => {
                event.preventDefault();
                fill(0, event.clipboardData.getData("text"));
              }}
              onKeyDown={(event) => {
                if (event.key === "Backspace" && !digit && index > 0) boxes.current[index - 1]?.focus();
              }}
            />
          ))}
        </div>
      </fieldset>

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

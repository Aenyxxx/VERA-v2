import { useRef } from "react";

import { Input } from "@/components/ui/input";

export const CODE_LENGTH = 6;

/**
 * The six one-digit boxes of an email code (decision 41; items 93 + 94 share them with Forgot password): typing moves
 * on, pasting fills all (non-digits ignored), Backspace in an empty box goes back. `digits` is an array of
 * CODE_LENGTH strings that the caller keeps; `setDigits` takes React's updater function.
 */
export function CodeInput({ digits, setDigits, invalid }) {
  const boxes = useRef([]);

  function fill(index, text) {
    const incoming = text.replace(/\D/g, "").slice(0, CODE_LENGTH - index).split("");
    if (incoming.length === 0) return;
    setDigits((current) => current.map((digit, i) => (i >= index && i < index + incoming.length ? incoming[i - index] : digit)));
    boxes.current[Math.min(index + incoming.length, CODE_LENGTH - 1)]?.focus();
  }

  return (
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
            aria-invalid={invalid}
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
  );
}

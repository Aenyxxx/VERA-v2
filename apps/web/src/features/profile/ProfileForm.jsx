import { zodResolver } from "@hookform/resolvers/zod";
import { EDUCATION_LEVEL_LABELS, EDUCATION_LEVELS } from "@vera/shared";
import { Loader2 } from "lucide-react";
import { Fragment, useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";

import { DeclarationDialog } from "@/components/shared/DeclarationDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { FieldLabel } from "@/components/shared/FieldLabel";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ageFrom } from "@/lib/format";
import { cn } from "@/lib/utils";

import { AddressFields } from "./AddressFields";
import { fieldLabel, INVALID_FIELDS_MESSAGE, issueTarget, PROFILE_FIELDS } from "./fields";
import { profileSchema, toFormValues } from "./schemas";

// Decision 39-1 (amends 35-3): the fields use the shared look of `ui/input` and SELECT_CLASS: editable = white (also
// in OS dark mode, no autofill tint); Age and Email (disabled) = light gray with readable text.

function Field({ id, label, required = false, hint, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      {children}
      {error ? <FieldError id={`${id}-error`} message={error} /> : hint && <p className="text-body-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 w-full border-b border-border pb-2 font-heading text-card-title font-bold text-heading">{title}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** Item 88: a button in the invalid-fields list takes the applicant to the field (scrolled to the middle, focused). */
function focusField(name) {
  const element = document.getElementById(name);
  element?.scrollIntoView?.({ block: "center" });
  element?.focus({ preventScroll: true });
}

/**
 * The applicant's profile card (FR-PROF-02/04): every field editable, age computed from the birthday,
 * email read-only (it is the login). Used by setup (confirm) and by the dashboard profile card (view/edit).
 * `readOnly` shows the same fields disabled, without the action footer.
 * Decision 49: the submit opens the declaration first; `onSubmit` runs only after **Confirm and save**, with
 * `declarationAccepted: true` (Part B: the API requires it and stores it).
 * Item 72 (Setup only): `restoredValues` = form values from a restored draft (used instead of the profile's);
 * `onValuesChange(values)` gets the form values on every change.
 * Item 88: a required field shows "(Required)" beside its label and aria-required on its control (not in view mode).
 * The message at the bottom lists the fields to fix by name ("Some fields are invalid: Birthday, ZIP code"), each a
 * button to the field, updated as they are fixed; never their values. `serverIssues` = a 400's details: a profile
 * field's error shows beside it and in the list. `extraIssues` = entries from outside the form (Setup: skills and work
 * history; `{ key, label, onSelect, blocking }`), listed first; a `blocking` one (the browser's own check) shows after
 * the first Confirm and stops the submit.
 */
export function ProfileForm({
  profile,
  email,
  onSubmit,
  readOnly = false,
  submitting = false,
  submitLabel = "Confirm profile",
  serverError,
  serverIssues,
  extraIssues = [],
  secondaryAction,
  restoredValues = null,
  onValuesChange,
}) {
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    subscribe,
    getValues,
    formState: { errors, isSubmitted },
  } = useForm({ resolver: zodResolver(profileSchema), defaultValues: restoredValues ?? toFormValues(profile) });

  useEffect(() => {
    if (!onValuesChange) return undefined;
    return subscribe({ formState: { values: true }, callback: () => onValuesChange(getValues()) });
  }, [subscribe, getValues, onValuesChange]);
  // Decision 49 Part B: the ticked declaration goes with the save; the API stores it (consent_record).
  const declaration = useConfirmedSubmit((values) => onSubmit({ ...values, declarationAccepted: true }));

  // item 88: the server's field errors go beside their fields (and so into the list); fixing the field clears them
  useEffect(() => {
    for (const issue of serverIssues ?? []) {
      const target = issueTarget(issue.path);
      if (target?.kind === "profile") setError(target.name, { type: "server", message: issue.message });
    }
  }, [serverIssues, setError]);

  const birthdate = useWatch({ control, name: "birthdate" });
  const age = ageFrom(birthdate);

  const required = (name) => !readOnly && Boolean(PROFILE_FIELDS[name].required);
  const field = (name) => ({ id: name, label: fieldLabel(name), required: required(name), error: errors[name]?.message });
  const input = (name) => ({
    id: name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    "aria-required": required(name) || undefined,
    ...register(name),
  });

  // item 88: the fields to fix, in page order (the entries from outside the form come first, as on the page)
  const issues = [
    ...extraIssues.filter((issue) => isSubmitted || !issue.blocking),
    ...Object.keys(PROFILE_FIELDS)
      .filter((name) => errors[name])
      .map((name) => ({ key: name, label: PROFILE_FIELDS[name].label, onSelect: () => focusField(name) })),
  ];
  // a 400 whose fields are all named in the list is shown by the list alone (it goes with the last fix)
  const listed = serverIssues?.length > 0 && serverIssues.every((issue) => issueTarget(issue.path));
  const serverText = listed ? null : serverError;

  function submit(values) {
    if (extraIssues.some((issue) => issue.blocking)) return; // item 88: the skills or work history need a fix first
    declaration.ask(values);
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-8">
        <fieldset
          disabled={readOnly}
          className={cn(
            "flex min-w-0 flex-col gap-8",
            // view mode: same layout, light gray disabled fields with heading-colour text (decision 39-1)
            readOnly && "[&_input:disabled]:text-heading [&_select:disabled]:text-heading",
          )}
        >
          <Section title="Personal information">
            <Field {...field("firstName")}>
              <Input autoComplete="given-name" {...input("firstName")} />
            </Field>
            <Field {...field("middleName")}>
              <Input autoComplete="additional-name" {...input("middleName")} />
            </Field>
            <Field {...field("lastName")}>
              <Input autoComplete="family-name" {...input("lastName")} />
            </Field>
            <Field {...field("suffix")} hint="e.g. Jr., Sr., III">
              <Input autoComplete="honorific-suffix" {...input("suffix")} />
            </Field>
            <Field {...field("birthdate")}>
              <Input type="date" autoComplete="bday" {...input("birthdate")} />
            </Field>
            <Field id="age" label="Age">
              <Input id="age" value={age ?? ""} placeholder="From your birthday" readOnly disabled />
            </Field>
            <Field {...field("gender")}>
              <select className={SELECT_CLASS} {...input("gender")}>
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </Field>
            <Field {...field("heightCm")}>
              <Input type="number" inputMode="decimal" step="0.1" {...input("heightCm")} />
            </Field>
            <Field id="email" label="Email">
              <Input id="email" value={email ?? ""} readOnly disabled />
            </Field>
            <Field {...field("contactNumber")} hint="e.g. 0917 123 4567">
              <Input type="tel" autoComplete="tel" {...input("contactNumber")} />
            </Field>
          </Section>

          <Section title="Address">
            <AddressFields control={control} setValue={setValue} input={input} errors={errors} required={!readOnly} />
          </Section>

          <Section title="Education">
            <Field {...field("educationLevel")}>
              <select className={SELECT_CLASS} {...input("educationLevel")}>
                <option value="">Select education level</option>
                {EDUCATION_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {EDUCATION_LEVEL_LABELS[level]}
                  </option>
                ))}
              </select>
            </Field>
          </Section>
        </fieldset>

        {(issues.length > 0 || serverText) && (
          <div role="alert" className="flex flex-col gap-1 rounded-md bg-error-soft px-3 py-2 text-body text-error">
            {issues.length > 0 && (
              <p>
                {INVALID_FIELDS_MESSAGE}:{" "}
                {issues.map((issue, index) => (
                  <Fragment key={issue.key}>
                    {index > 0 && ", "}
                    <button
                      type="button"
                      onClick={issue.onSelect}
                      className="rounded-sm font-semibold underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
                    >
                      {issue.label}
                    </button>
                  </Fragment>
                ))}
              </p>
            )}
            {serverText && (issues.length === 0 || serverText !== INVALID_FIELDS_MESSAGE) && <p>{serverText}</p>}
          </div>
        )}

        {!readOnly && (
          <div className="flex flex-col-reverse gap-3 border-t pt-6 sm:flex-row sm:justify-end">
            {secondaryAction}
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {submitLabel}
            </Button>
          </div>
        )}
      </form>
      <DeclarationDialog {...declaration.confirmProps} />
    </>
  );
}

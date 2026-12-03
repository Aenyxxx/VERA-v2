import { zodResolver } from "@hookform/resolvers/zod";
import { EDUCATION_LEVEL_LABELS, EDUCATION_LEVELS } from "@vera/shared";
import { Info, Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";

import { DeclarationDialog } from "@/components/shared/DeclarationDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { PageHeader } from "@/components/shared/PageHeader";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useExtracted, useSaveExtracted } from "@/features/extracted/api";
import { SkillChips } from "@/features/extracted/SkillChips";

// Mirrors apps/api/src/modules/extracted/extracted.schemas.js (education + contact; the chips have their own rules).
const schema = z.object({
  educationLevel: z.enum(EDUCATION_LEVELS, "Select your highest education level"),
  contactNumber: z
    .string()
    .trim()
    .min(1, "Enter your contact number")
    .pipe(z.string().regex(/^[0-9+()\-\s]{7,20}$/, "Enter a valid contact number")),
});

function Section({ title, description, children }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div>
        <h2 className="font-heading text-card-title font-bold text-heading">{title}</h2>
        {description && <p className="text-body-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function ReviewForm({ data }) {
  const navigate = useNavigate();
  const save = useSaveExtracted();
  const [skills, setSkills] = useState(data.skills);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { educationLevel: data.educationLevel, contactNumber: data.contactNumber ?? "" } });
  const declaration = useConfirmedSubmit((values) =>
    save.mutate(
      { ...values, skills, declarationAccepted: true },
      {
        onSuccess: () => {
          toast.success("Your details are saved.");
          navigate("/applicant");
        },
      },
    ),
  );

  return (
    <form noValidate onSubmit={handleSubmit(declaration.ask)} className="flex flex-col gap-6">
      {data.lowConfidenceWords.length > 0 && (
        <p role="note" className="flex gap-2 rounded-lg bg-warning-soft px-4 py-3 text-body-sm text-warning">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            VERA read your resume from a scan and was unsure of: <strong>{data.lowConfidenceWords.join(", ")}</strong>. Check the
            marked skills and your details below.
          </span>
        </p>
      )}

      <Section title="Skills" description="These are matched to each job's required skills. Remove what is wrong and add what is missing.">
        <SkillChips skills={skills} onChange={setSkills} lowConfidenceWords={data.lowConfidenceWords} disabled={save.isPending} />
      </Section>

      <Section title="Education">
        <div className="flex flex-col gap-1.5 sm:max-w-sm">
          <Label htmlFor="educationLevel" className="font-semibold text-heading">
            Highest education level
          </Label>
          <select
            id="educationLevel"
            className={SELECT_CLASS}
            aria-invalid={Boolean(errors.educationLevel)}
            aria-describedby={errors.educationLevel ? "educationLevel-error" : undefined}
            {...register("educationLevel")}
          >
            {EDUCATION_LEVELS.map((level) => (
              <option key={level} value={level}>
                {EDUCATION_LEVEL_LABELS[level]}
              </option>
            ))}
          </select>
          <FieldError id="educationLevel-error" message={errors.educationLevel?.message} />
        </div>
      </Section>

      <Section title="Contact">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contactNumber" className="font-semibold text-heading">
              Contact number
            </Label>
            <Input
              id="contactNumber"
              autoComplete="tel"
              aria-invalid={Boolean(errors.contactNumber)}
              aria-describedby={errors.contactNumber ? "contactNumber-error" : undefined}
              {...register("contactNumber")}
            />
            <FieldError id="contactNumber-error" message={errors.contactNumber?.message} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email" className="font-semibold text-heading">
              Email
            </Label>
            <Input id="email" value={data.email} readOnly disabled />
          </div>
        </div>
      </Section>

      {save.error && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {save.error.message}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link to="/applicant" className={buttonVariants({ variant: "secondary" })}>
          Cancel
        </Link>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save details
        </Button>
      </div>

      <DeclarationDialog {...declaration.confirmProps} pending={save.isPending} />
    </form>
  );
}

/**
 * Review extracted details (decision 44; p2), from My Profile → Edit extracted data: the skills as chips, education
 * and contact; words OCR was unsure of are marked. Save asks for the declaration (49) and adds a data version. If an
 * application is still in screening, its matching follows the new skills (the applicant is not told of a score, A27).
 */
export default function ReviewExtracted() {
  const extracted = useExtracted();
  return (
    <>
      <PageHeader title="Review extracted details" description="Check what VERA read from your resume." />
      {extracted.isPending ? (
        <div className="flex flex-col gap-4" aria-label="Loading your details">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : extracted.isError ? (
        <EmptyState
          title="Your details could not be loaded"
          description={extracted.error.message}
          action={<Button onClick={() => extracted.refetch()}>Try again</Button>}
        />
      ) : (
        <ReviewForm data={extracted.data} />
      )}
    </>
  );
}

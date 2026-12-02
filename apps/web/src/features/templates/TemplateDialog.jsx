import { zodResolver } from "@hookform/resolvers/zod";
import { EDUCATION_LEVEL_LABELS, EDUCATION_LEVELS } from "@vera/shared";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useController, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ReapplyRuleFields } from "@/features/reapply/ReapplyRuleFields";
import { ruleValues } from "@/features/reapply/summary";
import { weightTotal } from "@/features/vacancies/schemas";
import { SkillPicker } from "@/features/vacancies/SkillPicker";
import { ApiError } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

import { useSaveTemplate, useTemplate } from "./api";
import { templateFormSchema, templateValues, toTemplatePayload } from "./schemas";

function Field({ id, label, error, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** Decision 52: the template's optional reapply rule (unticked = vacancies from it use their client's rule). */
function TemplateReapply({ control }) {
  const { field, fieldState } = useController({ control, name: "reapply" });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">Reapply rule</legend>
      <label className="flex items-center gap-2 text-body font-semibold text-heading">
        <Checkbox checked={field.value !== null} onCheckedChange={(checked) => field.onChange(checked === true ? ruleValues(null) : null)} />
        Set a reapply rule for this template
      </label>
      {field.value === null ? (
        <p className="text-body-sm text-muted-foreground">Vacancies from this template use their client's reapply rule.</p>
      ) : (
        <ReapplyRuleFields
          idPrefix="template-reapply"
          value={field.value}
          onChange={field.onChange}
          errors={{ waitValue: fieldState.error?.waitValue?.message }}
        />
      )}
    </fieldset>
  );
}

/** The form; `template` is null when adding. Remounted per template (key) so it starts from the stored values. */
function TemplateForm({ template, jobRoles, rubric, onClose }) {
  const save = useSaveTemplate(template?.templateId);
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(templateFormSchema), defaultValues: templateValues(template) });
  const total = weightTotal(useWatch({ control, name: "weights" }));

  // The roles offered: the active ones, plus this template's own role if it was deactivated later (kept).
  const roles =
    template && !jobRoles.some((r) => r.jobRoleId === template.jobRoleId)
      ? [...jobRoles, { jobRoleId: template.jobRoleId, name: `${template.jobRoleName} (inactive)` }]
      : jobRoles;

  function send(values) {
    setFormError("");
    save.mutate(toTemplatePayload(values), {
      onSuccess: (saved) => {
        toast.success(template ? "Template saved" : `Template "${saved.name}" added`);
        onClose();
      },
      onError: (error) => {
        const details = error instanceof ApiError && Array.isArray(error.details) ? error.details : [];
        details.forEach((d) => setError(d.path === "sectionWeights" ? "weights" : d.path, { message: d.message }));
        if (details.length === 0) setFormError(error.message);
      },
    });
  }
  const confirm = useConfirmedSubmit(send);
  const field = (name) => ({ id: `template-${name}`, "aria-invalid": Boolean(errors[name]), ...register(name) });
  const name = confirm.values?.name?.trim() || "this template";

  return (
    <>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          // the dialog is portalled, but React still bubbles submit to a form around it
          event.stopPropagation();
          return handleSubmit(confirm.ask)(event);
        }}
      >
        {formError && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
            {formError}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="template-jobRoleId" label="Job role" error={errors.jobRoleId?.message}>
            <select className={SELECT_CLASS} {...field("jobRoleId")}>
              <option value="">Select a job role</option>
              {roles.map((r) => (
                <option key={r.jobRoleId} value={r.jobRoleId}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="template-name" label="Template name" error={errors.name?.message}>
            <Input maxLength={100} placeholder="e.g. Cashier · standard" {...field("name")} />
          </Field>
        </div>
        <Field id="template-jobDescription" label="Description (optional)" error={errors.jobDescription?.message}>
          <Textarea {...field("jobDescription")} />
        </Field>
        <Field id="template-keyResponsibilities" label="Key responsibilities (optional)" error={errors.keyResponsibilities?.message}>
          <Textarea {...field("keyResponsibilities")} />
        </Field>
        <Field id="template-experienceRequirement" label="Experience requirement (optional)" error={errors.experienceRequirement?.message}>
          <Textarea {...field("experienceRequirement")} />
        </Field>
        <Field id="template-minEducationLevel" label="Minimum education (optional)">
          <select className={SELECT_CLASS} {...field("minEducationLevel")}>
            <option value="">Any</option>
            {EDUCATION_LEVELS.map((level) => (
              <option key={level} value={level}>
                {EDUCATION_LEVEL_LABELS[level]}
              </option>
            ))}
          </select>
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body font-semibold text-heading">Competency weights</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {rubric.map((section) => (
              <div key={section.sectionCode} className="flex flex-col gap-1">
                <Label htmlFor={`template-weight-${section.sectionCode}`}>
                  {section.sectionCode}. {section.sectionName}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id={`template-weight-${section.sectionCode}`}
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    placeholder="0"
                    className="text-right tabular"
                    {...register(`weights.${section.sectionCode}`)}
                  />
                  <span className="text-body text-muted-foreground">%</span>
                </div>
                <FieldError id={`template-weight-${section.sectionCode}-error`} message={errors.weights?.[section.sectionCode]?.message} />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <FieldError id="template-weights-error" message={errors.weights?.message} />
            <Badge
              role="status"
              aria-label={`Total ${total}%`}
              className={cn("ml-auto px-3 py-1 tabular", total === 100 ? "bg-success-soft text-success" : "bg-error-soft text-error")}
            >
              Total {total}%
            </Badge>
          </div>
        </fieldset>

        <SkillPicker control={control} initialSkills={template?.skills ?? []} />

        <TemplateReapply control={control} />

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {template ? "Save template" : "Add template"}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        {...confirm.confirmProps}
        title={template ? `Save the changes to ${name}?` : `Add the template ${name}?`}
        description="New vacancies started from this template are filled with these values. Vacancies made before keep theirs. A template never holds a company or slots."
        confirmLabel={template ? "Save template" : "Add template"}
      />
    </>
  );
}

/**
 * Add or edit a vacancy template (decision 51, Settings → Job roles and skills): job role, name, description,
 * responsibilities, experience, minimum education, section weights A/B/C (total 100) and skills from the bank.
 * `templateId` null = add. `jobRoles` = the active roles; `rubric` = the competency sections (names for A/B/C).
 */
export function TemplateDialog({ open, templateId, jobRoles, rubric, onClose }) {
  const template = useTemplate(templateId);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{templateId ? "Edit template" : "Add template"}</DialogTitle>
          <DialogDescription>Every field fills the vacancy form and stays editable there.</DialogDescription>
        </DialogHeader>
        {templateId && template.isPending ? (
          <Skeleton className="h-96 w-full" />
        ) : templateId && template.isError ? (
          <p role="alert" className="text-body text-error">
            {template.error.message}
          </p>
        ) : (
          <TemplateForm key={templateId ?? "new"} template={templateId ? template.data : null} jobRoles={jobRoles} rubric={rubric} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

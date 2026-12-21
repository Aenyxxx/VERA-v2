import { VACANCY_STATUS_LABELS } from "@vera/shared";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Chip } from "@/components/shared/Chip";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DetailDialog } from "@/components/shared/DetailDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/apiClient";
import { formatDate } from "@/lib/format";

import { SKILL_APPLICANTS_ALL, useDeleteSkill, useSaveSkill, useSetSkillStatus, useSkill, useSkillApplicants, useSkillCategories } from "./api";

const NEW_CATEGORY = "__new__";
const clean = (text) => text.trim().replace(/\s+/g, " ");

/** The panel's form; `skill` is null when adding. Remounted per skill (key) so it starts from the stored values. */
function SkillForm({ skill, categories, onSaved, onClose }) {
  const save = useSaveSkill(skill?.skillId);
  const setStatus = useSetSkillStatus(skill?.skillId);
  const remove = useDeleteSkill(skill?.skillId);
  const [name, setName] = useState(skill?.name ?? "");
  const [category, setCategory] = useState(skill?.categoryId ?? "");
  const [newCategory, setNewCategory] = useState("");
  const [aliases, setAliases] = useState(skill?.aliases ?? []);
  const [draft, setDraft] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [confirming, setConfirming] = useState(null); // "save" | "delete" | "status"

  function addAlias() {
    const alias = clean(draft);
    if (!alias) return;
    if (aliases.some((a) => a.toLowerCase() === alias.toLowerCase())) {
      setErrors((e) => ({ ...e, aliases: `"${alias}" is already in the list.` }));
      return;
    }
    setAliases([...aliases, alias]);
    setDraft("");
    setErrors((e) => ({ ...e, aliases: undefined }));
  }

  /** The checks the API makes too, so the confirm opens only for a complete form. */
  function validate() {
    const next = {};
    if (!clean(name)) next.name = "Enter the skill name";
    if (!category) next.categoryId = "Choose a category";
    if (category === NEW_CATEGORY && !clean(newCategory)) next.newCategory = "Enter the category name";
    if (aliases.some((a) => a.toLowerCase() === clean(name).toLowerCase())) {
      next.aliases = "The skill name cannot also be one of its wordings.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function showApiError(error) {
    const details = error instanceof ApiError && Array.isArray(error.details) ? error.details : [];
    if (details.length === 0) {
      setFormError(error.message);
      return;
    }
    setErrors(Object.fromEntries(details.map((d) => [d.path, d.message])));
  }

  function submitSave() {
    setFormError("");
    const body = {
      name: clean(name),
      aliases,
      ...(category === NEW_CATEGORY ? { newCategory: clean(newCategory) } : { categoryId: category }),
    };
    save.mutate(body, {
      onSuccess: (saved) => {
        toast.success(skill ? "Skill saved" : "Skill added to the bank");
        setConfirming(null);
        onSaved?.(saved);
        onClose();
      },
      onError: (error) => {
        setConfirming(null);
        showApiError(error);
      },
    });
  }

  const used = skill?.vacancyCount ?? 0;
  const busy = save.isPending || setStatus.isPending || remove.isPending;

  return (
    <form
      noValidate
      className="flex flex-col gap-5 px-4 pb-6 sm:px-6"
      onSubmit={(event) => {
        event.preventDefault();
        // the panel is portalled, but React still bubbles submit to a form around it (the vacancy form)
        event.stopPropagation();
        if (validate()) setConfirming("save");
      }}
    >
      {formError && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {formError}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="skill-name">Skill name</Label>
        <Input
          id="skill-name"
          value={name}
          maxLength={100}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "skill-name-error" : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        <FieldError id="skill-name-error" message={errors.name} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="skill-category">Category</Label>
        <select
          id="skill-category"
          className={SELECT_CLASS}
          value={category}
          aria-invalid={Boolean(errors.categoryId)}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="">Select category</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
          <option value={NEW_CATEGORY}>New category…</option>
        </select>
        <FieldError id="skill-category-error" message={errors.categoryId} />
        {category === NEW_CATEGORY && (
          <>
            <Label htmlFor="skill-new-category" className="mt-2">
              New category name
            </Label>
            <Input
              id="skill-new-category"
              value={newCategory}
              maxLength={60}
              aria-invalid={Boolean(errors.newCategory)}
              onChange={(event) => setNewCategory(event.target.value)}
            />
            <FieldError id="skill-new-category-error" message={errors.newCategory} />
          </>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="skill-alias">Other names on resumes</Label>
        {aliases.length > 0 && (
          // item 77: tidy columns, as every skill list; item 86: in its own scroll box, a new wording scrolled into view
          <SkillGrid
            label="Other names on resumes"
            revealAdded
            items={aliases}
            getKey={(alias) => alias.toLowerCase()}
            renderItem={(alias) => <Chip onRemove={() => setAliases(aliases.filter((a) => a !== alias))}>{alias}</Chip>}
          />
        )}
        <div className="flex gap-2">
          <Input
            id="skill-alias"
            value={draft}
            maxLength={100}
            placeholder="e.g. till operation"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addAlias();
              }
            }}
          />
          <Button type="button" variant="secondary" onClick={addAlias}>
            <Plus aria-hidden="true" />
            Add
          </Button>
        </div>
        <p className="text-body-sm text-muted-foreground">
          Words applicants write on resumes that mean this skill. Example: &quot;MS Excel&quot; for Excel. VERA matches them as
          this skill on resumes saved from now on.
        </p>
        <FieldError id="skill-alias-error" message={errors.aliases} />
      </div>

      {skill && (
        <section aria-label="Used by vacancies" className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-heading">Used by vacancies ({used})</h3>
          {used === 0 ? (
            <p className="text-body-sm text-muted-foreground">No vacancy uses this skill.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-body-sm">
              {skill.vacancies.map((v) => (
                <li key={v.vacancyId}>
                  <span className="font-medium text-heading">{v.jobTitle}</span> · {v.companyName} ·{" "}
                  {VACANCY_STATUS_LABELS[v.status]?.label ?? v.status}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {skill && <SkillApplicants key={skill.skillId} skillId={skill.skillId} />}

      <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:justify-between">
        <div className="flex gap-2">
          {skill && used === 0 && (
            <Button type="button" variant="secondary" className="text-error" disabled={busy} onClick={() => setConfirming("delete")}>
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          )}
          {skill && (used > 0 || !skill.isActive) && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirming("status")}>
              {skill.isActive ? "Deactivate" : "Activate"}
            </Button>
          )}
        </div>
        <Button type="submit" disabled={busy}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {skill ? "Save" : "Add skill"}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming === "save"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={skill ? "Save this skill?" : "Add this skill to the bank?"}
        description={`"${clean(name)}" with ${aliases.length} other ${aliases.length === 1 ? "wording" : "wordings"}.`}
        confirmLabel={skill ? "Save" : "Add skill"}
        pending={save.isPending}
        onConfirm={submitSave}
      />
      <ConfirmDialog
        open={confirming === "delete"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Delete this skill?"
        description={`"${skill?.name}" and its wording are removed from the bank. No vacancy uses it.`}
        confirmLabel="Delete skill"
        destructive
        pending={remove.isPending}
        error={remove.error?.message}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success("Skill deleted");
              setConfirming(null);
              onClose();
            },
          })
        }
      />
      <ConfirmDialog
        open={confirming === "status"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={skill?.isActive ? "Deactivate this skill?" : "Activate this skill?"}
        description={
          skill?.isActive
            ? `"${skill?.name}" is used by ${used} ${used === 1 ? "vacancy" : "vacancies"}, so it cannot be deleted. Deactivated, it stays on those vacancies but is not offered for new ones.`
            : `"${skill?.name}" is offered again when HR picks a vacancy's skills.`
        }
        confirmLabel={skill?.isActive ? "Deactivate" : "Activate"}
        pending={setStatus.isPending}
        error={setStatus.error?.message}
        onConfirm={() =>
          setStatus.mutate(!skill.isActive, {
            onSuccess: () => {
              toast.success(skill.isActive ? "Skill deactivated" : "Skill activated");
              setConfirming(null);
            },
          })
        }
      />
    </form>
  );
}

/**
 * Decision 50 Part B: the applicants whose latest skills save has this skill (most recent first). Decision 74 (Applicant
 * Management removed): "Show all (N)" expands the list here, up to SKILL_APPLICANTS_ALL.
 */
function SkillApplicants({ skillId }) {
  const [all, setAll] = useState(false);
  const applicants = useSkillApplicants(skillId, all ? SKILL_APPLICANTS_ALL : 5);
  const total = applicants.data?.total ?? 0;
  const shown = applicants.data?.applicants.length ?? 0;
  return (
    <section aria-label="Applicants with this skill" className="flex flex-col gap-2">
      <h3 className="text-body font-semibold text-heading">Applicants with this skill ({applicants.isPending ? "…" : total})</h3>
      {applicants.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : applicants.isError ? (
        <p className="text-body-sm text-error">The applicants could not be loaded.</p>
      ) : total === 0 ? (
        <p className="text-body-sm text-muted-foreground">No applicant has this skill yet.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1 text-body-sm">
            {applicants.data.applicants.map((a) => (
              <li key={a.applicantId} className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-heading">{a.name}</span>
                {a.inTalentPool && <Badge variant="secondary">Talent pool</Badge>}
                <span className="text-muted-foreground">since {formatDate(a.since)}</span>
              </li>
            ))}
          </ul>
          {!all && total > shown && (
            <button type="button" onClick={() => setAll(true)} className="self-start text-body-sm font-semibold text-primary hover:underline">
              Show all ({total})
            </button>
          )}
          {all && applicants.isPlaceholderData && <p className="text-body-sm text-muted-foreground">Loading…</p>}
          {all && !applicants.isPlaceholderData && total > shown && (
            <p className="text-body-sm text-muted-foreground">
              Showing the {shown} most recent of {total}.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Decision 50 Part A (p7): the skill panel (decision 62: a centered dialog, full screen on phones): name, category (or a new one), "Other names on resumes", the
 * vacancies that use it; Save asks first; Delete only when unused, else Deactivate / Activate (each asks first).
 * `skillId` null = add a new skill. `onSaved(skill)` gets the saved skill (the vacancy form adds it as a chip).
 */
export function SkillPanel({ open, skillId, onClose, onSaved }) {
  const skill = useSkill(skillId);
  const categories = useSkillCategories();
  const loading = categories.isPending || (skillId && skill.isPending);

  return (
    <DetailDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      className="bg-background"
      header={
        <SheetHeader className="px-4 pt-6 sm:px-6">
          <SheetTitle>{skillId ? (skill.data?.name ?? "Skill") : "Add skill"}</SheetTitle>
          <SheetDescription>
            {skillId && skill.data
              ? `${skill.data.categoryName}${skill.data.isActive ? "" : " · Inactive"}`
              : "A skill vacancies can require."}
          </SheetDescription>
        </SheetHeader>
      }
    >
        {loading ? (
          <div className="flex flex-col gap-4 px-4 sm:px-6" aria-busy="true">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : skill.isError || categories.isError ? (
          <p role="alert" className="px-4 text-body text-error sm:px-6">
            {(skill.error ?? categories.error).message}
          </p>
        ) : (
          <SkillForm
            key={skillId ?? "new"}
            skill={skillId ? skill.data : null}
            categories={categories.data}
            onSaved={onSaved}
            onClose={onClose}
          />
        )}
    </DetailDialog>
  );
}

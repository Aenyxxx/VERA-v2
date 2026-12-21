import { BookCheck, Plus, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { Chip } from "@/components/shared/Chip";
import { FieldError } from "@/components/shared/FieldError";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { useSkillLookup } from "./api";
import { needsCheck, skillProblem, SKILLS_MAX } from "./skills";

/**
 * The applicant's skills as chips (decision 44; p2): remove (×) or add one at a time. A chip holding a word OCR was
 * unsure of is marked "Check this". Decision 50 Part B (MAT-06): each chip says whether the skills bank knows it —
 * "Skills bank" (its own name), "→ Cash handling" (read as that skill), or "Not in the bank" (HR reviews such terms).
 * The labels come from the lookup; the save maps again. `onChange(skills)` gets the new list.
 * Decision 66: `readOnly` (My Profile) shows the chips with their labels only: no ×, no Add (skills change only at the
 * review right after an upload).
 * Item 77: the chips sit in tidy columns (SkillGrid); `columns="narrow"` (at most 2) for a dialog or a card.
 * Item 86: a long list scrolls inside its own box; the Add field, its error and the count stay below the box, always
 * visible, and an added skill is scrolled into view.
 */
export function SkillChips({ skills, onChange, lowConfidenceWords = [], disabled = false, readOnly = false, columns = "wide" }) {
  const inputId = useId();
  const lookup = useSkillLookup(skills);
  const bankOf = (skill) => lookup.data?.find((entry) => entry.text === skill);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  function add() {
    const problem = skillProblem(draft, skills);
    setError(problem);
    if (problem) return;
    onChange([...skills, draft.trim()]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-3">
      {skills.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          {readOnly ? "No skills were read from your resume." : "No skills yet. Add the skills you have, one at a time."}
        </p>
      ) : (
        <SkillGrid
          label="Skills"
          columns={columns}
          revealAdded={!readOnly}
          items={skills}
          getKey={(skill) => skill}
          renderItem={(skill) => {
            const check = needsCheck(skill, lowConfidenceWords);
            const bank = bankOf(skill);
            const unmapped = bank && !bank.skillName;
            return (
              <Chip
                label={skill}
                onRemove={disabled || readOnly ? undefined : () => onChange(skills.filter((s) => s !== skill))}
                className={check ? "bg-warning-soft text-warning" : unmapped ? "bg-surface-subtle text-heading" : undefined}
              >
                {check && <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />}
                {!check && bank?.skillName && <BookCheck className="size-3.5 shrink-0" aria-hidden="true" />}
                {skill}
                {check && <span className="text-label-sm font-semibold"> · Check this</span>}
                {bank?.via === "alias" && <span className="text-label-sm font-semibold"> → {bank.skillName}</span>}
                {bank?.via === "name" && <span className="text-label-sm"> · Skills bank</span>}
                {unmapped && <span className="text-label-sm text-muted-foreground"> · Not in the bank</span>}
              </Chip>
            );
          }}
        />
      )}
      {!readOnly && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={inputId} className="font-semibold text-heading">
            Add a skill
          </Label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={draft}
              disabled={disabled}
              maxLength={100}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${inputId}-error` : undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                }
              }}
            />
            <Button type="button" variant="secondary" disabled={disabled} onClick={add}>
              <Plus aria-hidden="true" />
              Add
            </Button>
          </div>
          <FieldError id={`${inputId}-error`} message={error} />
          <p className="text-body-sm text-muted-foreground">
            {skills.length} of {SKILLS_MAX} skills · one skill per chip, as it should be matched to jobs.
          </p>
        </div>
      )}
    </div>
  );
}

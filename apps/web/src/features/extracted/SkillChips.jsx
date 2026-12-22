import { Plus, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { Chip } from "@/components/shared/Chip";
import { FieldError } from "@/components/shared/FieldError";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { needsCheck, skillProblem, SKILLS_MAX } from "./skills";

export const AMBER_NOTE = "Skills in amber were hard to read. Please check them.";

/**
 * The applicant's skills as chips (decision 44; p2): remove (×) or add one at a time.
 * Item 88: a chip shows the skill name only, exactly as written or as the resume says (decision 50 Part B's bank labels,
 * the alias arrow, the book icon and the grey tint are gone; the bank lookup with them). A chip holding a word OCR was
 * unsure of stays amber, with a small warning icon and "Check this skill" for screen readers (never colour alone), and
 * one line above the chips says what amber means while at least one chip is amber. `onChange(skills)` gets the new list.
 * Decision 66: `readOnly` (My Profile) shows the chips only: no ×, no Add (skills change only at the review right after
 * an upload).
 * Item 77: the chips sit in tidy columns (SkillGrid); `columns="narrow"` (at most 2) for a dialog or a card.
 * Item 86: a long list scrolls inside its own box; the Add field, its error and the count stay below the box, always
 * visible, and an added skill is scrolled into view.
 */
export function SkillChips({ skills, onChange, lowConfidenceWords = [], disabled = false, readOnly = false, columns = "wide" }) {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const anyAmber = skills.some((skill) => needsCheck(skill, lowConfidenceWords));

  function add() {
    const problem = skillProblem(draft, skills);
    setError(problem);
    if (problem) return;
    onChange([...skills, draft.trim()]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-3">
      {anyAmber && <p className="text-body-sm text-warning">{AMBER_NOTE}</p>}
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
            return (
              <Chip
                label={skill}
                onRemove={disabled || readOnly ? undefined : () => onChange(skills.filter((s) => s !== skill))}
                className={check ? "bg-warning-soft text-warning" : undefined}
              >
                {check && <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />}
                {skill}
                {check && <span className="sr-only"> Check this skill</span>}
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

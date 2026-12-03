import { Plus, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { Chip } from "@/components/shared/Chip";
import { FieldError } from "@/components/shared/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { needsCheck, skillProblem, SKILLS_MAX } from "./skills";

/**
 * The applicant's skills as chips (decision 44; p2): remove (×) or add one at a time. A chip holding a word OCR was
 * unsure of is marked "Check this". Bank mapping comes with decision 50 Part B. `onChange(skills)` gets the new list.
 */
export function SkillChips({ skills, onChange, lowConfidenceWords = [], disabled = false }) {
  const inputId = useId();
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
        <p className="text-body-sm text-muted-foreground">No skills yet. Add the skills you have, one at a time.</p>
      ) : (
        <ul aria-label="Skills" className="flex flex-wrap gap-2">
          {skills.map((skill) => {
            const check = needsCheck(skill, lowConfidenceWords);
            return (
              <li key={skill}>
                <Chip label={skill} onRemove={disabled ? undefined : () => onChange(skills.filter((s) => s !== skill))} className={check ? "bg-warning-soft text-warning" : undefined}>
                  {check && <TriangleAlert className="size-3.5" aria-hidden="true" />}
                  {skill}
                  {check && <span className="text-label-sm font-semibold"> · Check this</span>}
                </Chip>
              </li>
            );
          })}
        </ul>
      )}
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
    </div>
  );
}

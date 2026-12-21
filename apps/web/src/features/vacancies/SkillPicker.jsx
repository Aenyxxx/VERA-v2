import { Check, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useController } from "react-hook-form";

import { Chip } from "@/components/shared/Chip";
import { FieldError } from "@/components/shared/FieldError";
import { SkillGrid, SkillScrollBox } from "@/components/shared/SkillGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useSkillOptions } from "@/features/skills/api";
import { SkillPanel } from "@/features/skills/SkillPanel";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";

/** Options (ordered by category, then name) → [[category, skills]] in the same order. */
function groupByCategory(options) {
  const groups = new Map();
  for (const option of options) {
    if (!groups.has(option.categoryName)) groups.set(option.categoryName, []);
    groups.get(option.categoryName).push(option);
  }
  return [...groups];
}

/**
 * Decision 50 Part A (p14; owner: skills are clickable): a vacancy's required skills, picked from the skills bank.
 * - With an empty search box every active skill shows, grouped by category, as clickable chips: click adds it.
 *   Typing asks the API for the skills whose name or "Other names on resumes" contains the text, shown the same way.
 *   Enter in the search box does nothing (item 77: it no longer submits the form).
 * - Item 77: a chosen skill is shown selected and can't be picked again (aria-disabled, still focusable so a keyboard
 *   user keeps their place; click, Enter and Space do nothing). Only its × in the chosen list removes it.
 * - The chosen skills, in order, sit above as removable chips; the order is the order matching reads.
 * - Item 77: the chosen skills and each category's options are in tidy columns (SkillGrid).
 * - Item 86: the chosen skills scroll in their own box (a new pick is scrolled into view); the bank's categories scroll
 *   together in one box, each category heading staying at the top while its group scrolls. The search, its error, the
 *   hint and the "Only the first skills" note stay outside the boxes.
 * - "+ Add a skill to the bank" opens the skill panel; the new skill is added to the vacancy.
 * The form field is `skillIds` (API errors land on it); the API writes required_skills from the names.
 * `initialSkills` = the vacancy's stored skills (names for the chosen chips). Item 72: `onChosenSkills(skills)` gets the
 * chosen skills with their names ({ skillId, name, isActive }) whenever they change, so a form draft can show them.
 */
export function SkillPicker({ control, initialSkills = [], onChosenSkills }) {
  const { field, fieldState } = useController({ control, name: "skillIds" });
  const [known, setKnown] = useState(() => new Map(initialSkills.map((s) => [s.skillId, s])));
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const debounced = useDebounce(search.trim());
  const options = useSkillOptions(debounced);
  const chosen = field.value ?? [];
  const list = options.data?.data ?? [];

  function remember(skill) {
    setKnown((current) => new Map(current).set(skill.skillId, skill));
  }
  function add(skill) {
    if (chosen.includes(skill.skillId)) return; // item 77: picked once; only its × removes it
    remember(skill);
    field.onChange([...chosen, skill.skillId]);
  }
  const nameOf = (id) => known.get(id)?.name ?? list.find((s) => s.skillId === id)?.name ?? "Skill";

  const chosenIds = field.value;
  const loaded = options.data?.data;
  useEffect(() => {
    if (!onChosenSkills) return;
    const named = (id) => known.get(id) ?? (loaded ?? []).find((s) => s.skillId === id);
    onChosenSkills((chosenIds ?? []).map((id) => ({ skillId: id, name: named(id)?.name ?? "Skill", isActive: named(id)?.isActive })));
  }, [chosenIds, known, loaded, onChosenSkills]);

  return (
    <div className="flex flex-col gap-3">
      <Label htmlFor="skill-search">Required skills</Label>

      {chosen.length > 0 ? (
        <SkillGrid
          label="Chosen skills"
          ordered
          revealAdded
          items={chosen}
          getKey={(id) => id}
          renderItem={(id) => (
            <Chip
              muted={known.get(id)?.isActive === false}
              label={nameOf(id)}
              onRemove={() => field.onChange(chosen.filter((x) => x !== id))}
            >
              {nameOf(id)}
              {known.get(id)?.isActive === false && <span className="sr-only"> (inactive)</span>}
            </Chip>
          )}
        />
      ) : (
        <p className="text-body-sm text-muted-foreground">No skills chosen yet. Click a skill below to add it.</p>
      )}

      <div className="relative">
        <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
        <Input
          id="skill-search"
          type="search"
          className="pl-11"
          placeholder="Search the skills bank (skill or other wording)"
          value={search}
          aria-invalid={Boolean(fieldState.error)}
          aria-describedby={fieldState.error ? "skillIds-error" : "skill-search-hint"}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault(); // item 77: no add, no form submit
          }}
        />
      </div>
      <FieldError id="skillIds-error" message={fieldState.error?.message} />

      <section aria-label={debounced ? "Matching skills" : "Skills in the bank"} className="flex flex-col gap-3 rounded-lg bg-surface-subtle p-3">
        {options.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : options.isError ? (
          <p role="alert" className="text-body-sm text-error">
            The skills bank could not be loaded. {options.error.message}
          </p>
        ) : list.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">
            {debounced ? `No skill or wording matches "${debounced}".` : "The skills bank has no active skills yet."}
          </p>
        ) : (
          // item 86: one scroll box for every category (no box per grid); the heading sticks while its group scrolls
          <SkillScrollBox label={debounced ? "Matching skills" : "Skills in the bank"}>
            <div className="flex flex-col gap-3">
              {groupByCategory(list).map(([category, skills]) => (
                <div key={category} role="group" aria-label={category} className="flex flex-col gap-1.5">
                  <h4 className="sticky top-0 z-10 bg-surface-subtle text-label-sm font-semibold text-muted-foreground uppercase">{category}</h4>
                  <SkillGrid
                    scroll={false}
                    items={skills}
                    getKey={(skill) => skill.skillId}
                    renderItem={(skill) => {
                      const selected = chosen.includes(skill.skillId);
                      return (
                        // item 77: a chosen skill stays focusable (no native disabled), so focus never jumps to <body>
                        <button
                          type="button"
                          aria-pressed={selected}
                          aria-disabled={selected || undefined}
                          onClick={() => add(skill)}
                          className={cn(
                            "inline-flex min-h-8 items-center gap-1 rounded-full px-3 py-1 text-left text-body-sm font-medium ring-1 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
                            selected
                              ? "bg-primary/80 text-primary-foreground ring-primary/80 aria-disabled:cursor-default"
                              : "bg-card text-heading ring-border hover:ring-primary",
                          )}
                        >
                          {selected ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <Plus className="size-3.5 shrink-0" aria-hidden="true" />}
                          {skill.name}
                        </button>
                      );
                    }}
                  />
                </div>
              ))}
            </div>
          </SkillScrollBox>
        )}
        {options.data?.meta?.truncated && (
          <p className="text-body-sm text-muted-foreground">Only the first skills are shown. Type to search the rest.</p>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="skill-search-hint" className="text-body-sm text-muted-foreground">
          Click a skill to add it. A chosen skill can&apos;t be picked again; remove it with its ×. Matching reads the skills in
          this order.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add a skill to the bank
        </Button>
      </div>

      <SkillPanel
        open={adding}
        skillId={null}
        onClose={() => setAdding(false)}
        onSaved={(skill) => {
          remember(skill);
          if (!chosen.includes(skill.skillId)) field.onChange([...chosen, skill.skillId]);
        }}
      />
    </div>
  );
}

/**
 * A published (locked) vacancy: the stored skills as plain chips in columns (item 77), or the typed text of a vacancy
 * made before the bank.
 */
export function SkillList({ skills, text }) {
  if (skills.length === 0) return <p className="text-body whitespace-pre-line text-heading">{text || "—"}</p>;
  return (
    <SkillGrid
      label="Required skills"
      ordered
      items={skills}
      getKey={(s) => s.skillId}
      renderItem={(s) => (
        <Chip muted={!s.isActive}>
          {s.name}
          {!s.isActive && <span className="sr-only"> (inactive)</span>}
        </Chip>
      )}
    />
  );
}

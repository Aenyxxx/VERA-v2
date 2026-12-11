import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DetailDialog } from "@/components/shared/DetailDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";

import { useSkillCategories, useSkillOptions, useSkillTerms, useTermAction } from "./api";

const TERM_TABS = { new: "Need review", ignored: "Ignored", mapped: "Mapped" };

/** Map to a skill (the term becomes one of its "Other names on resumes") or add it as a new skill; both ask first. */
function TermForm({ term, mode, onAsk, onCancel }) {
  const [skillId, setSkillId] = useState("");
  const [name, setName] = useState(term.displayTerm);
  const [categoryId, setCategoryId] = useState("");
  const options = useSkillOptions("");
  const categories = useSkillCategories();
  const skills = options.data?.data ?? [];

  if (mode === "map") {
    return (
      <div className="flex flex-col gap-2 rounded-lg bg-surface-subtle p-3">
        <Label htmlFor={`map-${term.term}`} className="font-semibold text-heading">
          "{term.displayTerm}" is another name for
        </Label>
        <select id={`map-${term.term}`} className={SELECT_CLASS} value={skillId} onChange={(e) => setSkillId(e.target.value)}>
          <option value="">Choose a skill</option>
          {skills.map((s) => (
            <option key={s.skillId} value={s.skillId}>
              {s.name} ({s.categoryName})
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <Button size="sm" disabled={!skillId} onClick={() => onAsk({ action: "map", body: { term: term.term, skillId }, label: skills.find((s) => s.skillId === skillId)?.name })}>
            Map
          </Button>
          <Button size="sm" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-subtle p-3">
      <Label htmlFor={`name-${term.term}`} className="font-semibold text-heading">
        Skill name
      </Label>
      <Input id={`name-${term.term}`} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      <Label htmlFor={`category-${term.term}`} className="font-semibold text-heading">
        Category
      </Label>
      <select id={`category-${term.term}`} className={SELECT_CLASS} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
        <option value="">Choose a category</option>
        {(categories.data ?? []).map((c) => (
          <option key={c.categoryId} value={c.categoryId}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!name.trim() || !categoryId}
          onClick={() => onAsk({ action: "add", body: { term: term.term, name: name.trim(), categoryId }, label: name.trim() })}
        >
          Add skill
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

const CONFIRM_TEXT = {
  map: (a) => ({ title: "Map this term?", description: `"${a.display}" becomes another name for ${a.label}. VERA matches it as ${a.label} on resumes saved from now on. Saved applicant data does not change.`, confirmLabel: "Map term" }),
  add: (a) => ({ title: "Add this skill?", description: `"${a.label}" joins the skills bank. VERA matches it on resumes saved from now on.`, confirmLabel: "Add skill" }),
  ignore: (a) => ({ title: "Ignore this term?", description: `"${a.display}" leaves Need review. It is kept under Ignored.`, confirmLabel: "Ignore" }),
};

/**
 * Review terms (decision 50 Part B, p7): resume skill wording the bank does not know yet, most often added first.
 * Map to a skill (the wording becomes one of its "Other names on resumes"), add as a new skill, or ignore — each asks first (decision 49).
 * A decision changes the bank only: a new alias is used from the applicant's next skills save (MAT-06, never retroactive).
 */
export function ReviewTermsSheet({ open, status, onStatusChange, onClose }) {
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null); // { term, mode }
  const [asking, setAsking] = useState(null); // { action, body, label, display }
  const terms = useSkillTerms({ status, page, enabled: open });
  const map = useTermAction("map");
  const add = useTermAction("add");
  const ignore = useTermAction("ignore");
  const mutations = { map, add, ignore };
  const rows = terms.data?.data ?? [];
  const meta = terms.data?.meta;
  const pending = asking && mutations[asking.action].isPending;

  function run() {
    const mutation = mutations[asking.action];
    mutation.mutate(asking.body, {
      onSuccess: () => {
        toast.success(asking.action === "ignore" ? "Term ignored." : asking.action === "map" ? "Term mapped." : "Skill added.");
        setAsking(null);
        setForm(null);
      },
    });
  }

  return (
    <DetailDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      className="bg-background"
      header={
        <SheetHeader>
          <SheetTitle>Review terms</SheetTitle>
          <SheetDescription>Resume skill wording that is not in the bank yet.</SheetDescription>
        </SheetHeader>
      }
    >
        <div className="flex flex-col gap-4 p-4">
          <div role="tablist" aria-label="Term status" className="flex gap-2">
            {Object.entries(TERM_TABS).map(([value, label]) => (
              <Button
                key={value}
                role="tab"
                aria-selected={status === value}
                size="sm"
                variant={status === value ? "default" : "secondary"}
                onClick={() => {
                  setPage(1);
                  setForm(null);
                  onStatusChange(value);
                }}
              >
                {label}
              </Button>
            ))}
          </div>

          {terms.isPending ? (
            <div className="flex flex-col gap-2" aria-label="Loading terms">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : terms.isError ? (
            <EmptyState bare title="The terms could not be loaded" description={terms.error.message} action={<Button onClick={() => terms.refetch()}>Try again</Button>} />
          ) : rows.length === 0 ? (
            <EmptyState bare title={status === "new" ? "Nothing to review" : `No ${TERM_TABS[status].toLowerCase()} terms`} description="Terms appear here when resumes use skill wording the bank does not know." />
          ) : (
            <ul aria-label="Terms" className="flex flex-col gap-3">
              {rows.map((t) => (
                <li key={t.term} className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-border/80">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-heading">{t.displayTerm}</span>
                    <span className="text-body-sm text-muted-foreground">
                      {t.occurrences} {t.occurrences === 1 ? "time" : "times"} · last seen {formatDate(t.lastSeenAt)}
                      {t.mappedSkillName && ` · another name for ${t.mappedSkillName}`}
                    </span>
                  </div>
                  {status !== "mapped" && !(form && form.term === t.term) && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" aria-label={`Map ${t.displayTerm} to a skill`} onClick={() => setForm({ term: t.term, mode: "map" })}>
                        Map to a skill
                      </Button>
                      <Button size="sm" variant="secondary" aria-label={`Add ${t.displayTerm} as a new skill`} onClick={() => setForm({ term: t.term, mode: "add" })}>
                        Add as new skill
                      </Button>
                      {status === "new" && (
                        <Button size="sm" variant="ghost" aria-label={`Ignore ${t.displayTerm}`} onClick={() => setAsking({ action: "ignore", body: { term: t.term }, display: t.displayTerm })}>
                          Ignore
                        </Button>
                      )}
                    </div>
                  )}
                  {form && form.term === t.term && (
                    <TermForm term={t} mode={form.mode} onCancel={() => setForm(null)} onAsk={(a) => setAsking({ ...a, display: t.displayTerm })} />
                  )}
                </li>
              ))}
            </ul>
          )}

          {meta && meta.total > meta.pageSize && (
            <div className="flex items-center justify-between text-body-sm">
              <span className="tabular">
                Page {meta.page} of {Math.ceil(meta.total / meta.pageSize)}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant="secondary" disabled={page * meta.pageSize >= meta.total} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>

        <ConfirmDialog
          open={asking !== null}
          onOpenChange={(next) => !next && setAsking(null)}
          {...(asking ? CONFIRM_TEXT[asking.action](asking) : { title: "", description: "", confirmLabel: "" })}
          pending={pending}
          error={asking ? mutations[asking.action].error?.message : undefined}
          onConfirm={run}
        />
    </DetailDialog>
  );
}

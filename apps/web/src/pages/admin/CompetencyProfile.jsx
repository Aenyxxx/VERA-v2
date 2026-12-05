import { AlertCircle, ArrowDown, ArrowLeft, ArrowUp, History, Plus, RefreshCw, Save, SlidersHorizontal, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompetencyLog, useCompetencyProfile, useSaveCompetencyProfile } from "@/features/competency-profile/api";
import { blankItem, draftErrors, logText, profileChanges, toDraft, toPayload, weightTotal } from "@/features/competency-profile/draft";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const NOTE = "Changes apply to new evaluations; saved ratings keep their wording."; // A23
const PAGE_CHANGED = "The competency profile changed. Reload the page.";
const cardClass = "rounded-xl bg-card shadow-card ring-1 ring-border/80";

/**
 * Competency profile (decision 54, panel p10; A14 HR and admin): /admin/interviews/competency-profile, reached from
 * Interview Assessment. Sections A, B and C are fixed; HR renames, adds, removes (= deactivates) and reorders items
 * (Move up / Move down, no drag) and sets the default section weights (copied into new vacancies; each vacancy keeps its
 * own). One Save for the whole page, after a confirm that lists every change; the edit log shows who changed what.
 * Phones: one column, sections first, then the weights and the log.
 */
export default function CompetencyProfile() {
  const profile = useCompetencyProfile();
  const back = (
    <Link
      to="/admin/interviews"
      className="mb-3 inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Interview Assessment
    </Link>
  );

  if (profile.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (profile.isError) {
    return (
      <>
        {back}
        <EmptyState
          icon={AlertCircle}
          title="The competency profile could not be loaded"
          description={profile.error.message}
          action={<Button onClick={() => profile.refetch()}>Try again</Button>}
        />
      </>
    );
  }
  // A new draft whenever the saved profile changes (after a save or a reload).
  return <ProfileEditor key={profile.data.version} profile={profile.data} back={back} onReload={() => profile.refetch()} />;
}

function ProfileEditor({ profile, back, onReload }) {
  const [draft, setDraft] = useState(() => toDraft(profile));
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(false);
  const save = useSaveCompetencyProfile();
  const changes = profileChanges(profile, draft);
  const dirty = changes.length > 0;

  const update = (code, fn) => setDraft((d) => d.map((s) => (s.sectionCode === code ? fn(s) : s)));
  const setItems = (code, fn) => update(code, (s) => ({ ...s, items: fn(s.items) }));

  function askToSave() {
    const found = draftErrors(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.reset();
    setConfirming(true);
  }
  function confirmSave() {
    save.mutate(toPayload(draft, profile.version), {
      onSuccess: () => {
        toast.success("Competency profile saved");
        setConfirming(false);
      },
    });
  }
  const pageChanged = save.error?.status === 409 && save.error.message === PAGE_CHANGED;

  return (
    <>
      {back}
      <PageHeader
        title="Competency profile"
        description={NOTE}
        actions={
          <>
            <Button variant="secondary" className="w-full sm:w-auto" disabled={!dirty} onClick={() => {
              setDraft(toDraft(profile));
              setErrors({});
            }}>
              <Undo2 aria-hidden="true" />
              Discard changes
            </Button>
            <Button className="w-full sm:w-auto" disabled={!dirty} onClick={askToSave}>
              <Save aria-hidden="true" />
              Save competency profile
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          {draft.map((section) => (
            <SectionCard key={section.sectionCode} section={section} errors={errors.items ?? {}} setItems={(fn) => setItems(section.sectionCode, fn)} />
          ))}
        </div>
        <div className="flex flex-col gap-4">
          <WeightsCard draft={draft} errors={errors} onChange={(code, value) => update(code, (s) => ({ ...s, defaultWeight: value }))} />
          <EditLogCard />
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirming(false)}
          title="Save competency profile?"
          description={NOTE}
          confirmLabel="Save competency profile"
          pending={save.isPending}
          error={save.error?.message}
          onConfirm={confirmSave}
        >
          <ul aria-label="Changes to save" className="flex list-disc flex-col gap-1 pl-5 text-body text-text">
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {pageChanged && (
            <Button
              variant="secondary"
              className="self-start"
              onClick={() => {
                setConfirming(false);
                save.reset();
                onReload();
              }}
            >
              <RefreshCw aria-hidden="true" />
              Reload
            </Button>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

function SectionCard({ section, errors, setItems }) {
  const { sectionCode: code, items } = section;
  const headingId = `section-${code}-heading`;
  const move = (index, by) =>
    setItems((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  return (
    <section aria-labelledby={headingId} className={cardClass}>
      <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4 sm:px-6">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-heading text-body font-bold text-primary-foreground">
          {code}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="font-heading text-card-title font-bold text-heading">
            {code}. {section.sectionName}
          </h2>
          <p className="text-body-sm text-muted-foreground">
            {items.length} {items.length === 1 ? "item" : "items"} · rating scale 1 to 5
          </p>
        </div>
        <span className={cn("rounded-md px-2 py-0.5 text-label-sm font-semibold", TONE_CLASSES.info)}>Default weight {section.defaultWeight || 0}%</span>
        <Button variant="secondary" aria-label={`Add item to section ${code}`} onClick={() => setItems((list) => [...list, blankItem()])}>
          <Plus aria-hidden="true" />
          Add item
        </Button>
      </div>
      <ol className="flex flex-col">
        {items.map((item, index) => {
          const label = `${code}${index + 1}`;
          const inputId = `item-${item.key}`;
          const error = errors[item.key];
          return (
            <li key={item.key} className="flex flex-col gap-2 border-b border-border/70 px-4 py-3 last:border-b-0 sm:flex-row sm:items-start sm:gap-3 sm:px-6">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span aria-hidden="true" className="mt-2.5 w-6 shrink-0 text-right font-semibold text-muted-foreground tabular">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <Label htmlFor={inputId} className="sr-only">
                    Item {label}
                  </Label>
                  <Input
                    id={inputId}
                    value={item.name}
                    placeholder="Item name"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    onChange={(e) => setItems((list) => list.map((i) => (i.key === item.key ? { ...i, name: e.target.value } : i)))}
                  />
                  {error && (
                    <p id={`${inputId}-error`} className="mt-1 text-body-sm text-error">
                      {error}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex gap-1 pl-9 sm:pl-0">
                <Button variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-error"
                  aria-label={`Remove ${label}`}
                  title={items.length === 1 ? "Each section keeps at least one item." : undefined}
                  disabled={items.length === 1}
                  onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function WeightsCard({ draft, errors, onChange }) {
  const total = weightTotal(draft);
  return (
    <section aria-labelledby="weights-heading" className={cn(cardClass, "p-4 sm:p-6")}>
      <div className="mb-4 flex items-start gap-3">
        <SlidersHorizontal className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="flex-1">
          <h2 id="weights-heading" className="font-heading text-card-title font-bold text-heading">
            Section weights
          </h2>
          <p className="text-body-sm text-muted-foreground">Must total 100%</p>
        </div>
        <span className={cn("rounded-md px-2 py-0.5 text-label-sm font-semibold tabular", total === 100 ? TONE_CLASSES.success : TONE_CLASSES.warning)}>
          Total {total}%
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {draft.map((s) => {
          const id = `weight-${s.sectionCode}`;
          const error = errors.weights?.[s.sectionCode];
          return (
            <div key={s.sectionCode}>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={id} className="text-heading">
                  {s.sectionCode}. {s.sectionName}
                </Label>
                <div className="flex items-center gap-1">
                  <Input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    step="0.01"
                    className="w-20 text-right"
                    value={s.defaultWeight}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(e) => onChange(s.sectionCode, e.target.value)}
                  />
                  <span aria-hidden="true">%</span>
                </div>
              </div>
              {error && (
                <p id={`${id}-error`} className="mt-1 text-body-sm text-error">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {errors.total && (
        <p role="alert" className="mt-3 text-body-sm text-error">
          {errors.total}
        </p>
      )}
      <p className="mt-3 text-body-sm text-muted-foreground">Each vacancy can still set its own section weights.</p>
    </section>
  );
}

function EditLogCard() {
  const log = useCompetencyLog();
  const rows = log.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <section aria-labelledby="edit-log-heading" className={cn(cardClass, "p-4 sm:p-6")}>
      <div className="mb-3 flex items-center gap-3">
        <History className="size-5 text-primary" aria-hidden="true" />
        <h2 id="edit-log-heading" className="font-heading text-card-title font-bold text-heading">
          Edit log
        </h2>
      </div>
      {log.isPending && <Skeleton className="h-24 w-full" />}
      {log.isError && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-body-sm text-error">The edit log could not be loaded.</p>
          <Button variant="secondary" size="sm" onClick={() => log.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {log.isSuccess && rows.length === 0 && <p className="text-body-sm text-muted-foreground">No changes yet.</p>}
      {rows.length > 0 && (
        <ol aria-label="Edit log entries" className="flex flex-col gap-3">
          {rows.map((row) => {
            const text = logText(row);
            return (
              <li key={row.auditLogId}>
                <p className="text-body-sm text-muted-foreground">
                  {formatDateTime(row.createdAt)} · {row.actorName ?? "Former staff member"}
                </p>
                <p className="font-semibold text-heading">{text.title}</p>
                {text.detail && <p className="text-body-sm text-text">{text.detail}</p>}
              </li>
            );
          })}
        </ol>
      )}
      {log.hasNextPage && (
        <Button variant="secondary" className="mt-3" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>
          Show more
        </Button>
      )}
    </section>
  );
}

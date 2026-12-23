import { EDUCATION_LEVEL_LABELS, VACANCY_STATUS_LABELS } from "@vera/shared";
import { AlertCircle, ArrowRight, Check, FileStack, LayoutTemplate, Search, Settings2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { ScrollBox } from "@/components/shared/ScrollBox";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ruleSummary } from "@/features/reapply/summary";
import { usePastPostings, useTemplate, useTemplates, useVacancyCopy } from "@/features/templates/api";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";

const MANAGE_TEMPLATES = "/admin/settings?tab=job-roles";
const monthYear = new Intl.DateTimeFormat("en-PH", { month: "short", year: "numeric", timeZone: "Asia/Manila" });
const monthDay = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });

// Item 91: the list and the preview scroll inside their own cards (the shared ScrollBox), so step 1 fits the screen.
// The max heights are the screen minus what sits around each box at lg+ (header 56 + main padding 48 + page header 68
// + footer 51 = 223 px; Templates card chrome 216 px → 28rem, preview card chrome 173 px + one wrapped line → 27rem),
// never below 10rem. Below lg the list fits under the sticky header (18rem) and the preview keeps its natural height
// (the page scrolls, as before). overscroll-contain is for these two boxes only: item 86's skill boxes keep chaining.
const LIST_BOX = "max-h-[max(10rem,calc(100dvh-18rem))] lg:max-h-[max(10rem,calc(100dvh-28rem))] overscroll-contain";
const PREVIEW_BOX = "lg:max-h-[max(10rem,calc(100dvh-27rem))] lg:overscroll-contain";

/** "Closed Oct 30" for a closed posting, otherwise its status label ("Active", "Filled", …). */
function postingState(p) {
  if (p.status === "closed" && p.closedAt) return `Closed ${monthDay.format(new Date(p.closedAt))}`;
  return VACANCY_STATUS_LABELS[p.status]?.label ?? p.status;
}

/** A template's or a past posting's values in the shape the vacancy form starts from (never a company or slots). */
function startFrom(kind, detail) {
  if (kind === "template") {
    return {
      jobRoleId: detail.jobRoleId,
      jobTitle: detail.jobRoleName, // a template has no title of its own: the role name, editable
      jobDescription: detail.jobDescription,
      keyResponsibilities: detail.keyResponsibilities,
      experienceRequirement: detail.experienceRequirement,
      minEducationLevel: detail.minEducationLevel,
      sectionWeights: detail.sectionWeights,
      skills: detail.skills.filter((s) => s.isActive), // an inactive skill cannot go on a new vacancy
      reapply: detail.reapply ?? null, // decision 52: the template's own rule, if it has one
    };
  }
  return detail; // GET /admin/vacancies/:id/copy already holds only these fields
}

function ChoiceList({ label, query, empty, children }) {
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 rounded-lg bg-error-soft px-3 py-2 text-body-sm text-error">
        <span>The list could not be loaded. {query.error.message}</span>
        <Button size="sm" variant="secondary" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (children.length === 0) return <p className="text-body-sm text-muted-foreground">{empty}</p>;
  return (
    <ScrollBox label={label} slot="choice-scroll" className={LIST_BOX}>
      <ul aria-label={label} className="flex flex-col gap-2">
        {children}
      </ul>
    </ScrollBox>
  );
}

function Choice({ selected, onSelect, title, lines }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full items-start justify-between gap-3 rounded-lg px-4 py-3 text-left ring-1 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
          selected ? "bg-primary-soft ring-primary" : "bg-card ring-border hover:ring-primary",
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold text-heading">{title}</span>
          {lines.filter(Boolean).map((line) => (
            <span key={line} className="text-body-sm text-muted-foreground">
              {line}
            </span>
          ))}
        </span>
        {selected && (
          <Badge className="shrink-0 bg-primary text-primary-foreground">
            <Check aria-hidden="true" />
            Selected
          </Badge>
        )}
      </button>
    </li>
  );
}

/** A preview value counts as filled when it has text, or (item 77: the skill names) at least one item. */
function hasValue(value) {
  return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== "";
}

function PreviewRow({ label, value, note }) {
  const filled = !note && hasValue(value);
  // item 77: a list (the required skills) in tidy columns
  const shown = Array.isArray(value) ? <SkillGrid label={label} columns="narrow" items={value} /> : value;
  return (
    <div className="flex flex-col gap-1 border-b py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <dt className="text-label-sm text-muted-foreground">{label}</dt>
        {filled && <Badge className="bg-success-soft text-success">Autofilled · editable</Badge>}
      </div>
      <dd className={cn("text-body whitespace-pre-line wrap-anywhere", filled ? "text-heading" : "text-muted-foreground")}>
        {note ?? (filled ? shown : "Not set. Fill it in on the form.")}
      </dd>
    </div>
  );
}

/** The fields the chosen item fills; "N fields filled" counts the ones with a value. */
function previewFields(start, jobRoles) {
  const roleName = jobRoles.find((r) => r.jobRoleId === start.jobRoleId)?.name;
  const weights = start.sectionWeights ?? [];
  return [
    ["Job role", roleName ?? ""],
    ["Job title", start.jobTitle],
    ["Description", start.jobDescription],
    ["Key responsibilities", start.keyResponsibilities],
    ["Required skills", (start.skills ?? []).map((s) => s.name)], // item 77: names, shown in columns
    ["Experience requirement", start.experienceRequirement],
    ["Minimum education", start.minEducationLevel ? EDUCATION_LEVEL_LABELS[start.minEducationLevel] : ""],
    ["Competency weights", weights.length > 0 ? weights.map((w) => `${w.sectionCode} ${w.weight}%`).join(" · ") : ""],
    // decision 47: a past posting carries its deployment cities (a template has none)
    ...(start.cities?.length ? [["Deployment cities", start.cities.map((c) => `${c.cityName}, ${c.provinceName}`).join(" · ")]] : []),
    // decision 52: a template's rule or an overridden posting's rule (else the vacancy uses its client's rule)
    ...(start.reapply ? [["Reapply rule", ruleSummary(start.reapply)]] : []),
  ];
}

/**
 * New vacancy, step 1 (decision 51, p14): start from a job role template or a past posting, or start blank. The
 * preview shows what will be filled ("Autofilled · editable"); the company and slots are never filled. onStart({ start,
 * createdFromTemplateId }) opens the vacancy form (step 2) with those values; Start blank passes { start: null }.
 * `jobRoles` = the active job roles (an inactive role is not filled).
 */
export function NewVacancyStart({ jobRoles, onStart }) {
  const [tab, setTab] = useState("templates");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(null); // { kind: "template" | "posting", id, title }
  const debounced = useDebounce(search.trim());
  const templates = useTemplates({ search: debounced, status: "active" });
  const postings = usePastPostings(debounced, tab === "postings");
  const template = useTemplate(chosen?.kind === "template" ? chosen.id : null);
  const copy = useVacancyCopy(chosen?.kind === "posting" ? chosen.id : null);
  const detail = chosen?.kind === "template" ? template : copy;

  const activeRoles = new Set(jobRoles.map((r) => r.jobRoleId));
  const templateRows = (templates.data ?? []).filter((t) => activeRoles.has(t.jobRoleId)); // a role deactivated later hides it
  const start = chosen && detail.data ? startFrom(chosen.kind, detail.data) : null;
  const fields = start ? previewFields(start, jobRoles) : [];
  const filledCount = fields.filter(([, value]) => hasValue(value)).length;
  const go = () =>
    onStart({ start, createdFromTemplateId: chosen?.kind === "template" ? chosen.id : null });

  return (
    <div>
      <PageHeader
        title="New vacancy"
        actions={
          <>
            <Button variant="secondary" onClick={() => onStart({ start: null, createdFromTemplateId: null })}>
              Start blank
            </Button>
            <Button disabled={!start} onClick={go}>
              {chosen?.kind === "posting" ? "Use this posting" : "Use this template"}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="templates-title" className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="templates-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
              <LayoutTemplate className="size-5 text-primary" aria-hidden="true" />
              Templates
            </h2>
            <Link to={MANAGE_TEMPLATES} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              <Settings2 aria-hidden="true" />
              Manage templates
            </Link>
          </div>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList aria-label="Start from">
              <TabsTrigger value="templates">Job role</TabsTrigger>
              <TabsTrigger value="postings">Past postings</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative">
            <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              type="search"
              className="pl-11"
              aria-label={tab === "templates" ? "Search templates" : "Search past postings"}
              placeholder={tab === "templates" ? "Search template or job role" : "Search job title or company"}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {tab === "templates" ? (
            <ChoiceList
              label="Job role templates"
              query={templates}
              empty={debounced ? `No template matches "${debounced}".` : "No templates yet. Add one under Manage templates, or start blank."}
            >
              {templateRows.map((t) => (
                <Choice
                  key={t.templateId}
                  selected={chosen?.kind === "template" && chosen.id === t.templateId}
                  onSelect={() => setChosen({ kind: "template", id: t.templateId, title: t.name })}
                  title={t.name}
                  lines={[`${t.jobRoleName} · ${t.skillCount} ${t.skillCount === 1 ? "skill" : "skills"}`, `Used ${t.usageCount} ${t.usageCount === 1 ? "time" : "times"}`]}
                />
              ))}
            </ChoiceList>
          ) : (
            <ChoiceList
              label="Past postings"
              query={postings}
              empty={debounced ? `No earlier vacancy matches "${debounced}".` : "No earlier vacancies yet."}
            >
              {(postings.data ?? []).map((p) => (
                <Choice
                  key={p.vacancyId}
                  selected={chosen?.kind === "posting" && chosen.id === p.vacancyId}
                  onSelect={() => setChosen({ kind: "posting", id: p.vacancyId, title: p.jobTitle })}
                  title={`${p.jobTitle} · ${p.companyName}${p.postedAt ? `, ${monthYear.format(new Date(p.postedAt))}` : ""}`}
                  lines={[
                    ["Past posting", p.deploymentLocation, `${p.slotsNeeded} ${p.slotsNeeded === 1 ? "slot" : "slots"}`].filter(Boolean).join(" · "),
                    postingState(p),
                  ]}
                />
              ))}
            </ChoiceList>
          )}
        </section>

        <section aria-labelledby="preview-title" className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
              <FileStack className="size-5 text-primary" aria-hidden="true" />
              Vacancy preview
            </h2>
            {start && <span className="text-body-sm text-muted-foreground tabular">{filledCount} fields filled</span>}
          </div>

          {!chosen ? (
            <p className="text-body text-muted-foreground">
              Choose a template or a past posting to see what it fills. Every field stays editable on the vacancy form.
            </p>
          ) : detail.isPending ? (
            <Skeleton className="h-64 w-full" />
          ) : detail.isError ? (
            <p role="alert" className="flex items-center gap-2 text-body-sm text-error">
              <AlertCircle className="size-4" aria-hidden="true" />
              {detail.error.message}
            </p>
          ) : (
            <>
              <p className="text-body font-semibold text-heading">
                {chosen.kind === "template" ? "From template" : "From past posting"}: {chosen.title}
              </p>
              {/* item 91: a new choice gets a new box, so its preview starts at the top */}
              <ScrollBox key={`${chosen.kind}-${chosen.id}`} label="Vacancy preview fields" slot="preview-scroll" className={PREVIEW_BOX}>
                <dl>
                  <PreviewRow
                    label="Company"
                    note={chosen.kind === "template" ? "Not in the template. Choose a company." : "Not copied. Choose a company."}
                  />
                  {fields.map(([label, value]) => (
                    <PreviewRow key={label} label={label} value={value} />
                  ))}
                  <PreviewRow label="Slots needed" note="Enter for this vacancy." />
                </dl>
              </ScrollBox>
              <div className="flex justify-end">
                <Button onClick={go}>
                  Continue to vacancy form
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

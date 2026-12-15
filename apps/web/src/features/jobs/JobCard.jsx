import { BriefcaseBusiness, CalendarDays, ChevronRight, CircleCheck, Clock, Globe, MapPin, Users } from "lucide-react";
import { Link } from "react-router-dom";

import { skillMatchLine } from "./text";

/**
 * Applicant job card (from the legacy JobVacancies card; design 34: icon tile, title, summary, detail affordance).
 * The "View details" link stretches over the whole card, so the card is one click target. Decision 47 (p5): slots, the
 * posted date and an "Any location" tag (no deployment cities); never the company (A2, rule 4).
 * Item 79: a recommended job (matchedSkillCount > 0) says "Matches N of M required skills" (a count only, no
 * percentage or score). `headingLevel` 3 when the cards sit under a group heading (Recommended for you / Other jobs).
 */
const postedDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
const TAG = "inline-flex min-w-0 items-center gap-1.5 rounded-md bg-surface-blue px-2 py-1";

export function JobCard({ job, headingLevel = 2 }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <article className="group/card relative flex gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 transition-[box-shadow,transform] duration-150 ease-out hover:-translate-y-0.5 hover:shadow-raised has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/40 sm:p-5">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary" aria-hidden="true">
        <BriefcaseBusiness className="size-6" />
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Heading className="font-heading text-card-title font-bold break-words text-heading">{job.jobTitle}</Heading>

        {job.matchedSkillCount > 0 && (
          <p className="flex items-center gap-1.5 text-body-sm font-semibold text-success">
            <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
            {skillMatchLine(job.matchedSkillCount, job.requiredSkillCount)}
          </p>
        )}

        <p className="line-clamp-3 text-body text-muted-foreground">{job.summary}</p>

        <div className="flex flex-wrap gap-2 pt-1 text-body-sm text-text">
          {job.deploymentLocation && (
            <span className={TAG}>
              <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
              {job.deploymentLocation}
            </span>
          )}
          {job.anyLocation && (
            <span className={TAG}>
              <Globe className="size-4 shrink-0 text-primary" aria-hidden="true" />
              Any location
            </span>
          )}
          {job.employmentType && (
            <span className={TAG}>
              <Clock className="size-4 shrink-0 text-primary" aria-hidden="true" />
              {job.employmentType}
            </span>
          )}
          {job.slotsNeeded != null && (
            <span className={TAG}>
              <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
              {job.slotsNeeded} {job.slotsNeeded === 1 ? "slot" : "slots"}
            </span>
          )}
          {job.postedAt && (
            <span className="inline-flex items-center gap-1.5 px-1 py-1 text-muted-foreground">
              <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
              Posted {postedDate.format(new Date(job.postedAt))}
            </span>
          )}
        </div>

        <div className="mt-auto flex justify-end pt-2">
          <Link
            to={`/applicant/jobs/${job.vacancyId}`}
            className="inline-flex min-h-11 items-center gap-1 text-body font-semibold text-primary outline-none after:absolute after:inset-0 after:rounded-xl hover:underline"
            aria-label={`View details: ${job.jobTitle}`}
          >
            View details
            <ChevronRight
              className="size-5 transition-transform duration-150 group-hover/card:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </div>
      </div>
    </article>
  );
}

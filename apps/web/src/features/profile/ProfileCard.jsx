import { AlertCircle, Pencil, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useExtracted } from "@/features/extracted/api";
import { SkillChips } from "@/features/extracted/SkillChips";

import { useProfile, useProfilePhoto, useUpdateProfile } from "./api";
import { initials as initialsOf } from "./initials";
import { ProfileForm } from "./ProfileForm";

/**
 * Dashboard profile card (FR-PROF-05): read-only view → Edit profile → Save changes / Cancel.
 * Email is shown but never editable (it is the login). Decision 31: the avatar shows the initials of the first and
 * last name. Decision 48: it shows the saved photo when there is one; the photo is changed in ProfilePhotoCard, so
 * there is still no "Upload photo" here (decision 35).
 */
export function ProfileCard() {
  const profile = useProfile();
  const photo = useProfilePhoto();
  const update = useUpdateProfile();
  const [editing, setEditing] = useState(false);

  if (profile.isPending) {
    return (
      <section className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6" aria-busy="true">
        <Skeleton className="h-11 w-56" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </section>
    );
  }

  if (profile.isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Your profile could not be loaded"
        description={profile.error.message}
        action={<Button onClick={() => profile.refetch()}>Try again</Button>}
      />
    );
  }

  const data = profile.data;
  const name = [data.firstName, data.lastName].filter(Boolean).join(" ");
  const initials = initialsOf(data.firstName, data.lastName);

  function save(values) {
    update.mutate(values, {
      onSuccess: () => {
        setEditing(false);
        toast.success("Profile saved");
      },
    });
  }

  function cancel() {
    update.reset();
    setEditing(false);
  }

  return (
    <section className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6" aria-label="Profile">
      <div className="mb-6 flex flex-wrap items-center gap-4 border-b border-border pb-5">
        <Avatar className="size-14 sm:size-16">
          {photo.data?.url ? (
            <img src={photo.data.url} alt="" className="size-full rounded-full object-cover" />
          ) : (
            <AvatarFallback className="bg-nav font-heading text-card-title font-bold text-white sm:text-section-title">{initials}</AvatarFallback>
          )}
        </Avatar>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-section-title font-bold">{name}</h2>
          <p className="text-body-sm text-muted-foreground">Personal information</p>
        </div>
        {!editing && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              Edit profile
            </Button>
          </div>
        )}
      </div>

      {!data.cityCode && (
        // decision 46 / A9: an older profile has no PSGC address yet; it is needed before the next application
        <div role="status" className="mb-6 flex flex-col gap-3 rounded-md bg-warning-soft px-4 py-3 text-body text-warning sm:flex-row sm:items-center">
          <TriangleAlert className="hidden size-5 shrink-0 sm:block" aria-hidden="true" />
          <p className="flex-1">
            <span className="font-semibold">Complete your address</span> — choose your province, city or municipality and
            barangay, and enter your ZIP code. You need it before your next application.
          </p>
          {!editing && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit profile
            </Button>
          )}
        </div>
      )}

      <ProfileForm
        // remount after a save or cancel so the fields show the stored values
        key={`${editing}-${profile.dataUpdatedAt}`}
        profile={data}
        email={data.email}
        readOnly={!editing}
        onSubmit={save}
        submitting={update.isPending}
        submitLabel="Save changes"
        serverError={update.error?.message}
        serverIssues={update.error?.status === 400 ? update.error.details : undefined}
        secondaryAction={
          <Button type="button" variant="secondary" onClick={cancel} disabled={update.isPending}>
            Cancel
          </Button>
        }
      />
      <ProfileSkills />
    </section>
  );
}

/**
 * Decision 66: the applicant's skills (the current data version's, GET /api/applicant/extracted) as read-only chips.
 * Skills and jobs change only in the review right after an upload, so the link goes to My Documents (Replace resume).
 */
function ProfileSkills() {
  const extracted = useExtracted();
  return (
    <section aria-labelledby="profile-skills-title" className="mt-6 flex flex-col gap-3 border-t border-border pt-5">
      <h3 id="profile-skills-title" className="text-body font-semibold text-heading">
        Skills
      </h3>
      {extracted.isPending ? (
        <Skeleton className="h-8 w-full" aria-label="Loading your skills" />
      ) : extracted.isError ? (
        <p className="text-body-sm text-error">Your skills could not be loaded.</p>
      ) : (
        <SkillChips skills={extracted.data?.skills ?? []} lowConfidenceWords={extracted.data?.lowConfidenceWords ?? []} readOnly columns="narrow" />
      )}
      <Link to="/applicant/documents" className="self-start text-body-sm font-semibold text-primary underline-offset-4 hover:underline">
        Upload a new resume to change your skills or jobs
      </Link>
    </section>
  );
}

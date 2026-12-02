import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { StatusPanel } from "@/features/applications/StatusPanel";
import { InterviewCard } from "@/features/interviews/InterviewCard";
import { EmploymentHistoryCard } from "@/features/employment/EmploymentHistoryCard";
import { RecentNotifications } from "@/features/notifications/RecentNotifications";
import { ProfileCard } from "@/features/profile/ProfileCard";
import { ProfilePhotoCard } from "@/features/profile/ProfilePhotoCard";
import { TalentPoolCard } from "@/features/profile/TalentPoolCard";

const MY_APPLICATIONS_ID = "my-applications"; // the hash used by APPLICANT_NAV / APPLICANT_BOTTOM_NAV

/**
 * Applicant home "My Profile" (UI_GUIDELINES §6: 60/40 — profile card | status panel, interview, notifications).
 * The interview card lists the agency interview (with its link) and the client's final interview (decision 37).
 * v2 answer A12 / decision 61: "My Applications" (sidebar and phone bottom bar) links to `#my-applications`, which
 * scrolls to the existing My applications card (no separate page). Decision 48: the profile photo card (p3) sits above
 * the profile card.
 */
export default function Dashboard() {
  const { hash, key } = useLocation();

  useEffect(() => {
    if (hash !== `#${MY_APPLICATIONS_ID}`) return;
    document.getElementById(MY_APPLICATIONS_ID)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [hash, key]);

  return (
    <>
      <PageHeader title="My Profile" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
        {/* decision 48: the photo card above the profile card (p3) */}
        <div className="flex flex-col gap-6">
          <ProfilePhotoCard />
          <ProfileCard />
          <EmploymentHistoryCard />
        </div>
        <div className="flex flex-col gap-6">
          <div id={MY_APPLICATIONS_ID} className="scroll-mt-20">
            <StatusPanel />
          </div>
          <InterviewCard />
          <TalentPoolCard />
          <RecentNotifications />
        </div>
      </div>
    </>
  );
}

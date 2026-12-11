import { useQueryClient } from "@tanstack/react-query";
import { VACANCY_STATUS } from "@vera/shared";
import { AlertCircle, ArrowLeft, Lock } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanies } from "@/features/companies/api";
import { useJobRoles } from "@/features/templates/api";
import {
  useCompetencies,
  useCreateVacancy,
  useUpdateVacancy,
  useVacancy,
  useVacancyDefaults,
  vacanciesKey,
} from "@/features/vacancies/api";
import { NewVacancyStart } from "@/features/vacancies/NewVacancyStart";
import { VacancyForm } from "@/features/vacancies/VacancyForm";
import { api, ApiError } from "@/lib/apiClient";

// The send-for-approval 409 when the company has no active client account (vacancies.service.js sendForApproval;
// the text is pinned by apps/api/tests/vacancies-approval.test.js). Decision 68 links it to Add client account.
const noClientAccount = (error) => error instanceof ApiError && error.status === 409 && error.message.includes("has no active client account");

/**
 * /admin/vacancies/new and /admin/vacancies/:id/edit. Decision 51 (p14): a new vacancy starts with New vacancy (a
 * template, a past posting, or blank), then the vacancy form with those values; "Back to templates" returns to step 1.
 */
export default function VacancyEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const vacancy = useVacancy(id);
  const defaults = useVacancyDefaults();
  const competencies = useCompetencies();
  const companies = useCompanies("");
  const jobRoles = useJobRoles("active");
  const create = useCreateVacancy();
  const update = useUpdateVacancy(id);
  const [chosen, setChosen] = useState(null); // new vacancy: { start, createdFromTemplateId } once step 1 is done

  const queries = [defaults, competencies, companies, jobRoles, ...(id ? [vacancy] : [])];
  const failed = queries.find((q) => q.isError);

  if (failed) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="The form could not be loaded"
        description={failed.error.message}
        action={<Button onClick={() => queries.forEach((q) => q.refetch())}>Try again</Button>}
      />
    );
  }
  if (queries.some((q) => q.isPending)) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const status = vacancy.data?.status;
  const mode = !id ? "new" : status === VACANCY_STATUS.DRAFT ? "draft" : vacancy.data.editable.postingText ? "published" : "locked";

  if (mode === "locked") {
    return (
      <EmptyState icon={Lock} title="This vacancy can no longer be edited" description={`It is ${status}; it stays as a record.`} />
    );
  }

  if (mode === "new" && !chosen) return <NewVacancyStart jobRoles={jobRoles.data} onStart={setChosen} />;

  async function submit(payload, { publish, sendForApproval }) {
    const saved = id ? await update.mutateAsync(payload) : await create.mutateAsync(payload);
    const detailPath = `/admin/vacancies/${saved.vacancyId}`;
    if (sendForApproval) {
      // Decision 68: the draft is saved first (its own request, as publish), then sent. If the send fails the draft stays
      // saved and the vacancy page shows why (VacancyDetail reads sendError once).
      let state = null;
      try {
        const sent = await api.post(`/admin/vacancies/${saved.vacancyId}/send-for-approval`, {});
        toast.success(`${sent.jobTitle} was sent to ${sent.companyName} for approval.`);
      } catch (error) {
        state = { sendError: { vacancyId: saved.vacancyId, message: error.message, addFor: noClientAccount(error) ? saved.companyId : null } };
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: vacanciesKey }),
        queryClient.invalidateQueries({ queryKey: ["companies"] }),
      ]);
      navigate(detailPath, { state });
      return;
    }
    if (publish) {
      try {
        await api.post(`/admin/vacancies/${saved.vacancyId}/publish`, {});
        toast.success("Vacancy published");
      } catch (error) {
        toast.error(`Saved as a draft, but not published: ${error.message}`, { duration: Infinity });
      }
      await queryClient.invalidateQueries({ queryKey: vacanciesKey });
    } else {
      toast.success(mode === "published" ? "Changes saved" : "Vacancy saved as a draft");
    }
    navigate(detailPath);
  }

  return (
    <div>
      <PageHeader
        title={id ? `Edit ${vacancy.data.jobTitle}` : "Create job vacancy"}
        description={id ? vacancy.data.companyName : undefined}
        actions={
          mode === "new" && (
            <Button variant="ghost" onClick={() => setChosen(null)}>
              <ArrowLeft aria-hidden="true" />
              Back to templates
            </Button>
          )
        }
      />
      <VacancyForm
        mode={mode}
        vacancy={vacancy.data}
        defaults={defaults.data}
        rubric={competencies.data}
        companies={companies.data.data}
        jobRoles={jobRoles.data}
        start={chosen?.start}
        createdFromTemplateId={chosen?.createdFromTemplateId}
        onSubmit={submit}
      />
    </div>
  );
}

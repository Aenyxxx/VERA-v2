// Vacancy form (FR-VAC-01, BR-01..03; TC-23, TC-24) with Competency Profile section weights (S9b).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { VacancyForm } from "./VacancyForm";

const RUBRIC = [
  {
    sectionCode: "A",
    sectionName: "Communication and Interpersonal Skills",
    items: [{ competencyId: "i1", competencyName: "Oral Communication/Listening" }, { competencyId: "i2", competencyName: "Customer Relations" }],
  },
  { sectionCode: "B", sectionName: "Personal Effectiveness Skills and Traits", items: [{ competencyId: "i3", competencyName: "Problem Solving" }] },
  { sectionCode: "C", sectionName: "Job Specific Skills and Experience", items: [{ competencyId: "i4", competencyName: "Technical Skills" }] },
];
const A = "A. Communication and Interpersonal Skills";
const B = "B. Personal Effectiveness Skills and Traits";
const C = "C. Job Specific Skills and Experience";
const COMPANIES = [{ companyId: "co-1", companyName: "Kabayan Mart" }];
const DEFAULTS = { matchingThreshold: 40, capMultiplier: 8 };

function renderForm(props = {}) {
  const onSubmit = vi.fn(async () => {});
  // fast typing: the form has many fields
  const user = userEvent.setup({ delay: null });
  render(<VacancyForm mode="new" defaults={DEFAULTS} rubric={RUBRIC} companies={COMPANIES} onSubmit={onSubmit} {...props} />);
  return { user, onSubmit };
}

// Decision 49: Save and publish / published Save changes ask first; confirm with the dialog's button.
async function confirmIn(user, title, label) {
  const dialog = await screen.findByRole("dialog", { name: title });
  await user.click(within(dialog).getByRole("button", { name: label }));
}

async function set(user, label, value) {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  if (value !== "") {
    await user.click(input);
    await user.paste(value);
  }
}

async function fillCashier(user, { c = "40" } = {}) {
  await user.selectOptions(screen.getByLabelText("Company"), "co-1");
  await set(user, "Job title", "Cashier");
  await set(user, "Description", "Handles payments at the counter.");
  await set(user, "Key responsibilities", "Process payments");
  await set(user, "Required skills", "Cash handling\nPOS system operation");
  await set(user, "Slots needed", "2");
  await set(user, "Endorsement count", "3");
  await set(user, "Passing score (%)", "75");
  await set(user, A, "30");
  await set(user, B, "30");
  await set(user, C, c);
}

describe("VacancyForm", () => {
  it("lists each section's items", () => {
    renderForm();
    expect(screen.getByText("Oral Communication/Listening · Customer Relations")).toBeInTheDocument();
  });

  it("shows a live total in the error tone and blocks publishing when weights are 90% (TC-23)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user, { c: "30" }); // 30 + 30 + 30

    const total = screen.getByRole("status", { name: "Total 90%" });
    expect(total).toHaveClass("text-error");
    expect(screen.getByRole("button", { name: "Save and publish" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Weights must total 100%; now 90%")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("requires the cap to be at least slots × 4 (TC-24)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, "Application cap", "6");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Application cap must be at least 8 (slots × 4)")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("decision 35: Selection Settings heading, short weights text, and no helper lines", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Selection Settings" })).toBeInTheDocument();
    expect(screen.getByText("Set how much each section counts. Weights must total 100%.")).toBeInTheDocument();
    expect(screen.getByText("One skill per line.")).toBeInTheDocument();
    expect(screen.getByLabelText("Matching threshold (%)")).toBeInTheDocument();
    for (const removed of [
      /Pipeline settings/,
      /How many applicants move/,
      /Used for resume matching/,
      /e\.g\. Cash handling/,
      /Job title on the first line/,
      /Basic conditions checked/,
      /Below this, applicants/,
      /HR rates all 15/,
    ]) {
      expect(screen.queryByText(removed)).not.toBeInTheDocument();
    }
  });

  it("follows slots × 8 for the cap and slots for the endorsement count until edited", async () => {
    const { user } = renderForm();
    expect(screen.getByLabelText("Application cap")).toHaveValue(8);
    await set(user, "Slots needed", "3");
    expect(screen.getByLabelText("Application cap")).toHaveValue(24);
    expect(screen.getByLabelText("Endorsement count")).toHaveValue(3);
    // decision 35: no computed shortlist line and no cap hint (the cap rule itself is unchanged, see TC-24)
    expect(screen.queryByText(/Shortlist per group/)).not.toBeInTheDocument();
    expect(screen.queryByText(/At least slots × 4/)).not.toBeInTheDocument();

    await set(user, "Application cap", "30");
    await set(user, "Slots needed", "4");
    expect(screen.getByLabelText("Application cap")).toHaveValue(30);
  });

  it("submits the payload with competencies and the publish intent", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    expect(screen.getByRole("status", { name: "Total 100%" })).toHaveClass("text-success");

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await confirmIn(user, "Publish Cashier?", "Save and publish");

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    const [payload, options] = onSubmit.mock.calls[0];
    expect(options).toEqual({ publish: true });
    expect(payload).toMatchObject({
      companyId: "co-1",
      jobTitle: "Cashier",
      slotsNeeded: 2,
      applicationCap: 16,
      endorsementCount: 3,
      matchingThreshold: 40,
      passingScore: 75,
      minAge: null,
      genderRequirement: "any",
      minEducationLevel: null,
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
    });
    // Decision 11: no minimum years field, nothing sent
    expect(payload).not.toHaveProperty("minYearsExperience");
    expect(screen.queryByLabelText(/Minimum years/i)).not.toBeInTheDocument();
  });

  it("allows a section at 0% (empty counts as 0)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, A, "60");
    await set(user, B, "");
    expect(screen.getByRole("status", { name: "Total 100%" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await confirmIn(user, "Publish Cashier?", "Save and publish");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].sectionWeights).toEqual([
      { sectionCode: "A", weight: 60 },
      { sectionCode: "B", weight: 0 },
      { sectionCode: "C", weight: 40 },
    ]);
  });

  it("sends no section weights for a draft without any", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, A, "");
    await set(user, B, "");
    await set(user, C, "");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].sectionWeights).toEqual([]);
  });

  it("decision 49: Save draft saves at once, with no confirm (answer A30)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("decision 49: Save and publish asks first; Cancel sends nothing; confirming sends exactly once", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish Cashier?" });
    expect(dialog).toHaveTextContent("applicants can see it and apply, and VERA invites fitting applicants from the applicant pool");
    expect(dialog).toHaveTextContent("After publishing, only the posting text and a higher application cap can change.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Job title")).toHaveValue("Cashier");

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await user.dblClick(within(await screen.findByRole("dialog", { name: "Publish Cashier?" })).getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: true });
  });

  it("decision 49: an invalid form opens no confirm", async () => {
    const { user, onSubmit } = renderForm();
    await set(user, A, "30");
    await set(user, B, "30");
    await set(user, C, "40");
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(screen.getByLabelText("Job title")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("locks everything but posting text and the cap after publishing (PRD FR-VAC-03)", async () => {
    const vacancy = {
      companyId: "co-1",
      jobTitle: "Cashier",
      jobDescription: "Handles payments.",
      keyResponsibilities: "Process payments",
      deploymentLocation: "Baliuag",
      employmentType: "Full-time",
      requiredSkills: "Cash handling",
      experienceRequirement: null,
      minAge: 18,
      maxAge: 35,
      genderRequirement: "any",
      minEducationLevel: "senior_high",
      minHeightCm: null,
      slotsNeeded: 2,
      applicationCap: 16,
      endorsementCount: 3,
      matchingThreshold: 40,
      passingScore: 75,
      sectionWeights: RUBRIC.map((s, i) => ({ sectionCode: s.sectionCode, sectionName: s.sectionName, weight: [30, 30, 40][i], items: [] })),
    };
    const { user, onSubmit } = renderForm({ mode: "published", vacancy });

    expect(screen.getByLabelText("Required skills")).toBeDisabled();
    expect(screen.getByLabelText("Passing score (%)")).toBeDisabled();
    expect(screen.getByLabelText(A)).toBeDisabled();
    expect(screen.getByLabelText("Company")).toBeDisabled();
    expect(screen.getByLabelText("Job title")).toBeEnabled();
    expect(screen.getByLabelText("Application cap")).toBeEnabled();

    await set(user, "Application cap", "12");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("The cap can only be raised (now 16)")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // decision 49: no confirm for an invalid form

    await set(user, "Application cap", "20");
    await set(user, "Job title", "Cashier (Baliuag)");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    // decision 49: Cancel first sends nothing, then confirm
    const confirm = await screen.findByRole("dialog", { name: "Save the changes to Cashier (Baliuag)?" });
    expect(confirm).toHaveTextContent("Applicants see the new posting text right away.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await confirmIn(user, "Save the changes to Cashier (Baliuag)?", "Save changes");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toEqual({
      jobTitle: "Cashier (Baliuag)",
      jobDescription: "Handles payments.",
      keyResponsibilities: "Process payments",
      deploymentLocation: "Baliuag",
      employmentType: "Full-time",
      applicationCap: 20,
    });
  });
});

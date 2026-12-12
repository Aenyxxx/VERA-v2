// Decision 66: the jobs reviewed right after an upload (Setup step 3, the Replace resume review): the cards, Edit and
// Add a job in a dialog (reviewJobSchema: the title required, the employer optional, the months checked, the reason
// optional), Remove (asks first), at most 30 jobs, and an unchanged job handed back exactly as it came.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JobsEditor } from "./JobsEditor";

const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
const CASHIER = { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };

let latest; // the list the editor last handed back (onChange)
function Harness({ initial }) {
  const [jobs, setJobs] = useState(initial);
  const change = (next) => {
    latest = next;
    setJobs(next);
  };
  return <JobsEditor jobs={jobs} onChange={change} />;
}
function renderEditor(initial = [BARISTA, CASHIER]) {
  latest = initial;
  render(<Harness initial={initial} />);
  return userEvent.setup();
}
const items = () => within(screen.getByRole("list", { name: "Jobs" })).getAllByRole("listitem");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T04:00:00Z")); // this month: Dec 2026 (Manila)
});
afterEach(() => vi.useRealTimers());

describe("JobsEditor (decision 66)", () => {
  it("one card per job: Current / Previous, the period, the reason or 'Not given yet'; Edit and Remove for each", () => {
    renderEditor();
    expect(items().map((li) => li.getAttribute("aria-label"))).toEqual(["Current job: Barista · Kape Co.", "Previous job: Cashier"]);
    expect(within(items()[0]).getByText("Mar 2024 – Present (2 yrs 10 mos)")).toBeInTheDocument();
    expect(within(items()[0]).getByText("Still employed here")).toBeInTheDocument();
    expect(within(items()[1]).getByText("Not given yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Cashier" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Cashier" })).toBeInTheDocument();
  });

  it("Edit opens the job's values; Cancel changes nothing and the job stays the same object", async () => {
    const user = renderEditor();
    await user.click(screen.getByRole("button", { name: "Edit Barista · Kape Co." }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    expect(within(edit).getByLabelText("Job title")).toHaveValue("Barista");
    expect(within(edit).getByLabelText("Employer (optional)")).toHaveValue("Kape Co.");
    expect(within(edit).getByLabelText("Start month")).toHaveValue("2024-03");
    expect(within(edit).getByLabelText("End month")).toBeDisabled();
    expect(within(edit).getByRole("checkbox", { name: "I still work here" })).toBeChecked();
    expect(within(edit).getByLabelText("Duties (optional)")).toHaveValue("Made drinks");
    await user.click(within(edit).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit job" })).not.toBeInTheDocument());
    expect(latest[0]).toBe(BARISTA);
    expect(latest[1]).toBe(CASHIER);
  });

  it.each([
    ["no job title", { jobTitle: "" }, "Enter the job title"],
    ["a start month in the future", { startMonth: "2027-01" }, "The month cannot be in the future"],
    ["an end month in the future", { endMonth: "2027-02" }, "The month cannot be in the future"],
    ["an end before the start", { endMonth: "2019-12" }, "The end month must be on or after the start month"],
    ["no end month and not current", { endMonth: "" }, "Enter the end month, or tick I still work here"],
  ])("Save job refuses %s (nothing changes)", async (_label, change, message) => {
    const user = renderEditor();
    await user.click(screen.getByRole("button", { name: "Edit Cashier" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    if ("jobTitle" in change) await user.clear(within(edit).getByLabelText("Job title"));
    if ("startMonth" in change) fireEvent.change(within(edit).getByLabelText("Start month"), { target: { value: change.startMonth } });
    if ("endMonth" in change) fireEvent.change(within(edit).getByLabelText("End month"), { target: { value: change.endMonth } });
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    expect(await within(edit).findByText(message)).toBeInTheDocument();
    expect(latest[1]).toBe(CASHIER);
  });

  it("a previous job: the reason is optional ('Add it later'), one of the 7; 'I still work here' makes it current", async () => {
    const user = renderEditor();
    await user.click(screen.getByRole("button", { name: "Edit Cashier" }));
    let edit = await screen.findByRole("dialog", { name: "Edit job" });
    const select = within(edit).getByLabelText("Reason for leaving (optional)");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Add it later", "End of contract", "Better opportunity", "Resigned (personal reasons)", "Relocation",
      "Health reasons", "Company closed / laid off", "Other",
    ]);
    await user.selectOptions(select, "relocation");
    await user.type(within(edit).getByLabelText("Tell us more (optional)"), "Moved to Bulacan");
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(latest[1]).toEqual({ ...CASHIER, reasonForLeaving: "relocation", reasonDetail: "Moved to Bulacan" }));

    await user.click(screen.getByRole("button", { name: "Edit Cashier" }));
    edit = await screen.findByRole("dialog", { name: "Edit job" });
    await user.click(within(edit).getByRole("checkbox", { name: "I still work here" }));
    expect(within(edit).queryByLabelText("Reason for leaving (optional)")).not.toBeInTheDocument();
    expect(within(edit).getByText("Reason for leaving: Still employed here")).toBeInTheDocument();
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() =>
      expect(latest[1]).toEqual({ ...CASHIER, endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null }),
    );
  });

  it("Add a job appends it (trimmed, empty fields = none); Remove asks first and Cancel keeps the job", async () => {
    const user = renderEditor();
    await user.click(screen.getByRole("button", { name: "Add a job" }));
    const add = await screen.findByRole("dialog", { name: "Add a job" });
    await user.type(within(add).getByLabelText("Job title"), "  Helper ");
    fireEvent.change(within(add).getByLabelText("Start month"), { target: { value: "2019-01" } });
    fireEvent.change(within(add).getByLabelText("End month"), { target: { value: "2019-06" } });
    await user.click(within(add).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(latest).toHaveLength(3));
    expect(latest[2]).toEqual({ jobTitle: "Helper", employer: "", startMonth: "2019-01", endMonth: "2019-06", reasonForLeaving: null, reasonDetail: null, duties: null });

    await user.click(screen.getByRole("button", { name: "Remove Helper" }));
    let confirm = await screen.findByRole("dialog", { name: "Remove this job?" });
    expect(confirm).toHaveTextContent("Helper is not saved with this resume.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(latest).toHaveLength(3);

    await user.click(screen.getByRole("button", { name: "Remove Barista · Kape Co." }));
    confirm = await screen.findByRole("dialog", { name: "Remove this job?" });
    await user.click(within(confirm).getByRole("button", { name: "Remove job" }));
    await waitFor(() => expect(latest.map((j) => j.jobTitle)).toEqual(["Cashier", "Helper"]));
    expect(latest[0]).toBe(CASHIER);
  });

  it("no jobs: the empty line and Add a job", () => {
    renderEditor([]);
    expect(screen.getByText("No jobs found. Add your work history, or leave it empty if this is your first job.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a job" })).toBeEnabled();
  });

  it("at 30 jobs Add a job is off", () => {
    renderEditor(Array.from({ length: 30 }, (_, i) => ({ ...CASHIER, jobTitle: `Job ${i}` })));
    expect(screen.getByRole("button", { name: "Add a job" })).toBeDisabled();
  });
});

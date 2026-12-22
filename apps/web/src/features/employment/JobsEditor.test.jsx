// Decision 66: the jobs reviewed right after an upload (Setup step 3, the Replace resume review): the cards, Edit and
// Add a job in a dialog (reviewJobSchema: the title required, the employer optional, the months checked, the reason
// optional), Remove (asks first), at most 30 jobs, and an unchanged job handed back exactly as it came.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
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
  it("one card per job: the period, the reason or 'Not given yet'; Edit and Remove for each (item 88: no Current / Previous title)", () => {
    renderEditor();
    expect(items().map((li) => li.getAttribute("aria-label"))).toEqual(["Barista · Kape Co.", "Cashier"]);
    // the current job still reads as current (Present, Still employed here); the previous one has its end month
    expect(within(items()[0]).getByText("Mar 2024 – Present (2 yrs 10 mos)")).toBeInTheDocument();
    expect(within(items()[0]).getByText("Still employed here")).toBeInTheDocument();
    expect(within(items()[1]).getByText("Jan 2020 – Dec 2023 (4 yrs)")).toBeInTheDocument();
    expect(within(items()[1]).queryByText(/Present/)).not.toBeInTheDocument();
    expect(within(items()[1]).getByText("Not given yet")).toBeInTheDocument();
    expect(screen.queryByText(/Current job|Previous job/)).not.toBeInTheDocument();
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

// Item 88: the names ("Work history N" as in the invalid-fields list), the "(Required)" marks against reviewJobSchema,
// and Setup's ref.edit(index, field) with its focus return.
describe("item 88: JobsEditor names, required marks and edit(index, field)", () => {
  const markOf = (dialog, id) => dialog.querySelector(`label[for="${id}"]`).parentElement.querySelector('[data-slot="required-mark"]');

  it("a job without a title or employer is 'Work history N'; two jobs with the same name get their number; every button differs", () => {
    renderEditor([BARISTA, { ...CASHIER, jobTitle: "" }, { ...CASHIER, employer: "Kabayan Mart" }, { ...CASHIER, employer: "Kabayan Mart", startMonth: "2018-01" }]);
    expect(items().map((li) => li.getAttribute("aria-label"))).toEqual([
      "Barista · Kape Co.",
      "Work history 2",
      "Cashier · Kabayan Mart (work history 3)",
      "Cashier · Kabayan Mart (work history 4)",
    ]);
    for (const name of ["Edit work history 2", "Remove work history 2", "Edit Cashier · Kabayan Mart (work history 3)", "Remove Cashier · Kabayan Mart (work history 4)"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    const names = screen.getAllByRole("button", { name: /^(Edit|Remove) / }).map((b) => b.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(names.length);
  });

  it("the dialog's '(Required)' marks and aria-required agree with reviewJobSchema; End month only while 'I still work here' is unticked", async () => {
    const { reviewJobSchema, toReviewForm } = await import("./schemas");
    const requiredIn = (values) =>
      Object.keys(values).filter((name) => typeof values[name] === "string" && (reviewJobSchema.safeParse({ ...values, [name]: "" }).error?.issues ?? []).some((i) => i.path[0] === name));
    const previous = toReviewForm(CASHIER);
    expect(requiredIn(previous)).toEqual(["jobTitle", "startMonth", "endMonth"]); // the schema itself, as the marks must follow
    expect(requiredIn({ ...previous, current: true, endMonth: "" })).toEqual(["jobTitle", "startMonth"]);

    const user = renderEditor();
    await user.click(screen.getByRole("button", { name: "Edit Cashier" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    const check = (required) => {
      for (const name of ["jobTitle", "employer", "startMonth", "endMonth", "reasonForLeaving", "reasonDetail", "duties"]) {
        const control = edit.querySelector(`#job-${name}`);
        if (!control) continue; // the reason fields are hidden for a current job
        expect([name, Boolean(markOf(edit, `job-${name}`))]).toEqual([name, required.includes(name)]);
        expect([name, control.getAttribute("aria-required")]).toEqual([name, required.includes(name) ? "true" : null]);
      }
    };
    check(requiredIn(previous));
    expect(markOf(edit, "job-jobTitle")).toHaveTextContent("(Required)");
    expect(markOf(edit, "job-jobTitle")).toHaveAttribute("aria-hidden", "true");
    expect(within(edit).getByLabelText("Job title")).toBeInTheDocument(); // the name is the label alone
    await user.click(within(edit).getByRole("checkbox", { name: "I still work here" }));
    check(requiredIn({ ...previous, current: true, endMonth: "" }));
    expect(markOf(edit, "job-endMonth")).toBeNull();
  });

  /** Setup's list in small: a button that opens a job at a field, gone once the jobs change (the entry is fixed). */
  function ListHarness({ initial }) {
    const [jobs, setJobs] = useState(initial);
    const [changed, setChanged] = useState(false);
    const editor = useRef(null);
    return (
      <>
        {!changed && (
          <button type="button" onClick={() => editor.current.edit(1, "startMonth")}>
            Work history 2: Start month
          </button>
        )}
        <JobsEditor
          ref={editor}
          jobs={jobs}
          onChange={(next) => {
            latest = next;
            setJobs(next);
            setChanged(true);
          }}
        />
      </>
    );
  }

  it("edit(index, field) opens that job with the field focused and its message shown; after Save the focus goes to the job's Edit button (the list button is gone)", async () => {
    const broken = { ...CASHIER, startMonth: "" };
    latest = [BARISTA, broken];
    render(<ListHarness initial={[BARISTA, broken]} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Work history 2: Start month" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await waitFor(() => expect(within(edit).getByLabelText("Start month")).toHaveFocus());
    expect(await within(edit).findByText("Enter the start month")).toBeInTheDocument();
    fireEvent.change(within(edit).getByLabelText("Start month"), { target: { value: "2020-01" } });
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Work history 2: Start month" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Cashier" })).toHaveFocus());
    expect(document.activeElement).not.toBe(document.body);
    expect(latest[1]).toEqual({ ...CASHIER, startMonth: "2020-01" });
  });

  it("Cancel after edit(index, field): the list button is still there, so the focus goes back to it", async () => {
    render(<ListHarness initial={[BARISTA, { ...CASHIER, startMonth: "" }]} />);
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Work history 2: Start month" });
    await user.click(trigger);
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await user.click(within(edit).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("Safari (a click does not focus the list button, the focus is on <body>): on close the focus goes to the job's Edit button, never the body", async () => {
    render(<ListHarness initial={[BARISTA, { ...CASHIER, startMonth: "" }]} />);
    const user = userEvent.setup();
    document.activeElement?.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole("button", { name: "Work history 2: Start month" })); // a click without focus, as in Safari
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await user.click(within(edit).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Work history 2: Start month" })).toBeInTheDocument(); // still there, but never focused
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Cashier" })).toHaveFocus());
    expect(document.activeElement).not.toBe(document.body);
  });
});

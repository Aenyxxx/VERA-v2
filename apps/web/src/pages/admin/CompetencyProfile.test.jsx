// Decision 54 (panel p10; A14 HR and admin; A23): the Competency profile page. Rename, add, remove, reorder (Move up /
// Move down), default weights (total 100), the confirm listing every change, the 409 Reload, the edit log, the route for
// HR and admin (not applicants), and the phone order (sections, then weights, then the log).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { session: null, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), put: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: CompetencyProfile } = await import("./CompetencyProfile");
const { routes } = await import("@/app/routes");
const { draftErrors, logText, profileChanges, toDraft } = await import("@/features/competency-profile/draft");

const VERSION = "ab".repeat(32);
const PROFILE = {
  version: VERSION,
  sections: [
    {
      sectionCode: "A", sectionName: "Communication and Interpersonal Skills", defaultWeight: 30,
      items: [
        { competencyId: "a1", name: "Oral Communication/Listening" },
        { competencyId: "a2", name: "Co-Worker Relations/Teamwork" },
        { competencyId: "a3", name: "Customer Relations" },
      ],
    },
    {
      sectionCode: "B", sectionName: "Personal Effectiveness Skills and Traits", defaultWeight: 30,
      items: [
        { competencyId: "b1", name: "Problem Solving" },
        { competencyId: "b2", name: "Quality" },
      ],
    },
    { sectionCode: "C", sectionName: "Job Specific Skills and Experience", defaultWeight: 40, items: [{ competencyId: "c1", name: "Experience" }] },
  ],
};
const LOG = [
  { auditLogId: "l1", action: "item_renamed", entityId: "a2", before: { section: "A", position: 2, name: "Listening" }, after: { section: "A", position: 2, name: "Active listening" }, createdAt: "2026-12-01T07:12:00.000Z", actorName: "Ana Reyes" },
  { auditLogId: "l2", action: "default_weights_changed", entityId: null, before: { A: 25, B: 30, C: 45 }, after: { A: 30, B: 30, C: 40 }, createdAt: "2026-11-12T01:30:00.000Z", actorName: "VERA Admin" },
];

let profile;
beforeEach(() => {
  vi.clearAllMocks();
  auth.session = null;
  profile = structuredClone(PROFILE);
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/competency-profile") return profile;
    throw new Error(`unexpected GET ${path}`);
  });
  api.list.mockImplementation(async (path) => {
    if (path === "/admin/competency-profile/log?page=1") return { data: LOG, meta: { page: 1, pageSize: 20, total: 2 } };
    throw new Error(`unexpected list ${path}`);
  });
  api.put.mockImplementation(async (path, body) => ({ sections: profile.sections, version: "cd".repeat(32), changes: 1, body }));
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/interviews/competency-profile", element: <CompetencyProfile /> }], {
    initialEntries: ["/admin/interviews/competency-profile"],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const section = (code) => screen.getByRole("region", { name: new RegExp(`^${code}\\. `) });
const item = (label) => screen.getByRole("textbox", { name: `Item ${label}` });
const names = (code) => within(section(code)).getAllByRole("textbox").map((input) => input.value);
/** A default-weight field (the section card is labelled with the same words, so query the number field by role). */
const weight = (name) => screen.getByRole("spinbutton", { name });
const saveButton = () => screen.getByRole("button", { name: "Save competency profile" });
async function openConfirm(user) {
  await user.click(saveButton());
  return screen.findByRole("dialog", { name: "Save competency profile?" });
}
const changesIn = (dialog) => within(within(dialog).getByRole("list", { name: "Changes to save" })).getAllByRole("listitem").map((li) => li.textContent);

describe("Competency profile page (p10)", () => {
  it("shows the A23 note, the 3 fixed sections with their items, the default weights and the edit log", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Competency profile", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Changes apply to new evaluations; saved ratings keep their wording.")).toBeInTheDocument();
    expect(names("A")).toEqual(["Oral Communication/Listening", "Co-Worker Relations/Teamwork", "Customer Relations"]);
    expect(within(section("A")).getByText("3 items · rating scale 1 to 5")).toBeInTheDocument();
    expect(within(section("A")).getByText("Default weight 30%")).toBeInTheDocument();
    expect(within(section("C")).getByText("1 item · rating scale 1 to 5")).toBeInTheDocument();
    expect(weight("C. Job Specific Skills and Experience")).toHaveValue(40);
    expect(screen.getByText("Total 100%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Interview Assessment" })).toHaveAttribute("href", "/admin/interviews");
    // nothing changed yet: Save and Discard wait
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard changes" })).toBeDisabled();

    const log = await screen.findByRole("list", { name: "Edit log entries" });
    const entries = within(log).getAllByRole("listitem");
    expect(entries[0]).toHaveTextContent("Ana Reyes");
    expect(entries[0]).toHaveTextContent("Renamed item A2");
    expect(entries[0]).toHaveTextContent('"Listening" to "Active listening"');
    expect(entries[1]).toHaveTextContent("Changed default weights");
    expect(entries[1]).toHaveTextContent("A 25% to 30%, C 45% to 40%");
  });

  it("rename + add + remove + reorder + weights: the confirm lists every change and the PUT sends the whole page with the version", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });

    await user.clear(item("A2"));
    await user.type(item("A2"), "Teamwork");
    await user.click(within(section("C")).getByRole("button", { name: "Add item to section C" }));
    await user.type(item("C2"), "Safety awareness");
    await user.click(screen.getByRole("button", { name: "Remove B2" }));
    await user.click(screen.getByRole("button", { name: "Move A3 up" }));
    expect(names("A")).toEqual(["Oral Communication/Listening", "Customer Relations", "Teamwork"]);
    await user.clear(weight("A. Communication and Interpersonal Skills"));
    await user.type(weight("A. Communication and Interpersonal Skills"), "25");
    await user.clear(weight("C. Job Specific Skills and Experience"));
    await user.type(weight("C. Job Specific Skills and Experience"), "45");
    expect(screen.getByText("Total 100%")).toBeInTheDocument();

    const dialog = await openConfirm(user);
    expect(within(dialog).getByText("Changes apply to new evaluations; saved ratings keep their wording.")).toBeInTheDocument();
    expect(changesIn(dialog)).toEqual([
      'Renamed A3: "Co-Worker Relations/Teamwork" → "Teamwork"',
      "Reordered section A",
      'Removed B2: "Quality" (saved ratings keep it)',
      'Added C2: "Safety awareness"',
      "Default weights: A 30% → 25%, C 40% → 45%",
    ]);
    await user.click(within(dialog).getByRole("button", { name: "Save competency profile" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith("/admin/competency-profile", {
      version: VERSION,
      sections: [
        {
          sectionCode: "A",
          defaultWeight: 25,
          items: [
            { competencyId: "a1", name: "Oral Communication/Listening" },
            { competencyId: "a3", name: "Customer Relations" },
            { competencyId: "a2", name: "Teamwork" },
          ],
        },
        { sectionCode: "B", defaultWeight: 30, items: [{ competencyId: "b1", name: "Problem Solving" }] },
        { sectionCode: "C", defaultWeight: 45, items: [{ competencyId: "c1", name: "Experience" }, { name: "Safety awareness" }] },
      ],
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Competency profile saved"));
  });

  it("Move up / Move down are disabled at the ends; Remove is disabled on a section's last item (each keeps one)", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    expect(screen.getByRole("button", { name: "Move A1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move A3 down" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove C1" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move A1 down" }));
    expect(names("A")).toEqual(["Co-Worker Relations/Teamwork", "Oral Communication/Listening", "Customer Relations"]);
  });

  it("weights that do not total 100, an empty name, or a repeated name block the confirm with the reason", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    await user.clear(weight("B. Personal Effectiveness Skills and Traits"));
    await user.type(weight("B. Personal Effectiveness Skills and Traits"), "20");
    expect(screen.getByText("Total 90%")).toBeInTheDocument();
    await user.clear(item("A1"));
    await user.clear(item("A2"));
    await user.type(item("A2"), "customer relations");
    await user.click(saveButton());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Default weights must total 100%; now 90%.");
    expect(within(section("A")).getByText("Enter the item's name.")).toBeInTheDocument();
    expect(within(section("A")).getByText("Each item needs its own name.")).toBeInTheDocument();
    expect(item("A1")).toHaveAttribute("aria-invalid", "true");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("Discard changes puts the saved profile back (no confirm: nothing is sent)", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    await user.click(screen.getByRole("button", { name: "Remove A1" }));
    expect(names("A")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(names("A")).toEqual(["Oral Communication/Listening", "Co-Worker Relations/Teamwork", "Customer Relations"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("409 'changed meanwhile' → Reload reads the profile again and starts from it", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    api.put.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "The competency profile changed. Reload the page."));
    await user.clear(item("A2"));
    await user.type(item("A2"), "Teamwork");
    const dialog = await openConfirm(user);
    await user.click(within(dialog).getByRole("button", { name: "Save competency profile" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The competency profile changed. Reload the page.");

    profile = { ...structuredClone(PROFILE), version: "ef".repeat(32) };
    profile.sections[1].items.push({ competencyId: "b3", name: "Initiative" }); // someone else's save
    await user.click(within(dialog).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(names("B")).toEqual(["Problem Solving", "Quality", "Initiative"]));
    expect(names("A")[1]).toBe("Co-Worker Relations/Teamwork"); // the unsaved rename is gone
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("a removed item's name (409 from the API) shows in the dialog without Reload", async () => {
    const user = renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    api.put.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "A removed item already uses this name. Choose another name."));
    await user.click(within(section("C")).getByRole("button", { name: "Add item to section C" }));
    await user.type(item("C2"), "Commitment");
    const dialog = await openConfirm(user);
    await user.click(within(dialog).getByRole("button", { name: "Save competency profile" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("A removed item already uses this name.");
    expect(within(dialog).queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it("phone order: the sections come first, then Section weights, then the Edit log (one column below xl)", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Competency profile", level: 1 });
    const order = ["A. Communication and Interpersonal Skills", "B. Personal Effectiveness Skills and Traits", "C. Job Specific Skills and Experience", "Section weights", "Edit log"].map(
      (name) => screen.getByRole("heading", { name, level: 2 }),
    );
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // the header actions go full width on phones
    expect(saveButton()).toHaveClass("w-full", "sm:w-auto");
  });

  it("an error loading the profile offers Try again", async () => {
    api.get.mockRejectedValueOnce(new ApiError(500, "INTERNAL", "Something went wrong"));
    const user = renderPage();
    expect(await screen.findByText("The competency profile could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Competency profile", level: 1 })).toBeInTheDocument();
  });
});

describe("route: /admin/interviews/competency-profile (A14: HR and admin; applicants never)", () => {
  function renderAt(role) {
    auth.session = { user: { id: "u1" }, access_token: "t" };
    const me = { userId: "u1", email: "user@vera.test", fullName: "Ana Reyes", accountStatus: "active", role, hasProfile: role === "applicant" };
    api.get.mockImplementation(async (path) => (path === "/me" ? me : path === "/admin/competency-profile" ? profile : []));
    api.list.mockImplementation(async (path) =>
      path.startsWith("/admin/competency-profile/log") ? { data: [], meta: { page: 1, pageSize: 20, total: 0 } } : { data: [], meta: { unreadCount: 0 } },
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(routes, { initialEntries: ["/admin/interviews/competency-profile"] });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  it.each(["hr", "admin"])("%s opens the page (not the Interview Assessment list of a vacancy)", async (role) => {
    const router = renderAt(role);
    expect(await screen.findByRole("heading", { name: "Competency profile", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/interviews/competency-profile");
    expect(await screen.findByText("No changes yet.")).toBeInTheDocument();
  });

  it("an applicant is sent away", async () => {
    const router = renderAt("applicant");
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(api.get).not.toHaveBeenCalledWith("/admin/competency-profile");
  });
});

describe("draft rules (features/competency-profile/draft.js)", () => {
  it("no change → no lines; weights in hundredths (33.33 / 33.33 / 33.34 is 100)", () => {
    const draft = toDraft(PROFILE);
    expect(profileChanges(PROFILE, draft)).toEqual([]);
    expect(draftErrors(draft)).toEqual({});
    const thirds = draft.map((s, i) => ({ ...s, defaultWeight: ["33.33", "33.33", "33.34"][i] }));
    expect(draftErrors(thirds)).toEqual({});
    expect(draftErrors(draft.map((s, i) => (i === 0 ? { ...s, defaultWeight: "30.005" } : s))).weights.A).toBe("Use at most 2 decimals.");
  });

  it("an add or a removal alone is not a reorder", () => {
    const draft = toDraft(PROFILE);
    draft[0].items.splice(0, 1);
    expect(profileChanges(PROFILE, draft)).toEqual(['Removed A1: "Oral Communication/Listening" (saved ratings keep it)']);
  });

  it("the edit-log wording for every action", () => {
    expect(logText({ action: "item_added", after: { section: "C", position: 5, name: "Problem solving" } })).toEqual({ title: "Added item C5", detail: '"Problem solving"' });
    expect(logText({ action: "item_removed", before: { section: "B", position: 3, name: "Quality" } })).toEqual({ title: "Removed item B3", detail: '"Quality"' });
    expect(logText({ action: "items_reordered", entityId: "B", after: { order: ["Quality", "Initiative"] } })).toEqual({
      title: "Reordered section B",
      detail: "Quality · Initiative",
    });
  });
});

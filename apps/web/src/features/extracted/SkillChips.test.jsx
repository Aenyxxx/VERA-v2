// Decision 44 (p2) chips: add / remove one at a time with the MAT-01 one-phrase rules, the words OCR was unsure of
// marked; decision 50 Part B: the skills bank labels. Moved from ReviewExtracted.test.jsx when decision 66 removed that
// page (the chips stay on Setup, the Replace resume review and, read-only, My Profile).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { post: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { SkillChips } = await import("./SkillChips");

function Harness({ initial, readOnly = false, lowConfidenceWords = [], columns }) {
  const [skills, setSkills] = useState(initial);
  return <SkillChips skills={skills} onChange={setSkills} lowConfidenceWords={lowConfidenceWords} readOnly={readOnly} columns={columns} />;
}

function renderChips(props) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const chips = () => within(screen.getByRole("list", { name: "Skills" })).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockRejectedValue(new Error("offline")); // no bank labels unless a test answers the lookup
});

describe("SkillChips", () => {
  it("item 77: the chips are in tidy columns (wide by default, narrow on request), order kept, the × still in each chip", async () => {
    renderChips({ initial: ["POS system", "Cash handling", "Kabayam inventory"] });
    const list = screen.getByRole("list", { name: "Skills" });
    expect(list).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
    expect(chips()).toEqual(["POS system", "Cash handling", "Kabayam inventory"]);
    for (const li of within(list).getAllByRole("listitem")) expect(li).toHaveClass("min-w-0", "wrap-anywhere");
    expect(within(within(list).getAllByRole("listitem")[1]).getByRole("button", { name: "Remove Cash handling" })).toBeInTheDocument();
  });

  it("item 77: columns=narrow stops at 2 columns", async () => {
    renderChips({ initial: ["Cash handling"], columns: "narrow" });
    const list = screen.getByRole("list", { name: "Skills" });
    expect(list).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(list).not.toHaveClass("lg:grid-cols-3");
  });

  it("marks a chip with a word OCR was unsure of; the count line", async () => {
    renderChips({ initial: ["Cash handling", "POS system", "Kabayam inventory"], lowConfidenceWords: ["Kabayam"] });
    expect(chips()).toEqual(["Cash handling", "POS system", "Kabayam inventory · Check this"]);
    expect(screen.getByText("3 of 50 skills · one skill per chip, as it should be matched to jobs.")).toBeInTheDocument();
  });

  it("remove (×) and add one at a time; the rules MAT-01 needs are explained", async () => {
    const user = renderChips({ initial: ["Cash handling", "POS system", "Kabayam inventory"] });
    await user.click(screen.getByRole("button", { name: "Remove POS system" }));
    expect(chips()).toEqual(["Cash handling", "Kabayam inventory"]);

    const input = screen.getByLabelText("Add a skill");
    for (const [text, message] of [
      ["Forklift, Inventory", "Add one skill at a time (no commas or semicolons)."],
      ["Go", "A skill needs at least 3 characters."],
      ["cash handling", "This skill is already listed."],
    ]) {
      await user.clear(input);
      await user.type(input, text);
      await user.click(screen.getByRole("button", { name: "Add" }));
      expect(screen.getByText(message)).toBeInTheDocument();
    }
    await user.clear(input);
    await user.type(input, "Forklift operation{Enter}"); // Enter adds too
    expect(chips()).toContain("Forklift operation");
    expect(input).toHaveValue("");
  });

  it("no skills: an empty line instead of the list", () => {
    renderChips({ initial: [] });
    expect(screen.getByText("No skills yet. Add the skills you have, one at a time.")).toBeInTheDocument();
  });

  it("decision 50 Part B: 'Skills bank' for a name hit, '→ Cash handling' for an alias, 'Not in the bank' otherwise", async () => {
    api.post.mockImplementation(async (path, body) => {
      expect(path).toBe("/applicant/skills/lookup");
      const bank = { "Cash handling": ["Cash handling", "name"], Cashiering: ["Cash handling", "alias"] };
      return body.skills.map((text) => ({ text, skillName: bank[text]?.[0] ?? null, via: bank[text]?.[1] ?? null }));
    });
    renderChips({ initial: ["Cash handling", "Cashiering", "Barista art"] });
    await waitFor(() => expect(chips()).toEqual(["Cash handling · Skills bank", "Cashiering → Cash handling", "Barista art · Not in the bank"]));
    expect(api.post).toHaveBeenCalledWith("/applicant/skills/lookup", { skills: ["Cash handling", "Cashiering", "Barista art"] });
  });

  it("without an answer from the lookup the chips show no bank label", async () => {
    renderChips({ initial: ["Cash handling", "POS system"] });
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(chips()).toEqual(["Cash handling", "POS system"]);
  });

  it("decision 66: readOnly (My Profile) shows the chips with their labels, no ×, no Add, no count; an empty list says so", async () => {
    api.post.mockImplementation(async (_path, body) => body.skills.map((text) => ({ text, skillName: text, via: "name" })));
    renderChips({ initial: ["Cash handling"], readOnly: true });
    await waitFor(() => expect(chips()).toEqual(["Cash handling · Skills bank"]));
    expect(screen.queryByRole("button", { name: "Remove Cash handling" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Add a skill")).not.toBeInTheDocument();
    expect(screen.queryByText(/of 50 skills/)).not.toBeInTheDocument();
  });

  it("decision 66: readOnly with no skills", () => {
    renderChips({ initial: [], readOnly: true });
    expect(screen.getByText("No skills were read from your resume.")).toBeInTheDocument();
  });
});

describe("item 86: the chips scroll in their own box", () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    delete Element.prototype.scrollIntoView;
    scrollIntoView.mockClear();
  });

  it("an added skill is scrolled into view (block: nearest); a removal scrolls nothing", async () => {
    const user = renderChips({ initial: ["Cash handling", "POS system"] });
    expect(scrollIntoView).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Add a skill"), "Forklift operation{Enter}");
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.contexts[0]).toHaveTextContent("Forklift operation");
    await user.click(screen.getByRole("button", { name: "Remove POS system" }));
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it("the Add field, its error and the count stay outside the box; readOnly (My Profile) is boxed too", async () => {
    const user = renderChips({ initial: ["Cash handling"] });
    const box = screen.getByRole("group", { name: "Skills" });
    expect(box).toHaveClass("max-h-64", "overflow-y-auto");
    expect(box).toContainElement(screen.getByRole("list", { name: "Skills" }));
    await user.type(screen.getByLabelText("Add a skill"), "Go{Enter}");
    const error = screen.getByText("A skill needs at least 3 characters.");
    for (const outside of [screen.getByLabelText("Add a skill"), screen.getByRole("button", { name: "Add" }), error, screen.getByText(/1 of 50 skills/)]) {
      expect(box).not.toContainElement(outside);
    }
    expect(scrollIntoView).not.toHaveBeenCalled(); // nothing was added
  });

  it("readOnly (My Profile): the same box; nothing to add, so nothing scrolls", async () => {
    renderChips({ initial: ["Cash handling", "POS system"], readOnly: true });
    expect(screen.getByRole("group", { name: "Skills" })).toContainElement(screen.getByRole("list", { name: "Skills" }));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

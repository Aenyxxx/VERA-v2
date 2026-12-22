// Decision 44 (p2) chips: add / remove one at a time with the MAT-01 one-phrase rules, the words OCR was unsure of
// marked. Moved from ReviewExtracted.test.jsx when decision 66 removed that page (the chips stay on Setup, the Replace
// resume review and, read-only, My Profile). Item 88: a chip is the skill name only (decision 50 Part B's bank labels
// and the lookup are gone); an uncertain one is amber (+ icon, + "Check this skill" for screen readers) with one line
// above the chips.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { post: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { AMBER_NOTE, SkillChips } = await import("./SkillChips");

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

const chipOf = (name) => within(screen.getByRole("list", { name: "Skills" })).getAllByRole("listitem").find((li) => li.textContent.startsWith(name)).firstElementChild;

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockRejectedValue(new Error("offline")); // item 88: nothing should ask the API (no bank lookup any more)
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
    // item 88: the name only on screen; "Check this skill" for screen readers; amber (not the other chips)
    expect(chips()).toEqual(["Cash handling", "POS system", "Kabayam inventory Check this skill"]);
    expect(screen.getByText("Check this skill")).toHaveClass("sr-only");
    expect(chipOf("Kabayam inventory")).toHaveClass("bg-warning-soft", "text-warning");
    expect(chipOf("Cash handling")).not.toHaveClass("bg-warning-soft");
    expect(screen.queryByText(/· Check this/)).not.toBeInTheDocument();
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

  it("item 88: each chip is the skill name as written (no bank label, alias arrow, book icon or grey tint); no lookup request", async () => {
    // the API would map "Cashiering" to the bank's "Cash handling"; the chip still says what the applicant wrote
    api.post.mockImplementation(async (_path, body) => body.skills.map((text) => ({ text, skillName: "Cash handling", via: "alias" })));
    renderChips({ initial: ["Cash handling", "Cashiering", "Barista art"] });
    await new Promise((resolve) => setTimeout(resolve, 50)); // a lookup, if any, would have answered by now
    expect(chips()).toEqual(["Cash handling", "Cashiering", "Barista art"]);
    const list = screen.getByRole("list", { name: "Skills" });
    expect(list.textContent).not.toMatch(/Skills bank|Not in the bank|→|Check this/);
    expect(list.querySelector(".lucide-book-check")).toBeNull();
    for (const li of within(list).getAllByRole("listitem")) {
      expect(li.firstElementChild).not.toHaveClass("bg-surface-subtle");
      expect(li.querySelectorAll("svg")).toHaveLength(1); // the × only
    }
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByText(AMBER_NOTE)).not.toBeInTheDocument();
  });

  it("item 88: the amber line shows only while a chip is amber, above the chips; the amber chip keeps its warning icon", async () => {
    const user = renderChips({ initial: ["Cash handling", "Kabayam inventory"], lowConfidenceWords: ["Kabayam"] });
    const line = screen.getByText(AMBER_NOTE);
    expect(line.compareDocumentPosition(screen.getByRole("list", { name: "Skills" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chipOf("Kabayam inventory").querySelector(".lucide-triangle-alert")).toHaveAttribute("aria-hidden", "true");
    expect(chipOf("Cash handling").querySelector(".lucide-triangle-alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove Kabayam inventory" }));
    expect(screen.queryByText(AMBER_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText("Check this skill")).not.toBeInTheDocument();
  });

  it("item 88: readOnly (My Profile) shows the same amber line and screen-reader text for an uncertain skill", () => {
    renderChips({ initial: ["Kabayam inventory"], lowConfidenceWords: ["Kabayam"], readOnly: true });
    expect(screen.getByText(AMBER_NOTE)).toBeInTheDocument();
    expect(chips()).toEqual(["Kabayam inventory Check this skill"]);
    expect(screen.getByText("Check this skill")).toHaveClass("sr-only");
  });

  it("decision 66: readOnly (My Profile) shows the chips (item 88: names only), no ×, no Add, no count; an empty list says so", async () => {
    renderChips({ initial: ["Cash handling"], readOnly: true });
    expect(chips()).toEqual(["Cash handling"]);
    expect(api.post).not.toHaveBeenCalled();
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

// Item 88: the profile form (Setup's review, My Profile's edit). "(Required)" beside every required label and
// aria-required on its control, exactly as profileSchema requires (derived from the schema, so a new required field
// without its mark, or a mark on an optional field, fails here); the bottom "Some fields are invalid" list: the field
// names (never the values), each a button to its field, updated as they are fixed; the server's 400 fields in the same
// list and beside their fields; the entries from outside the form (Setup) first.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { geoResponse } from "@/test/geo";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { ProfileForm } = await import("./ProfileForm");
const { PROFILE_FIELDS } = await import("./fields");
const { profileSchema, toFormValues } = await import("./schemas");
const { DECLARATION_AGREE } = await import("@/components/shared/DeclarationDialog");

// made-up data
const PROFILE = {
  firstName: "Juan", middleName: null, lastName: "Dela Cruz", suffix: null, contactNumber: "0917-123-4567",
  birthdate: "2002-07-10", gender: "male", heightCm: 172.7, addressLine: "Blk 5 Lot 3", provinceCode: "0301400000",
  cityCode: "0301402000", barangayCode: "0301402002", zipCode: "3006", educationLevel: "senior_high",
};

function renderForm(props = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ProfileForm profile={PROFILE} email="juan@vera.test" onSubmit={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const markOf = (name) => document.querySelector(`label[for="${name}"]`).parentElement.querySelector('[data-slot="required-mark"]');
const listButtons = () => within(screen.getByRole("alert")).getAllByRole("button").map((b) => b.textContent);

/** The schema's own answer: emptying this field of a valid profile gives an issue on it. */
const VALID = toFormValues(PROFILE);
const requiredBySchema = (name) => (profileSchema.safeParse({ ...VALID, [name]: "" }).error?.issues ?? []).some((i) => i.path[0] === name);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => geoResponse(path));
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  delete Element.prototype.scrollIntoView;
});

describe("item 88: ProfileForm required marks", () => {
  it("every schema field: '(Required)' beside the label and aria-required on the control exactly when profileSchema requires it", () => {
    renderForm();
    const schemaFields = Object.keys(profileSchema.shape);
    expect(Object.keys(PROFILE_FIELDS).sort()).toEqual([...schemaFields].sort()); // every schema field has its entry
    expect(profileSchema.safeParse(VALID).success).toBe(true);
    for (const name of schemaFields) {
      const required = requiredBySchema(name);
      expect([name, Boolean(markOf(name))]).toEqual([name, required]);
      expect([name, document.getElementById(name).getAttribute("aria-required")]).toEqual([name, required ? "true" : null]);
      if (required) {
        expect(markOf(name)).toHaveTextContent(/^\(Required\)$/);
        expect(markOf(name)).toHaveAttribute("aria-hidden", "true");
      }
    }
    // the marks are exactly the required fields: none on Age or Email; the names stay the labels alone
    expect(document.querySelectorAll('[data-slot="required-mark"]')).toHaveLength(schemaFields.filter(requiredBySchema).length);
    expect(markOf("age")).toBeNull();
    expect(markOf("email")).toBeNull();
    expect(screen.getByLabelText("ZIP code")).toHaveAttribute("id", "zipCode");
    expect(screen.getByLabelText("Middle name (optional)")).not.toHaveAttribute("aria-required");
    expect(screen.queryByText("*")).not.toBeInTheDocument();
  });

  it("view mode (readOnly, My Profile): no marks and no aria-required", () => {
    renderForm({ readOnly: true });
    expect(document.querySelectorAll('[data-slot="required-mark"]')).toHaveLength(0);
    expect(document.querySelectorAll("[aria-required]")).toHaveLength(0);
  });
});

describe("item 88: the 'Some fields are invalid' list", () => {
  it("one Confirm lists every invalid field in form order, by name, each a button that scrolls to and focuses it; never the values", async () => {
    const user = renderForm({ profile: { ...PROFILE, birthdate: "", zipCode: "12a", educationLevel: "" } });
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Some fields are invalid: Birthday, ZIP code, Highest education level$/);
    expect(listButtons()).toEqual(["Birthday", "ZIP code", "Highest education level"]);
    expect(alert).not.toHaveTextContent("12a");
    // the message beside each field stays
    expect(screen.getByLabelText("ZIP code")).toHaveAccessibleDescription("Enter your 4-digit ZIP code");
    await user.click(within(alert).getByRole("button", { name: "ZIP code" }));
    expect(screen.getByLabelText("ZIP code")).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(Element.prototype.scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByLabelText("ZIP code"));
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
  });

  it("the list follows the fixes and goes with the last one", async () => {
    const user = renderForm({ profile: { ...PROFILE, birthdate: "", zipCode: "" } });
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Some fields are invalid: Birthday, ZIP code$/);
    await user.type(screen.getByLabelText("ZIP code"), "3006");
    await waitFor(() => expect(listButtons()).toEqual(["Birthday"]));
    fireEvent.change(screen.getByLabelText("Birthday"), { target: { value: "2002-07-10" } });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  /** The API's 400 after Confirm and save: the harness hands the details back as Setup and My Profile do. */
  function ServerHarness({ details }) {
    const [error, setError] = useState(null);
    return (
      <ProfileForm
        profile={PROFILE}
        email="juan@vera.test"
        onSubmit={() => setError({ message: "Some fields are invalid", details })}
        serverError={error?.message}
        serverIssues={error?.details}
      />
    );
  }
  async function saveWith(details) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ServerHarness details={details} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    return user;
  }

  it("a 400's fields: in the list (the message once) and beside the field; fixing the field clears both; an unknown path keeps the API's message", async () => {
    const user = await saveWith([{ path: "zipCode", message: "This ZIP code does not match the city" }]);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Some fields are invalid: ZIP code$/);
    expect(alert.textContent.match(/Some fields are invalid/g)).toHaveLength(1);
    expect(screen.getByLabelText("ZIP code")).toHaveAccessibleDescription("This ZIP code does not match the city");
    await user.clear(screen.getByLabelText("ZIP code"));
    await user.type(screen.getByLabelText("ZIP code"), "3007");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.queryByText("This ZIP code does not match the city")).not.toBeInTheDocument();
  });

  it("a 400 naming nothing the form shows: the API's message as before, no buttons", async () => {
    await saveWith([{ path: "declarationAccepted", message: "Required" }]);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Some fields are invalid$/);
    expect(within(alert).queryAllByRole("button")).toHaveLength(0);
  });

  it("entries from outside the form come first; a blocking one shows only after Confirm and stops it (no declaration)", async () => {
    const onSelect = vi.fn();
    const extraIssues = [
      { key: "skill-0", label: "Skill 1", blocking: true, onSelect },
      { key: "job-1-startMonth", label: "Work history 2: Start month", blocking: true, onSelect: vi.fn() },
    ];
    const user = renderForm({ profile: { ...PROFILE, zipCode: "" }, extraIssues });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // nothing before the first Confirm
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Some fields are invalid: Skill 1, Work history 2: Start month, ZIP code$/);
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Skill 1" }));
    expect(onSelect).toHaveBeenCalledOnce();
    // the profile fixed, the outside entries still stop the Confirm
    await user.type(screen.getByLabelText("ZIP code"), "3006");
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    await waitFor(() => expect(listButtons()).toEqual(["Skill 1", "Work history 2: Start month"]));
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
  });
});

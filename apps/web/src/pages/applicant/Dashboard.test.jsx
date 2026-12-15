// v2 answer A12 / decision 61: /applicant#my-applications scrolls My Profile to the existing My applications card;
// there is no separate page. Item 76 removed the "My Applications" item and tab; the card stays, and an old link with
// the hash still scrolls to it.
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/employment/EmploymentHistoryCard", () => ({ EmploymentHistoryCard: () => <section aria-label="Employment history" /> }));
vi.mock("@/features/applications/StatusPanel", () => ({ StatusPanel: () => <section aria-label="My applications" /> }));
vi.mock("@/features/interviews/InterviewCard", () => ({ InterviewCard: () => null }));
vi.mock("@/features/notifications/RecentNotifications", () => ({ RecentNotifications: () => null }));
vi.mock("@/features/profile/ProfileCard", () => ({ ProfileCard: () => <section aria-label="Profile" /> }));
vi.mock("@/features/profile/ProfilePhotoCard", () => ({ ProfilePhotoCard: () => <section aria-label="Profile photo" /> }));
vi.mock("@/features/profile/TalentPoolCard", () => ({ TalentPoolCard: () => <section aria-label="Talent pool" /> }));

const { default: Dashboard } = await import("./Dashboard");

const scrollIntoView = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  delete Element.prototype.scrollIntoView;
  vi.clearAllMocks();
});

function renderAt(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Dashboard />
    </MemoryRouter>,
  );
}

describe("My Profile: the My applications card and old #my-applications links (A12, item 76)", () => {
  it("wraps the My applications card in the #my-applications target", () => {
    renderAt("/applicant");
    const card = screen.getByRole("region", { name: "My applications" });
    expect(card.parentElement).toHaveAttribute("id", "my-applications");
    expect(card.parentElement).toHaveClass("scroll-mt-20");
    expect(scrollIntoView).not.toHaveBeenCalled(); // plain My Profile stays at the top
    expect(screen.getByRole("region", { name: "Talent pool" })).toBeInTheDocument(); // decision 42: the toggle card
    // decision 48: the photo card sits above the profile card, in the same column
    const photoCard = screen.getByRole("region", { name: "Profile photo" });
    expect(photoCard.nextElementSibling).toBe(screen.getByRole("region", { name: "Profile" }));
  });

  it("scrolls the card into view when opened with #my-applications", () => {
    renderAt("/applicant#my-applications");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toHaveAttribute("id", "my-applications");
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("another hash does not scroll", () => {
    renderAt("/applicant#other");
    expect(screen.getByRole("region", { name: "My applications" })).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("decision 45: Employment history on My Profile (p4)", () => {
  it("is in the left column, right under the profile card", () => {
    renderAt("/applicant");
    const profile = screen.getByRole("region", { name: "Profile" });
    expect(profile.nextElementSibling).toBe(screen.getByRole("region", { name: "Employment history" }));
  });
});

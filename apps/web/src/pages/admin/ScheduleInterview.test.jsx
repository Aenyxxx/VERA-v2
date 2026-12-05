// Decision 53: the Schedule interview page (schedule-interview.png), replacing the 560px dialog for Schedule (from the
// review sheet), Edit time and Approve a reschedule (from Interview Assessment). The dialog's checks moved here:
// Philippine time sent as +08:00, the interviewer defaults to me, https-only own link, a past time refused, decision 49
// asks first (Cancel sends nothing). New: the Meet link by default when Google Calendar is connected (own link
// otherwise), reminders, the read-only email preview, what one click sends, and the phone order.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ data: { userId: "hr1", role: "hr" }, isLoading: false }) }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: ScheduleInterview } = await import("./ScheduleInterview");

const V = "v1";
const NOT_CONNECTED = {
  configured: true,
  missingKeys: [],
  state: "not_connected",
  accountEmail: null,
  settings: { autoMeet: true, inviteWithNotice: true, addInterviewerGuest: false },
  defaultDurationMinutes: 30,
  defaultReminders: [1440, 30, 10],
  emailEnabled: true,
};
const CONNECTED = { ...NOT_CONNECTED, state: "connected", accountEmail: "agency@gmail.com" };
const REVIEW = {
  application: { applicationId: "a1", status: "shortlisted" },
  vacancy: { vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart" },
  applicant: { firstName: "Juan", lastName: "Dela Cruz" },
  fullyVerified: true,
  nextStep: "schedule_interview",
};
const INTERVIEW = {
  interviewId: "i1",
  applicationId: "a1",
  status: "confirmed",
  scheduledAt: "2030-01-15T02:00:00.000Z",
  durationMinutes: 45,
  meetingLink: "https://zoom.us/j/123",
  meetingLinkSource: "manual",
  calendarEventId: null,
  remindersMinutes: [60],
  interviewerId: "hr1",
  applicantName: "Ana Cruz",
  jobTitle: "Store Crew",
  companyName: "ClayGo",
  rescheduleReason: null,
};
const PREVIEW = {
  emailEnabled: true,
  active: true,
  subject: "Interview scheduled: Cashier",
  text: "Hello Juan,\n\nYour online interview for Cashier is on … with Maria Santos. Join here: (the Google Meet link, created when you schedule) You can also find the link on your dashboard.\n\nSee it in VERA: https://vera.example/applicant\n\n--\nThis is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.\n",
  attachInvite: true,
};

let calendar;
let interview;
let review;

beforeEach(() => {
  vi.clearAllMocks();
  calendar = NOT_CONNECTED;
  interview = INTERVIEW;
  review = REVIEW;
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/applications/a1") return review;
    if (path === "/admin/interviewers") return [{ userId: "hr1", fullName: "Maria Santos", role: "hr" }, { userId: "hr2", fullName: "Jo Ramos", role: "admin" }];
    if (path === "/admin/integrations/google") return calendar;
    if (path === "/admin/interviews/i1") return interview;
    throw new Error(`unexpected GET ${path}`);
  });
  api.post.mockImplementation(async (path) => {
    if (path === "/admin/interviews/email-preview") return PREVIEW;
    return { interviewId: "i9", applicationStatus: "interview_confirmed" };
  });
  api.patch.mockResolvedValue({ interviewId: "i1", status: "confirmed" });
});

function renderAt(path) {
  const user = userEvent.setup();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/screening/:vacancyId/:applicationId/schedule", element: <ScheduleInterview mode="schedule" /> },
      { path: "/admin/interviews/:vacancyId/:interviewId/edit", element: <ScheduleInterview mode="edit" /> },
      { path: "/admin/interviews/:vacancyId/:interviewId/approve", element: <ScheduleInterview mode="approve" /> },
      { path: "/admin/screening/:vacancyId", element: <p>Screening list</p> },
      { path: "/admin/screening/:vacancyId/:applicationId", element: <p>Review sheet</p> },
      { path: "/admin/interviews", element: <p>Interview Assessment list</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user, router };
}

const schedulePage = () => renderAt(`/admin/screening/${V}/a1/schedule`);
const submitCalls = () => api.post.mock.calls.filter(([path]) => path !== "/admin/interviews/email-preview");
const details = () => screen.getByRole("region", { name: "Interview details" });

describe("Schedule (from the review sheet)", () => {
  it("not connected: own link required; empty submit explains each field; https only; past time refused; asks first; posts +08:00", async () => {
    const { user, router } = schedulePage();
    await screen.findByRole("region", { name: "Interview details" }); // the form, not the loading header
    expect(screen.getByRole("heading", { name: "Schedule interview", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Juan Dela Cruz · Cashier. Online interview; all times are Philippine time.")).toBeInTheDocument();
    expect(within(details()).getByLabelText("Interviewer")).toHaveValue("hr1"); // defaults to the signed-in HR user
    expect(within(details()).getByLabelText("Duration")).toHaveValue("30"); // the Interview defaults tab's duration
    const link = screen.getByRole("region", { name: "Meeting link" });
    expect(link).toHaveTextContent("Google Calendar is not connected, so enter your own meeting link.");
    expect(within(link).queryByRole("checkbox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    expect(await screen.findByText("Pick the interview date.")).toBeInTheDocument();
    expect(screen.getByText("Pick the interview time.")).toBeInTheDocument();
    expect(screen.getByText("Enter the meeting link (https://…).")).toBeInTheDocument();

    await user.type(within(details()).getByLabelText("Date"), "2020-01-15");
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "10:00");
    await user.type(within(link).getByLabelText("Meeting link"), "http://meet.google.com/abc");
    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    expect(await screen.findByText("Enter the meeting link (https://…).")).toBeInTheDocument(); // https only
    expect(screen.getByText("The interview time must be in the future.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Schedule the interview?" })).not.toBeInTheDocument();

    await user.clear(within(details()).getByLabelText("Date"));
    await user.type(within(details()).getByLabelText("Date"), "2030-01-15");
    await user.clear(within(link).getByLabelText("Meeting link"));
    await user.type(within(link).getByLabelText("Meeting link"), "https://zoom.us/j/999");
    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    // decision 49: asks first; Cancel sends nothing and keeps the form
    let confirm = await screen.findByRole("dialog", { name: "Schedule the interview?" });
    expect(confirm).toHaveTextContent("Juan Dela Cruz · Cashier: Jan 15, 2030, 10:00 AM (Philippine time). The applicant is notified.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Schedule the interview?" })).not.toBeInTheDocument());
    expect(submitCalls()).toHaveLength(0);
    expect(within(details()).getByLabelText("Date")).toHaveValue("2030-01-15");

    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    confirm = await screen.findByRole("dialog", { name: "Schedule the interview?" });
    await user.click(within(confirm).getByRole("button", { name: "Schedule interview" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/interviews", {
        applicationId: "a1",
        scheduledAt: "2030-01-15T10:00:00+08:00",
        durationMinutes: 30,
        interviewerId: "hr1",
        linkMode: "manual",
        meetingLink: "https://zoom.us/j/999",
        reminders: [1440, 30, 10],
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Interview scheduled. The applicant was notified.");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/screening/${V}`)); // the sheet closes
  });

  it("connected + automatic Meet: no link to type, the Meet link is created; reminders change the body; own link on request", async () => {
    calendar = CONNECTED;
    const { user } = schedulePage();
    const link = await screen.findByRole("region", { name: "Meeting link" });
    expect(link).toHaveTextContent("Created automatically");
    expect(link).toHaveTextContent("VERA creates the Google Meet link when you save. You do not need to make one.");
    expect(link).toHaveTextContent("Invites are sent from agency@gmail.com, set in System Settings.");
    expect(within(link).queryByLabelText("Meeting link")).not.toBeInTheDocument();

    const reminders = within(details()).getByRole("list", { name: "Interview reminders" });
    await user.click(within(reminders).getByRole("button", { name: "1 hour before" }));
    await user.click(within(reminders).getByRole("button", { name: "10 minutes before" }));
    await user.type(within(details()).getByLabelText("Date"), "2030-01-15");
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "10:00");
    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    const confirm = await screen.findByRole("dialog", { name: "Schedule the interview?" });
    expect(confirm).toHaveTextContent("VERA creates the Google Meet link.");
    await user.click(within(confirm).getByRole("button", { name: "Schedule interview" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/interviews", {
        applicationId: "a1",
        scheduledAt: "2030-01-15T10:00:00+08:00",
        durationMinutes: 30,
        interviewerId: "hr1",
        linkMode: "google_meet",
        reminders: [1440, 60, 30],
      }),
    );
  });

  it("connected: 'Use my own meeting link instead' asks for the link and sends linkMode manual", async () => {
    calendar = CONNECTED;
    const { user } = schedulePage();
    const link = await screen.findByRole("region", { name: "Meeting link" });
    await user.click(within(link).getByRole("checkbox", { name: "Use my own meeting link instead" }));
    expect(link).not.toHaveTextContent("Created automatically");
    await user.type(within(link).getByLabelText("Meeting link"), "https://zoom.us/j/1");
    await user.type(within(details()).getByLabelText("Date"), "2030-01-15");
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "09:30");
    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Schedule the interview?" })).getByRole("button", { name: "Schedule interview" }));
    await waitFor(() => expect(submitCalls()[0][1]).toMatchObject({ linkMode: "manual", meetingLink: "https://zoom.us/j/1" }));
  });

  it("reconnect needed (Testing mode, 7 days): the admin must reconnect; HR schedules with their own link", async () => {
    calendar = { ...CONNECTED, state: "reconnect_needed" };
    schedulePage();
    const link = await screen.findByRole("region", { name: "Meeting link" });
    expect(link).toHaveTextContent(
      "Google Calendar must be reconnected by the admin (System Settings → Google Calendar). Use your own meeting link for now.",
    );
    expect(within(link).getByLabelText("Meeting link")).toBeInTheDocument();
    expect(within(link).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("a Google failure (502) is shown on the page; nothing navigates", async () => {
    calendar = CONNECTED;
    api.post.mockImplementation(async (path) => {
      if (path === "/admin/interviews/email-preview") return PREVIEW;
      throw new ApiError(502, "CALENDAR_UNAVAILABLE", "Google Calendar is not reachable. Use your own meeting link or try again.");
    });
    const { user, router } = schedulePage();
    await user.type(await within(await screen.findByRole("region", { name: "Interview details" })).findByLabelText("Date"), "2030-01-15");
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "10:00");
    await user.click(screen.getByRole("button", { name: "Schedule interview" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Schedule the interview?" })).getByRole("button", { name: "Schedule interview" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Google Calendar is not reachable. Use your own meeting link or try again.");
    expect(router.state.location.pathname).toBe(`/admin/screening/${V}/a1/schedule`);
  });

  it("an application that cannot be scheduled any more shows why, with no form", async () => {
    review = { ...REVIEW, application: { applicationId: "a1", status: "interview_confirmed" }, nextStep: null };
    schedulePage();
    expect(await screen.findByText("This application cannot be scheduled now")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Schedule interview" })).not.toBeInTheDocument();
  });
});

describe("the email preview (read-only) and what one click sends", () => {
  it("shows the exact email from the API, read-only, with the .ics line; the request names the mode and the application only", async () => {
    calendar = CONNECTED;
    schedulePage();
    const card = await screen.findByRole("region", { name: "Email to the applicant" });
    expect(await within(card).findByText("Interview scheduled: Cashier")).toBeInTheDocument();
    expect(within(card).getByLabelText("Email message")).toHaveTextContent("Hello Juan,");
    expect(card).toHaveTextContent("Calendar invite (.ics) attached");
    expect(within(card).queryByRole("textbox")).not.toBeInTheDocument(); // never edited here (Q29)
    expect(within(card).queryByRole("combobox")).not.toBeInTheDocument(); // no template select
    const [, body] = api.post.mock.calls.find(([path]) => path === "/admin/interviews/email-preview");
    expect(body).toEqual({ mode: "schedule", applicationId: "a1", durationMinutes: 30, interviewerId: "hr1", linkMode: "google_meet" });
    expect(JSON.stringify(body)).not.toMatch(/company|Kabayan/i);
  });

  it("decision 55 remainder: the email card links to this application's email log", async () => {
    calendar = CONNECTED;
    schedulePage();
    const card = await screen.findByRole("region", { name: "Email to the applicant" });
    expect(await within(card).findByRole("link", { name: "Email log for this application" })).toHaveAttribute(
      "href",
      "/admin/settings?tab=email-log&applicationId=a1",
    );
  });

  it("emails off on the server: says so", async () => {
    api.post.mockImplementation(async (path) => (path === "/admin/interviews/email-preview" ? { ...PREVIEW, emailEnabled: false } : {}));
    schedulePage();
    const card = await screen.findByRole("region", { name: "Email to the applicant" });
    expect(await within(card).findByText("Emails are off on this server. The applicant sees the notice in VERA.")).toBeInTheDocument();
    expect(card).not.toHaveTextContent("Calendar invite (.ics) attached");
  });

  it("'Sent together in one step' lists only what the settings send", async () => {
    calendar = { ...CONNECTED, settings: { ...CONNECTED.settings, addInterviewerGuest: true } };
    schedulePage();
    const sent = await screen.findByRole("region", { name: "Sent together in one step" });
    expect(within(sent).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Interview notice in VERA and by email",
      "The meeting link inside the email",
      "Calendar invite (.ics) attached, with the reminders",
      "Google Meet event in the agency calendar",
      "Calendar invite for the interviewer too",
    ]);
  });

  it("phones: one column in the order details → meeting link → sent together → email → actions (DOM order)", async () => {
    schedulePage();
    await screen.findByRole("region", { name: "Interview details" });
    const order = [
      screen.getByRole("region", { name: "Interview details" }),
      screen.getByRole("region", { name: "Meeting link" }),
      screen.getByRole("region", { name: "Sent together in one step" }),
      screen.getByRole("region", { name: "Email to the applicant" }),
      screen.getByRole("button", { name: "Schedule interview" }),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Schedule interview" })).toHaveClass("w-full", "sm:w-auto");
  });
});

describe("Edit time and Approve (from Interview Assessment)", () => {
  it("Edit time: prefilled in Philippine time with the own link and reminders; PATCH with +08:00; back to the list", async () => {
    const { user, router } = renderAt(`/admin/interviews/${V}/i1/edit`);
    await screen.findByRole("region", { name: "Interview details" }); // the form, not the loading header
    expect(screen.getByRole("heading", { name: "Edit interview time", level: 1 })).toBeInTheDocument();
    expect(within(details()).getByLabelText("Date")).toHaveValue("2030-01-15");
    expect(within(details()).getByLabelText("Time (Philippine time)")).toHaveValue("10:00");
    expect(within(details()).getByLabelText("Duration")).toHaveValue("45");
    expect(within(screen.getByRole("region", { name: "Meeting link" })).getByLabelText("Meeting link")).toHaveValue("https://zoom.us/j/123");
    expect(within(details()).getByRole("button", { name: "1 hour before" })).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText("The new time is set at once; the applicant is notified and asked to contact the agency if they can't attend."),
    ).toBeInTheDocument();

    await user.clear(within(details()).getByLabelText("Time (Philippine time)"));
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "10:01");
    await user.click(screen.getByRole("button", { name: "Save new time" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the new interview time?" });
    expect(confirm).toHaveTextContent("Jan 15, 2030, 10:01 AM (Philippine time). The applicant is notified.");
    await user.click(within(confirm).getByRole("button", { name: "Save new time" }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/admin/interviews/i1", {
        scheduledAt: "2030-01-15T10:01:00+08:00",
        durationMinutes: 45,
        interviewerId: "hr1",
        linkMode: "manual",
        meetingLink: "https://zoom.us/j/123",
        reminders: [60],
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Interview time updated. The applicant was notified.");
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/interviews"));
  });

  it("Edit time of a Meet interview while connected: the Meet link stays; linkMode google_meet, no link sent", async () => {
    calendar = CONNECTED;
    interview = { ...INTERVIEW, meetingLink: "https://meet.google.com/abc-defg-hij", meetingLinkSource: "google_meet", calendarEventId: "ev1" };
    const { user } = renderAt(`/admin/interviews/${V}/i1/edit`);
    const link = await screen.findByRole("region", { name: "Meeting link" });
    expect(link).toHaveTextContent("The Google Meet link stays: https://meet.google.com/abc-defg-hij");
    await user.click(screen.getByRole("button", { name: "Save new time" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the new interview time?" });
    expect(confirm).not.toHaveTextContent("VERA creates the Google Meet link."); // it exists already
    await user.click(within(confirm).getByRole("button", { name: "Save new time" }));
    await waitFor(() => expect(api.patch.mock.calls[0][1]).toMatchObject({ linkMode: "google_meet" }));
    expect(api.patch.mock.calls[0][1]).not.toHaveProperty("meetingLink");
  });

  it("Approve: empty date and time, the applicant's reason, POST to approve with +08:00", async () => {
    interview = { ...INTERVIEW, status: "reschedule_requested", rescheduleReason: "Medical check-up that morning" };
    const { user, router } = renderAt(`/admin/interviews/${V}/i1/approve`);
    await screen.findByRole("region", { name: "Interview details" }); // the form, not the loading header
    expect(screen.getByRole("heading", { name: "Set the new interview time", level: 1 })).toBeInTheDocument();
    expect(within(details()).getByLabelText("Date")).toHaveValue("");
    expect(within(details()).getByLabelText("Time (Philippine time)")).toHaveValue("");
    expect(
      screen.getByText(
        'The applicant asked to reschedule: "Medical check-up that morning". The current time is cancelled and the new time is set at once; the applicant is notified.',
      ),
    ).toBeInTheDocument();
    await user.type(within(details()).getByLabelText("Date"), "2030-01-17");
    await user.type(within(details()).getByLabelText("Time (Philippine time)"), "14:30");
    await user.click(screen.getByRole("button", { name: "Approve with this time" }));
    const confirm = await screen.findByRole("dialog", { name: "Approve with the new time?" });
    expect(confirm).toHaveTextContent("Jan 17, 2030, 2:30 PM (Philippine time). The applicant is notified.");
    await user.click(within(confirm).getByRole("button", { name: "Approve with this time" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/interviews/i1/reschedule/approve", {
        scheduledAt: "2030-01-17T14:30:00+08:00",
        durationMinutes: 45,
        interviewerId: "hr1",
        linkMode: "manual",
        meetingLink: "https://zoom.us/j/123",
        reminders: [60],
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("New time set. The applicant was notified.");
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/interviews"));
  });

  it("Approve when no request waits: refused with a message, no form", async () => {
    renderAt(`/admin/interviews/${V}/i1/approve`);
    expect(await screen.findByText("This interview cannot be changed here now")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve with this time" })).not.toBeInTheDocument();
  });
});

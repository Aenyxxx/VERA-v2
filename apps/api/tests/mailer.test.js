// Decision 55 core: the Gmail SMTP mailer. Mocked transport: the payload, the footer always last (item 65: the saved
// one, else the default), never the client company ({client_name}, answer A2), and the nodemailer options from env.
import { describe, expect, it, vi } from "vitest";

vi.mock("nodemailer", () => ({ createTransport: vi.fn(() => ({ sendMail: vi.fn() })) }));

const { createTransport } = await import("nodemailer");
const { EMAIL_FOOTER, createMailer, missingSmtpKeys, renderEmail, smtpConfigured } = await import("../src/lib/mailer.js");

const TEMPLATE = { subject: "{title}", body: "Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}" };
const FIELDS = {
  title: "Application received",
  message: "Your application for Cashier was received. You are in line for document review.",
  firstName: "Ana",
  link: "https://vera.example/applicant",
};
const ENV = {
  SMTP_HOST: "smtp.gmail.com",
  SMTP_PORT: 465,
  SMTP_USER: "agency@gmail.com",
  SMTP_PASS: "app-password",
  MAIL_FROM: "VERA <agency@gmail.com>",
};

describe("renderEmail", () => {
  it("fills the merge fields and ends with the default footer when none is saved", () => {
    const { subject, text } = renderEmail(TEMPLATE, FIELDS);
    expect(subject).toBe("Application received");
    expect(text).toBe(
      "Hello Ana,\n\nYour application for Cashier was received. You are in line for document review.\n\n" +
        "See it in VERA: https://vera.example/applicant\n\n--\n" +
        "This is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.\n",
    );
    expect(text.trimEnd().endsWith(EMAIL_FOOTER)).toBe(true);
  });

  it("the footer is there even when a template has no text of its own", () => {
    const { text } = renderEmail({ subject: "{title}", body: " " }, FIELDS);
    expect(text).toContain("This is an automated message. Please do not reply to this email.");
    expect(text).toContain("Confiable Manpower Solutions Inc.");
  });

  it("greets without a name when the first name is unknown", () => {
    expect(renderEmail(TEMPLATE, { ...FIELDS, firstName: null }).text.startsWith("Hello,\n\n")).toBe(true);
  });

  it("fills in one pass: text inside a value is never treated as a merge field", () => {
    const { text } = renderEmail(TEMPLATE, { ...FIELDS, message: "Bring {link} and {title} as written." });
    expect(text).toContain("Bring {link} and {title} as written.");
  });

  // ---------------------------------------------------------------- decision 73: the whole email, detail placeholders
  it("fills the detail placeholders from `details` (subject and body), in the same one pass", () => {
    const { subject, text } = renderEmail(
      { subject: "Interview: {job_title}", body: "Hi {first_name}, {interview_time} with {interviewer}: {meeting_link}" },
      {
        ...FIELDS,
        details: { job_title: "Cashier", interview_time: "Dec 9, 2026, 9:00 AM (Philippine time)", interviewer: "Ana Reyes", meeting_link: "https://meet.google.com/x {link}" },
      },
    );
    expect(subject).toBe("Interview: Cashier");
    expect(text).toBe(
      "Hi Ana, Dec 9, 2026, 9:00 AM (Philippine time) with Ana Reyes: https://meet.google.com/x {link}\n\n--\n" +
        "This is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.\n",
    );
  });

  it("a missing value is left empty, never 'undefined' or 'null' (no details, a null detail, an unset field)", () => {
    const template = { subject: "{job_title}{title}", body: "[{document_name}] [{response_deadline}] [{message}] [{link}]" };
    const { subject, text } = renderEmail(template, { title: undefined, message: null, link: undefined, details: { document_name: null } });
    expect(subject).toBe("");
    expect(text.startsWith("[] [] [] []\n\n--\n")).toBe(true);
    expect(`${subject}${text}`).not.toMatch(/undefined|null/);
  });

  it("the default template is unchanged by details: the same text with or without them", () => {
    expect(renderEmail(TEMPLATE, { ...FIELDS, details: { job_title: "Cashier", interview_time: "x" } })).toEqual(renderEmail(TEMPLATE, FIELDS));
  });

  it("details can never replace the four fields, and a name outside the placeholder list is left as written", () => {
    const { text } = renderEmail({ subject: "{title}", body: "{title} {company} {client}" }, { ...FIELDS, details: { title: "X", company: "Y" } });
    expect(text.startsWith("Application received {company} {client}\n")).toBe(true);
  });

  it("refuses a template that names the client company ({client_name}, A2)", () => {
    expect(() => renderEmail({ subject: "{title}", body: "At {client_name}" }, FIELDS)).toThrow(/client company/);
    expect(() => renderEmail({ subject: "{client_name}", body: "x" }, FIELDS)).toThrow(/client company/);
  });

  // ---------------------------------------------------------------- item 65: the editable footer
  it("a saved footer replaces the default, exactly, after the same -- line", () => {
    const { subject, text } = renderEmail(TEMPLATE, FIELDS, "Confiable Manpower Solutions Inc.\nBulacan office");
    expect(subject).toBe("Application received");
    expect(text).toBe(
      "Hello Ana,\n\nYour application for Cashier was received. You are in line for document review.\n\n" +
        "See it in VERA: https://vera.example/applicant\n\n--\nConfiable Manpower Solutions Inc.\nBulacan office\n",
    );
  });

  it.each([null, undefined, "", "  \n ", 42])("a footer of %j (missing, blank, not text) → the default footer, exactly", (footer) => {
    expect(renderEmail(TEMPLATE, FIELDS, footer).text).toBe(renderEmail(TEMPLATE, FIELDS).text);
    expect(renderEmail(TEMPLATE, FIELDS, footer).text.endsWith(`\n\n--\n${EMAIL_FOOTER}\n`)).toBe(true);
  });

  it("a saved footer is trimmed and added as it is: never filled", () => {
    const { text } = renderEmail(TEMPLATE, FIELDS, "  Reply at {link} \n");
    expect(text.endsWith("\n\n--\nReply at {link}\n")).toBe(true);
  });

  it("refuses a footer that names the client company ({client_name}, rule 4)", () => {
    expect(() => renderEmail(TEMPLATE, FIELDS, "Sent for {client_name}")).toThrow(/client company/);
  });
});

describe("createMailer", () => {
  it("sends plain text from MAIL_FROM to the applicant (mocked transport)", async () => {
    const transport = { sendMail: vi.fn().mockResolvedValue({ messageId: "m1" }) };
    const mailer = createMailer(ENV, transport);
    const email = renderEmail(TEMPLATE, FIELDS);
    await mailer.send({ to: "ana@example.com", ...email });
    expect(transport.sendMail).toHaveBeenCalledOnce();
    const payload = transport.sendMail.mock.calls[0][0];
    expect(payload).toEqual({ from: "VERA <agency@gmail.com>", to: "ana@example.com", subject: "Application received", text: email.text });
    expect(payload.text).toContain(EMAIL_FOOTER);
    expect(payload).not.toHaveProperty("html");
    expect(JSON.stringify(payload)).not.toMatch(/client_name|kabayan|claygo/i);
  });

  it("decision 53: an icalEvent becomes the interview.ics invite part; the text and footer stay", async () => {
    const transport = { sendMail: vi.fn().mockResolvedValue({ messageId: "m2" }) };
    const email = renderEmail(TEMPLATE, FIELDS);
    const content = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR\r\n";
    await createMailer(ENV, transport).send({ to: "ana@example.com", ...email, icalEvent: { method: "REQUEST", content } });
    expect(transport.sendMail.mock.calls[0][0]).toEqual({
      from: "VERA <agency@gmail.com>",
      to: "ana@example.com",
      subject: "Application received",
      text: email.text,
      icalEvent: { method: "REQUEST", filename: "interview.ics", content },
    });
    expect(transport.sendMail.mock.calls[0][0].text).toContain(EMAIL_FOOTER);
  });

  it("builds the Gmail SMTP transport from env: 465 = implicit TLS, other ports STARTTLS", () => {
    createMailer(ENV);
    expect(createTransport).toHaveBeenLastCalledWith({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: "agency@gmail.com", pass: "app-password" },
      // item 87 (added to the exact object): every SMTP wait is bounded; the socket limit 30 s
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    createMailer({ ...ENV, SMTP_PORT: 587 });
    expect(createTransport.mock.lastCall[0]).toMatchObject({ port: 587, secure: false, socketTimeout: 30_000 });
  });
});

describe("smtpConfigured", () => {
  it("needs host, user, password and from; names what is missing", () => {
    expect(smtpConfigured(ENV)).toBe(true);
    expect(missingSmtpKeys({ ...ENV, SMTP_PASS: undefined, MAIL_FROM: "" })).toEqual(["SMTP_PASS", "MAIL_FROM"]);
    expect(smtpConfigured({ SMTP_PORT: 465 })).toBe(false);
  });
});

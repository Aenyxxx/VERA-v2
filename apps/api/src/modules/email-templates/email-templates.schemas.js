// Decision 55 remainder: the email template routes. zod checks the shape only; the template rules (length,
// placeholders, {message}, {client_name}) are @vera/shared emailTemplateErrors, applied by the service.
import { z } from "zod";

export const keyParams = z.object({ key: z.string().regex(/^[a-z_]{3,40}$/, "Unknown email template") });

export const templateBody = z.object({
  subject: z.string("Enter the subject.").max(1000, "Use at most 200 characters in the subject."),
  body: z.string("Enter the body.").max(20000, "Use at most 5000 characters in the body."),
});

// Item 65: the preview may carry a footer draft (the footer editor); without it the saved footer is used. The footer
// rules (plain text, 1–500, never {client_name}) are @vera/shared emailFooterErrors, applied by the service.
export const previewBody = templateBody.extend({
  footer: z.string("Enter the footer.").max(2000, "Use at most 500 characters in the footer.").optional(),
});

export const footerBody = z.object({
  footer: z.string("Enter the footer.").max(2000, "Use at most 500 characters in the footer."),
});

export const statusBody = z.object({ isActive: z.boolean("Choose on or off.") });

export const noBody = z.object({}).optional().default({});

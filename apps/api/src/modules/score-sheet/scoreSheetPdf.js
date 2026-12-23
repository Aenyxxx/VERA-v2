// Competency score sheet as a PDF (decision 56, p11): pdf-lib, A4, the standard Helvetica fonts. The same content as
// the page (score-sheet.service.js); built on request, never stored.
// - Every number is the stored one, printed with 2 decimals (A22); "Avg" is the 1-dp mean the service computed.
// - Every string goes through safeText: the standard fonts encode WinAnsi only, so "Peña" prints as it is and a
//   character outside WinAnsi prints "?" (e.g. "Nguyễn" → "Nguy?n"); a name never breaks the PDF.
// - The photo is drawn top-right with drawPhoto (an unreadable image is left out, decision 48).
// - A new page starts whenever the next block does not fit (up to 20 items per section and 30 jobs).
// - Item 92: safeText, wrap and drawPhoto moved here unchanged from the removed endorsement packet (packet.js);
//   appendResume puts the application's own resume after the sheet (the Download PDF file).
import { formatYearMonth } from "@vera/shared";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const A4 = [595.28, 841.89];
const MARGIN = 50;
const LINE = 1.35; // line height as a multiple of the font size
const TEXT = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.75, 0.75, 0.75);
const BOX = 14; // pt, one rating box
const BOX_GAP = 4;

const manilaDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });
const manilaTime = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });

/**
 * Text the standard PDF font cannot encode is replaced, character by character, with "?". pdf-lib's standard fonts
 * encode WinAnsi only: "Peña" stays as it is (ñ is in WinAnsi), "Nguyễn" becomes "Nguy?n".
 */
export function safeText(font, text) {
  return [...text]
    .map((ch) => {
      try {
        font.encodeText(ch);
        return ch;
      } catch {
        return "?";
      }
    })
    .join("");
}

/** Greedy word wrap to the page width. */
export function wrap(font, text, size, width) {
  const out = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      out.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

const PHOTO_BOX = 96; // pt (about 3.4 cm), top-right of the sheet

/** Decision 48: the photo drawn top-right, scaled into the box; an unreadable image is skipped (no photo, no error). */
export async function drawPhoto(doc, page, photo, { top, right }) {
  if (!photo) return null;
  let image;
  try {
    // A copy with its own ArrayBuffer: pdf-lib's JPEG reader ignores a Node Buffer's byteOffset in the shared pool.
    const bytes = new Uint8Array(photo.bytes);
    image = photo.type === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
  const { width, height } = image.scaleToFit(PHOTO_BOX, PHOTO_BOX);
  page.drawImage(image, { x: right - width, y: top - height, width, height });
  return top - height; // the lowest point of the photo
}

/** A stored score with 2 decimals (A22); "—" when there is none. */
export const formatScore = (value) => (value == null ? "—" : Number(value).toFixed(2));

/** "A. Communication and Interpersonal Skills (weight 30%)" */
export const sectionHeading = (section) => `${section.sectionCode}. ${section.sectionName} (weight ${section.weight}%)`;

/** "Avg 4.3 · 83.33%": the 1-dp mean of the ratings shown, then the STORED section score S. */
export const sectionSummary = (section) => `Avg ${section.average.toFixed(1)} · ${formatScore(section.score)}%`;

/** The applicant block as [label, value] pairs, in print order. */
export function applicantFacts(content) {
  const { applicant, interview } = content;
  const when = interview
    ? `${manilaDate.format(new Date(interview.scheduledAt))} · ${manilaTime.format(new Date(interview.scheduledAt))}`
    : "—";
  return [
    ["Applicant", applicant.fullName || "—"],
    ["Position applied", applicant.position],
    ["Client", applicant.client],
    ["Initial interview", content.reused ? `${when} (reused ratings)` : when],
    ["Interviewer", interview?.interviewerName || "—"],
    ["Mobile / Email", `${applicant.mobile || "—"} / ${applicant.email || "—"}`],
    ["Data version", content.version.label],
  ];
}

/** "Total experience: 6 yrs 9 mos (as of Dec 2026) · Matched skills: Cash handling, POS operation" */
export function experienceLine(content) {
  const { workExperience, matchedSkills } = content;
  return (
    `Total experience: ${workExperience.total} (as of ${formatYearMonth(workExperience.asOfMonth)}) · ` +
    `Matched skills: ${matchedSkills.length ? matchedSkills.join(", ") : "none"}`
  );
}

/** The three stored scores as [label, value]. */
export const scoreFacts = (scores) => [
  ["Matching score", formatScore(scores.matching)],
  ["Interview score (WSM)", formatScore(scores.interview)],
  ["Final score", formatScore(scores.final)],
];

/** A small page writer: a cursor `y` that moves down, a new page when a block does not fit. */
function createWriter(doc, fonts) {
  const writer = {
    page: doc.addPage(A4),
    y: A4[1] - MARGIN,
    width: A4[0] - MARGIN * 2,
    /** Starts a new page when `height` more points do not fit above the bottom margin. */
    ensure(height) {
      if (writer.y - height < MARGIN) {
        writer.page = doc.addPage(A4);
        writer.y = A4[1] - MARGIN;
      }
    },
    /** Wrapped text lines at x (no cursor move); returns the lines drawn. */
    lines(text, { x = MARGIN, size = 10, bold = false, color = TEXT, maxWidth = writer.width, top = writer.y }) {
      const font = bold ? fonts.bold : fonts.regular;
      const parts = wrap(font, safeText(font, String(text ?? "")), size, maxWidth);
      parts.forEach((part, index) => {
        writer.page.drawText(part, { x, y: top - size * LINE * (index + 1) + size * 0.3, size, font, color });
      });
      return parts.length;
    },
    /** One paragraph across the page; the cursor moves below it. */
    paragraph(text, options = {}) {
      const size = options.size ?? 10;
      const font = options.bold ? fonts.bold : fonts.regular;
      const count = wrap(font, safeText(font, String(text ?? "")), size, options.maxWidth ?? writer.width).length;
      writer.ensure(count * size * LINE);
      writer.lines(text, options);
      writer.y -= count * size * LINE + (options.gapAfter ?? 0);
    },
    /** One table row: each cell wrapped in its column; the row is as tall as its tallest cell. */
    row(cells, widths, { size = 9.5, bold = false, rule = true } = {}) {
      const font = bold ? fonts.bold : fonts.regular;
      const count = Math.max(...cells.map((cell, i) => wrap(font, safeText(font, String(cell ?? "")), size, widths[i] - 6).length));
      const height = count * size * LINE + 4;
      writer.ensure(height);
      let x = MARGIN;
      cells.forEach((cell, i) => {
        writer.lines(cell, { x, size, bold, maxWidth: widths[i] - 6, top: writer.y - 2 });
        x += widths[i];
      });
      writer.y -= height;
      if (rule) writer.page.drawLine({ start: { x: MARGIN, y: writer.y }, end: { x: MARGIN + writer.width, y: writer.y }, thickness: 0.5, color: RULE });
    },
    /** Text drawn right-aligned on the current line (no cursor move). */
    right(text, { size = 10, bold = false, top = writer.y } = {}) {
      const font = bold ? fonts.bold : fonts.regular;
      const safe = safeText(font, text);
      writer.page.drawText(safe, {
        x: MARGIN + writer.width - font.widthOfTextAtSize(safe, size),
        y: top - size * LINE + size * 0.3,
        size,
        font,
        color: TEXT,
      });
    },
  };
  return writer;
}

/** The 1–5 boxes of one item, right-aligned; the rated one filled. */
function drawBoxes(writer, fonts, rating, top) {
  const left = MARGIN + writer.width - (BOX * 5 + BOX_GAP * 4);
  for (let value = 1; value <= 5; value += 1) {
    const x = left + (value - 1) * (BOX + BOX_GAP);
    const chosen = value === rating;
    writer.page.drawRectangle({
      x,
      y: top - BOX,
      width: BOX,
      height: BOX,
      borderColor: chosen ? TEXT : RULE,
      borderWidth: 0.8,
      color: chosen ? TEXT : undefined,
    });
    const label = String(value);
    const font = chosen ? fonts.bold : fonts.regular;
    writer.page.drawText(label, {
      x: x + (BOX - font.widthOfTextAtSize(label, 8)) / 2,
      y: top - BOX + 4,
      size: 8,
      font,
      color: chosen ? rgb(1, 1, 1) : MUTED,
    });
  }
  return left;
}

/** A section: the heading with "Avg · S%" on the right, then each item numbered with its 1–5 boxes. */
function drawSection(writer, fonts, section) {
  writer.ensure(11 * LINE + BOX + 6); // the heading and at least one item together
  writer.y -= 6;
  const headingTop = writer.y;
  const summary = sectionSummary(section);
  const summaryWidth = fonts.bold.widthOfTextAtSize(summary, 10) + 12;
  writer.lines(sectionHeading(section), { size: 11, bold: true, maxWidth: writer.width - summaryWidth });
  writer.right(summary, { bold: true, top: headingTop });
  writer.y -= 11 * LINE + 2;

  section.items.forEach((item, index) => {
    const labelWidth = writer.width - (BOX * 5 + BOX_GAP * 4) - 30;
    const count = wrap(fonts.regular, safeText(fonts.regular, item.label), 10, labelWidth).length;
    const height = Math.max(count * 10 * LINE, BOX) + 3;
    writer.ensure(height);
    const top = writer.y - 2;
    writer.lines(String(index + 1), { size: 10, color: MUTED, top });
    writer.lines(item.label, { x: MARGIN + 18, size: 10, maxWidth: labelWidth, top });
    drawBoxes(writer, fonts, item.rating, top);
    writer.y -= height;
  });
}

/**
 * The PDF bytes of one score sheet.
 * @param {object} content score-sheet.service.js sheetContent
 * @param {{ bytes: Uint8Array|Buffer, type: "jpg"|"png" } | null} [photo]
 */
export async function buildScoreSheet(content, photo = null) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Competency score sheet ${content.sheetNumber}`);
  doc.setProducer("VERA");
  doc.setCreator("VERA");
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const writer = createWriter(doc, fonts);

  // Header, with the photo top-right (decision 48); the header text stays left of it.
  const photoBottom = await drawPhoto(doc, writer.page, photo, { top: writer.y, right: MARGIN + writer.width });
  const headerWidth = photoBottom === null ? writer.width : writer.width - 110;
  writer.paragraph(content.agencyName, { size: 10, bold: true, maxWidth: headerWidth });
  writer.paragraph(content.title, { size: 16, bold: true, maxWidth: headerWidth, gapAfter: 2 });
  writer.paragraph(`Sheet no. ${content.sheetNumber}`, { size: 10, maxWidth: headerWidth });
  writer.paragraph(`Printed ${manilaDate.format(new Date(content.printedAt))}`, { size: 10, color: MUTED, maxWidth: headerWidth });
  if (photoBottom !== null) writer.y = Math.min(writer.y, photoBottom);
  writer.y -= 10;

  // Applicant block: two label / value pairs per row; the data version line gets a row of its own.
  const facts = applicantFacts(content);
  const version = facts.pop();
  for (let i = 0; i < facts.length; i += 2) {
    const [a, b] = [facts[i], facts[i + 1] ?? ["", ""]];
    writer.row([a[0], a[1], b[0], b[1]], [92, 155, 92, writer.width - 339], { rule: false });
  }
  writer.row(version, [92, writer.width - 92], { rule: false });
  writer.y -= 6;

  // Work experience (the data version of the first interview, audit M8).
  writer.paragraph("Work experience", { size: 12, bold: true, gapAfter: 2 });
  const widths = [135, 120, 105, writer.width - 360];
  writer.row(["Company", "Position", "Period", "Reason for leaving"], widths, { bold: true });
  if (content.workExperience.jobs.length === 0) writer.row(["No jobs listed in this version.", "", "", ""], widths);
  for (const job of content.workExperience.jobs) {
    const reason = job.reason ? `${job.reason}${job.reasonDetail ? ` (${job.reasonDetail})` : ""}` : "—";
    writer.row([job.company || "—", job.position, job.period, reason], widths);
  }
  writer.y -= 4;
  writer.paragraph(experienceLine(content), { size: 9.5, gapAfter: 4 });
  if (content.reused) writer.paragraph(content.reused.note, { size: 9.5, color: MUTED, gapAfter: 4 });

  // The rated items by section (the wording they were rated under, decision 54).
  for (const section of content.sections) drawSection(writer, fonts, section);
  writer.y -= 6;

  // The stored scores (A22: 2 dp) and the signature lines stay on one page.
  writer.ensure(78); // the labels, the values, the gap and the signature lines (about 75 pt)
  const third = writer.width / 3;
  const scores = scoreFacts(content.scores);
  writer.row(scores.map(([label]) => label), [third, third, third], { size: 9, rule: false });
  writer.row(scores.map(([, value]) => value), [third, third, third], { size: 14, bold: true });
  writer.y -= 24;

  // Signature lines.
  const signWidths = [250, 150];
  let x = MARGIN;
  for (const [index, label] of content.signatures.entries()) {
    writer.page.drawLine({ start: { x, y: writer.y }, end: { x: x + signWidths[index] - 20, y: writer.y }, thickness: 0.8, color: TEXT });
    writer.lines(label, { x, size: 9, color: MUTED, top: writer.y - 2 });
    x += signWidths[index];
  }

  return doc.save({ useObjectStreams: false }); // plain page objects: any PDF reader, and check-p2 can count pages
}

/**
 * Item 92: the Download PDF = the sheet, then the application's own resume.
 * - PDF: every page, each at its own size (a Letter page stays Letter after the A4 sheet).
 * - JPG / PNG: one A4 page with the image fitted inside the margins, placed as stored (pdf-lib does not read EXIF
 *   rotation, so a sideways phone photo stays sideways: a known limit).
 * - An encrypted (password-protected) PDF is never copied (its pages can come out blank or garbled), and a file pdf-lib
 *   cannot read adds nothing: the sheet's own bytes come back unchanged with the reason, so the file never holds part
 *   of a resume.
 * @param {Uint8Array} sheetBytes buildScoreSheet's bytes
 * @param {{ bytes: Uint8Array|Buffer, type: "pdf"|"jpg"|"png" }} resume
 * @returns {Promise<{ bytes: Uint8Array, added: boolean, reason?: "encrypted"|"unreadable", errorClass?: string|null }>}
 */
export async function appendResume(sheetBytes, resume) {
  const notAdded = (reason, errorClass = null) => ({ bytes: sheetBytes, added: false, reason, errorClass });
  try {
    const doc = await PDFDocument.load(sheetBytes);
    const bytes = new Uint8Array(resume.bytes); // a copy with its own ArrayBuffer (see drawPhoto)
    if (resume.type === "pdf") {
      // ignoreEncryption only so the flag can be read; an encrypted file's pages are never copied.
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      if (pdf.isEncrypted) return notAdded("encrypted");
      const pages = await doc.copyPages(pdf, pdf.getPageIndices());
      if (pages.length === 0) return notAdded("unreadable");
      for (const page of pages) doc.addPage(page);
    } else if (resume.type === "jpg" || resume.type === "png") {
      const image = resume.type === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const page = doc.addPage(A4);
      const { width, height } = image.scaleToFit(A4[0] - MARGIN * 2, A4[1] - MARGIN * 2);
      page.drawImage(image, { x: (A4[0] - width) / 2, y: A4[1] - MARGIN - height, width, height });
    } else {
      return notAdded("unreadable");
    }
    return { bytes: await doc.save({ useObjectStreams: false }), added: true };
  } catch (error) {
    // The class only (pdf-lib's PNG reader throws a plain string: its type is logged, never its text).
    return notAdded("unreadable", error !== null && typeof error === "object" ? (error.constructor?.name ?? "Object") : typeof error);
  }
}

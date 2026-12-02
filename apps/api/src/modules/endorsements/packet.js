// Endorsement packet (decision 21, Oct 17, 2026): ONE PDF per endorsed applicant = a cover page with the applicant's
// competency evaluation, followed by the application's own resume (the file that was matched and verified).
// - Interview score: the endorsed application's OWN final_evaluation (a rematch application shows the score
//   re-weighted for that vacancy, e.g. Store Crew 83.33).
// - The 15 ratings and the "Agency interview date": the ratings source (the original interview, WSM-03).
// - Oct 19 change 4: the client must not see how scores are computed. The cover is ONLY the header (agency, applicant,
//   position, agency interview date), the 15 ratings with item names under their section headings, and the interview
//   score. Never on the cover: section scores, section weights, the formula, the rating legend, matching score, final
//   score, rank, status, history, notes, other applicants, company.
// - Decision 48 (A16): the applicant's profile photo top-right of the cover when there is one (none = no photo).
// Built on request and never stored. Section and item names come from the Competency Profile rubric (listRubric).
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

import { conflict } from "../../lib/errors.js";

const manilaDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });
const score = (value) => Number(value).toFixed(2);

/** "Dela Cruz" → "Dela-Cruz", "Peña" → "Pena"; only A–Z, a–z, 0–9 and "-" stay. */
function filePart(text) {
  const plain = String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9-]/g, "");
  return plain || "Applicant";
}

/** <LastName>_<FirstName>_<JobTitle>_Endorsement.pdf (decision 21). */
export function packetFileName({ lastName, firstName, jobTitle }) {
  return `${filePart(lastName)}_${filePart(firstName)}_${filePart(jobTitle)}_Endorsement.pdf`;
}

/**
 * What the cover says, from the stored rows (no score is recomputed).
 * @param {object} row findPacketData: names, jobTitle, interviewScore, interviewDate
 * @param {{ sectionCode: string, sectionName: string, items: { competencyId: string, competencyName: string }[] }[]} rubric
 * @param {{ competencyId: string, rating: number }[]} ratings the ratings source's 15 ratings
 */
export function packetContent(row, rubric, ratings) {
  const ratingOf = new Map(ratings.map((r) => [r.competencyId, Number(r.rating)]));
  const sections = rubric.map((section) => {
    const items = section.items.map((item) => ({ name: item.competencyName, rating: ratingOf.get(item.competencyId) }));
    if (items.some((item) => !item.rating)) throw conflict("The evaluation does not have all Competency Profile ratings.");
    return { sectionCode: section.sectionCode, sectionName: section.sectionName, items };
  });
  return {
    fullName: [row.firstName, row.middleName, row.lastName, row.suffix].filter(Boolean).join(" "),
    jobTitle: row.jobTitle,
    interviewDate: row.interviewDate,
    interviewScore: Number(row.interviewScore),
    sections,
  };
}

/**
 * The cover as lines of text (pure, unit-tested). Each line: { text, bold?, size?, indent?, right? (rating column) }.
 * @param {ReturnType<typeof packetContent>} content
 */
export function coverLines(content) {
  const lines = [
    { text: "Confiable Manpower Solutions Inc. · VERA", size: 10 },
    { text: "ENDORSEMENT PACKET — Competency Evaluation", bold: true, size: 16, gapAfter: 6 },
    { text: `Applicant: ${content.fullName}`, bold: true },
    { text: `Position: ${content.jobTitle}` },
    { text: `Agency interview date: ${content.interviewDate ? manilaDate.format(new Date(content.interviewDate)) : "—"}`, gapAfter: 6 },
  ];
  for (const section of content.sections) {
    lines.push({ text: `${section.sectionCode}. ${section.sectionName}`, bold: true, gapBefore: 4 });
    for (const item of section.items) lines.push({ text: item.name, indent: 14, right: String(item.rating) });
  }
  lines.push({ text: `Interview score: ${score(content.interviewScore)} / 100`, bold: true, size: 13, gapBefore: 8 });
  return lines;
}

/** Text the standard PDF font cannot encode is replaced, character by character, with "?". */
function safeText(font, text) {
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
function wrap(font, text, size, width) {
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

const PHOTO_BOX = 96; // pt (about 3.4 cm), top-right of the cover

/** Decision 48: the photo drawn top-right, scaled into the box; an unreadable image is skipped (no photo, no error). */
async function drawPhoto(doc, page, photo, { top, right }) {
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

/**
 * The packet bytes: an A4 cover (with the applicant's photo top-right when there is one, decision 48), then every page
 * of the resume PDF.
 * @param {ReturnType<typeof packetContent>} content
 * @param {Uint8Array|Buffer} resumeBytes the application's own resume (original file)
 * @param {{ bytes: Uint8Array|Buffer, type: "jpg"|"png" } | null} [photo]
 */
export async function buildPacket(content, resumeBytes, photo = null) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Endorsement packet - ${content.fullName}`);
  doc.setProducer("VERA");
  doc.setCreator("VERA");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]); // A4
  const margin = 50;
  const width = page.getWidth() - margin * 2;
  let y = page.getHeight() - margin;
  const photoBottom = await drawPhoto(doc, page, photo, { top: y, right: margin + width });

  for (const line of coverLines(content)) {
    const font = line.bold ? bold : regular;
    const size = line.size ?? 11;
    const indent = line.indent ?? 0;
    y -= line.gapBefore ?? 0;
    // Lines that start beside the photo wrap before it.
    const besidePhoto = photoBottom !== null && y - size * 1.4 > photoBottom - size;
    const lineWidth = width - indent - (line.right ? 40 : 0) - (besidePhoto ? PHOTO_BOX + 12 : 0);
    const parts = wrap(font, safeText(font, line.text), size, lineWidth);
    parts.forEach((part, index) => {
      y -= size * 1.4;
      page.drawText(part, { x: margin + indent, y, size, font, color: rgb(0.1, 0.1, 0.1) });
      if (line.right && index === 0) {
        page.drawText(line.right, { x: margin + width - 10, y, size, font: bold, color: rgb(0.1, 0.1, 0.1) });
      }
    });
    y -= line.gapAfter ?? 0;
  }

  try {
    const resume = await PDFDocument.load(resumeBytes, { ignoreEncryption: true });
    const pages = await doc.copyPages(resume, resume.getPageIndices());
    for (const resumePage of pages) doc.addPage(resumePage);
  } catch {
    throw conflict("The resume file could not be added. Download it from Resume Screening.");
  }
  return doc.save({ useObjectStreams: false }); // plain page objects: any PDF reader, and check-p2 can count pages
}

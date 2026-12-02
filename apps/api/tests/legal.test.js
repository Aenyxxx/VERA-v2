// Decisions 42 / 49: each legal text carries the sha-256 of its canonical text; consent_record stores version + hash,
// so a text change without a new hash (and version) must fail here.
import { createHash } from "node:crypto";

import { DECLARATION, legalText, PRIVACY_NOTICE, TERMS } from "@vera/shared";
import { describe, expect, it } from "vitest";

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

describe("legal texts (decisions 42, 49)", () => {
  it.each([
    ["Data Privacy Notice", PRIVACY_NOTICE],
    ["Terms and Conditions", TERMS],
    ["Declaration", DECLARATION],
  ])("%s: the stored hash is the sha-256 of its text, version 1.0", (_name, doc) => {
    expect(doc.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(doc.hash).toBe(sha256(legalText(doc)));
    expect(doc.version).toBe("1.0");
  });

  it("the privacy notice is the p1 text (5 sections) and no text names a client company", () => {
    expect(PRIVACY_NOTICE.sections.map((s) => s.title)).toEqual([
      "1. Information we collect",
      "2. How we use it",
      "3. Who can see it",
      "4. How long we keep it",
      "5. Your rights",
    ]);
    for (const doc of [PRIVACY_NOTICE, TERMS, DECLARATION]) expect(legalText(doc)).not.toMatch(/kabayan|claygo/i);
    expect(DECLARATION.text).toMatch(/^I hereby declare that all the information I have provided is true, complete and correct/);
  });
});

// Decision 44: the fields the Review extracted details page edits on the applicant row.

/** Education and contact number (the rest of the profile card is edited on My Profile). */
export async function updateExtractedFields(client, applicantId, { educationLevel, contactNumber }) {
  await client.query(
    `update public.applicant set education_level = $2, contact_number = $3 where applicant_id = $1`,
    [applicantId, educationLevel, contactNumber],
  );
}

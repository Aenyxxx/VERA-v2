-- =============================================================================
-- VERA v2 — resume formats and OCR confidence (decision 43; part of the planned #19d; approved by the owner on Dec 3, 2026)
--   A resume may be PDF, DOCX, JPG or PNG. resume_extraction.extraction_source = how the text was read (pdf_text = the
--   PDF's own text layer, unchanged for every resume before 43; docx; ocr = Tesseract on an image or a scanned PDF);
--   resume_extraction.ocr_confidence = { meanConfidence, lowConfidenceWords[] } for OCR only. The resumes bucket
--   accepts the 4 types (documents stays PDF only). resume.mime_type (existing) is now written by the API.
-- Idempotent. Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

alter table public.resume_extraction
  add column if not exists extraction_source text not null default 'pdf_text',
  add column if not exists ocr_confidence    jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'resume_extraction_source_check') then
    alter table public.resume_extraction add constraint resume_extraction_source_check
      check (extraction_source in ('pdf_text', 'docx', 'ocr'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'resume_extraction_ocr_check') then
    alter table public.resume_extraction add constraint resume_extraction_ocr_check
      check (ocr_confidence is null or (extraction_source = 'ocr' and jsonb_typeof(ocr_confidence) = 'object'));
  end if;
end $$;

update storage.buckets
   set allowed_mime_types = array[
         'application/pdf',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'image/jpeg',
         'image/png']
 where id = 'resumes';

comment on column public.resume_extraction.extraction_source is
  'Decision 43: pdf_text (text layer; every resume before 43), docx, or ocr (Tesseract on an image or a scanned PDF).';
comment on column public.resume_extraction.ocr_confidence is
  'Decision 43: OCR only: { meanConfidence, lowConfidenceWords: [{ text, confidence, page, line }] } (low = conf < 60).';

commit;

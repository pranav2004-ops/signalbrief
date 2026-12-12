---
description: Procedure for classifying regulatory documents (draft, consultation, final, amendment, corrigendum, withdrawn), extracting exact page/clause citations, validating applicability, and calculating deadlines deterministically.
---

# Regulatory Analysis Skill

Use this procedure whenever a regulatory notice, standard, circular, or PDF is inspected or queried.

## 1. Document Status First
- Classify strictly using the document body into: `draft`, `consultation`, `final_notification`, `standard`, `amendment`, `corrigendum`, `circular`, `guideline`, `press_release`, `explanatory_note`, `withdrawn_superseded`, or `unknown`.
- **Never** trust a sensationalised news headline calling a draft "final". Always check the document's own status header.

## 2. Deterministic Deadline Rules
- Use `analyse_regulation` or deterministic date calculation — never guess dates.
- Relative deadlines ("within 30 calendar days of publication", "within 15 working days") MUST be anchored to the document's own `publication_date` / issue date, **never** the ingestion/upload date.
- Explicitly state:
  - Raw deadline wording from the notice
  - Reference date used
  - Calendar vs working day assumption
  - If reference date or counting rule is missing, state: `"Deadline unclear — verify the original notice."`

## 3. Page-Level & Clause Evidence
- Cite exact `page_number`, `section_heading`, clause identifier (e.g., `Page 22, Clause 14.3`), and short verbatim excerpt.
- If extraction used OCR or had unreadable pages, explicitly state extraction limitations and never give legal advice.

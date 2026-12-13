---
description: Use for any regulation, standard, circular, gazette notice or regulatory PDF, and any question about a clause, applicability or deadline. Not for market or price news that only mentions a regulator.
---

# Regulatory analysis

## Steps
1. Call `analyse_regulation` (with `articleId` for one document, without it to list stored items).
2. Take status from the document itself, never from a headline: `draft`, `consultation`, `final_notification`, `standard`, `amendment`, `corrigendum`, `circular`, `guideline`, `press_release`, `explanatory_note`, `withdrawn_superseded` or `unknown`.
3. Quote a short excerpt with page and clause from `relevantSections`. Never cite a page the tool did not return.
4. Check scope and exemptions against the company's products. If unclear, say so.
5. Deadline: give raw wording, reference date and counting rule. Count from publication or issue date, never the fetch date. If either is missing, say "Deadline unclear — verify the original notice."
6. Give days remaining from today, or say the deadline has passed.
7. Disclose unreadable or OCR pages from `extractionLimitations`.

## Output
Status, deadline (with days left), who it applies to, clause and page, what to check. State that this is not legal advice.

## Example
"Draft, not law. Comments close 30 days after 1 March (31 March), 12 days left. Page 7, clause 4.2. Ask compliance whether our pack is in scope."

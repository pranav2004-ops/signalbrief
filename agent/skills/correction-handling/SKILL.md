---
description: Procedure for handling corrections, retractions, superseded claims, immutable story timelines, briefing amendments, and correction alerts without erasing history.
---

# Correction Handling Skill

Use this procedure when a correction, clarification, corrigendum, or retraction arrives for an existing story.

## 1. Immutable History Rule
- **Never delete or overwrite historical claims or prior briefings.**
- Link the new revised claim to the prior claim via `supersedes_claim_id` and mark the prior claim `superseded` (or `retracted`).
- Preserve the prior briefing version with an explicit amendment notice (`"Correction received after this briefing"`), and generate an updated briefing showing **Old Value vs New Value** side by side.

## 2. Applicability & Condition Preservation
- Preserve narrowing conditions introduced by a correction (e.g., `3% increase applies ONLY to orders below 1 MWh`, not across all contracts).
- Note remaining unknowns (e.g., direct written confirmation from the supplier account desk still pending).

## 3. Conflicting or Inaccessible Corrections
- If a correcting source is paywalled/inaccessible, mark the story `Disputed` / `needs_review` without guessing the revised text.
- If a correction conflicts with another primary source, flag `Disputed` and escalate for review.

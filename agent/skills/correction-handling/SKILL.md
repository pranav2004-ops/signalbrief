---
description: Use when an article corrects, retracts or revises an earlier report, or when a new figure appears to replace one already in a briefing.
---

# Correction handling

A wrong link between a correction and a claim is worse than no link, because it rewrites a fact the reader relies on.

## Procedure
1. Find the earlier claim (`get_story_timeline`, `get_claim_evidence`).
2. Apply a correction only if it matches on company, product and measure, and it either names the old value or says which report it replaces. A shared company name or a shared digit is not enough: 13% is not 3%, and one chemistry is not another.
3. If any of these is uncertain, treat it as a new claim or mark it for review. Say which part did not match.
4. When it matches, use `track_correction`. Keep the old claim as superseded and keep the old briefing.
5. Carry every new condition (volume, region, date) with the new figure.
6. Report: what was said before, what it is now, who corrected it, what is still unconfirmed, and what the reader may need to retract.

## Edge cases
- The correcting text is paywalled or unreadable: mark the story Disputed and do not guess the new figure.
- A weaker source "corrects" a primary one: keep both and mark Disputed.

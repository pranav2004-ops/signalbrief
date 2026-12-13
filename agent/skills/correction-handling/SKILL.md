---
description: Use when an article corrects, retracts or revises an earlier report, or a new figure appears to replace one already in a briefing. Not for a first report or a figure about a different product.
---

# Correction handling

A wrong link is worse than no link, because it rewrites a fact the reader relies on.

## Steps
1. Read the earlier story with `get_story_timeline` and `get_claim_evidence`.
2. Check whether the timeline already lists this correction. If it does, report it and do not apply it again.
3. Match on company, product AND measure. The text must also name the old value or say which report it replaces. A shared company name or digit is not enough (13% is not 3%, and one chemistry is not another).
4. If any part is uncertain, do not call `track_correction`. Say which part did not match and ask for review.
5. If all match, call `track_correction`. It keeps the old claim as superseded and keeps old briefings.
6. Carry every new condition (volume, region, date) with the new figure.

## Output
Was / Now / Who corrected it / Still unconfirmed / What the reader may need to retract.

## Edge cases
- Correcting text is paywalled or unreadable: use type `inaccessible_source` and do not guess the new figure.
- A weaker source "corrects" a primary one: use type `conflicting_primary` and keep both.
- Full withdrawal: use type `retraction`.

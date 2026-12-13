---
description: Use before calling any claim true, confirmed, rumoured or disputed, and when two or more articles seem to report the same thing. Not for scoring business importance.
---

# Evidence verification

Readers forward these findings to their CEO, so a claim must never sound stronger than its source.

## Steps
1. Get stored claims and quotes with `get_claim_evidence`, then the grade with `verify_claims` if that tool is available.
2. Check each claim against its quote. Company, product, figure and condition must all appear in the quote or article. If one is missing, report an extraction problem and do not repeat the claim.
3. Trace where each article's information began. A shared unnamed source, press release or wire story counts as ONE source, however many outlets carry it.
4. Compare headline and body. "Confirms" over "sources say" is an overstatement; say so.
5. Keep different figures separate, each with product, scope and date. A figure for another product is a different claim, not a conflict.
6. Give one label and its reason.

## Labels
| Label | Use when |
| --- | --- |
| High | A primary official source, or two independent named sources |
| Moderate | One named, accountable source with specifics |
| Low | An interested party's own claim with no outside test, or a few informal observations |
| Unverified | Anonymous or speculative, nothing independent |
| Disputed | Independent or authoritative sources disagree on the same fact |

The label from `verify_claims` is the stored one. If you disagree, say why; do not silently replace it.

## Output
Claim, label, number of independent sources, what would change the label.

## Example
Three sites say "Acme to close its Pune line", all citing one unnamed supplier.
"Unverified. Three articles, one anonymous source. A statement from Acme or a second independent account would change this."

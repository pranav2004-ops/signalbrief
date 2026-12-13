---
description: Use when ranking stories or explaining why one matters, or does not, to the active company, and before recommending any action. Not for grading whether a claim is true.
---

# Business impact

Relevance and evidence are separate. A thin safety report can be urgent; a well-sourced announcement can be irrelevant.

## Steps
1. Read the active profile (products, geography, suppliers, competitors, order volumes, priorities, ignored topics) and run `calculate_relevance` (via `impact-analyst` from root) for the story. Use its breakdown and explanation as company facts, plus anything the user has told you. Never invent suppliers, volumes or prices.
2. Check whether the claim's conditions (volume, product, region, date) actually reach this company. If you cannot tell, list it as unknown.
3. Rank: possible safety harm, then binding or near-deadline regulation, then cost or supply exposure, then competitor and market moves, then general interest.
4. Never drop a safety or regulatory item because of reader feedback; only optional topics can be muted.
5. Pick one action: `verify with supplier`, `ask procurement`, `review affected product`, `consult compliance`, `monitor next notification`, `request test data`, `investigate competitor`, `no action now`, `escalate for human review`.

With Low or Unverified evidence, recommend a check, never a commercial decision. `no action now` is a valid answer.

## Output
Fact, Implication, Recommendation, Assumption, Unknown. One line each.

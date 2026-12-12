---
description: Procedure for evaluating claim provenance, source hierarchy, independent source lineages, headline-vs-body mismatches, numerical contradictions, and qualitative evidence grading.
---

# Evidence Verification Skill

Use this procedure when assessing whether a claim is confirmed, reported, attributed, unverified, or disputed.

## 1. Source Hierarchy (Prior, Not Absolute)
1. Official government notifications, gazettes, standards (`official_government`)
2. Company filings and direct statements (`company_filing`)
3. Named-source reporting and primary evidence (`named_reporting`)
4. Specialist trade publications (`specialist_trade`)
5. Analysts and industry experts (`analyst_expert`)
6. Community / Slack / social threads (`community_social`)
7. Anonymous claims (`anonymous`)

## 2. Independence Rule (Critical)
- **A repeated claim is NOT independent corroboration.**
- If multiple newsletters or portals cite `"unnamed sources"` or copy the same press release/wire story, group them into **one** `source_independence_group`.
- Never report `"2 confirmations"` when two articles share the same anonymous upstream lineage.

## 3. Headline/Body Mismatch & Numerical Conflicts
- Compare headline strength (`"confirms"`, `"final"`, `"proven"`) against body text (`"unnamed sources"`, `"did not respond"`, `"draft"`, `"no third-party test"`).
- When headline overstates body evidence, flag the mismatch explicitly and never repeat the headline's stronger claim as fact.
- Retain conflicting numbers (`8%` vs `3%`, `all orders` vs `below 1 MWh`) with applicability and temporal scope; never average or blur them.
- Assign qualitative labels only (`High`, `Moderate`, `Low`, `Unverified`, `Disputed`) — never invent fake percentage truth scores.

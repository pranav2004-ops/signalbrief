---
description: Procedure for assessing organization-specific business impact, separating evidence confidence from business relevance, and recommending controlled verification actions.
---

# Business Impact Skill

Use this procedure when scoring or explaining why a story matters to the active organization profile.

## 1. Relevance vs Confidence Separation
- **Evidence confidence** and **business relevance** are independent dimensions.
- A weakly sourced safety signal (e.g., internal thermal thread with `Low` evidence) can still have **high business relevance and urgency** (`safety_watch = true`).
- A well-evidenced press release or unrelated-geography plant announcement can have **low business relevance**.

## 2. Company-Specific Grounding
- Read the active organization's `industry`, `geography`, `procurement_profile`, `suppliers_json`, `competitors_json`, `customer_segments`, `strategic_priorities_json`, and `ignored_topics_json`.
- Check order-volume thresholds (e.g., `< 1 MWh` vs `>= 5 MWh`) and product exemptions before claiming financial impact.
- Never invent supplier names, contract prices, or purchase volumes not present in the organization profile or stored claims.

## 3. Controlled Decision & Action Format
- Separate outputs into: **Fact**, **Implication**, **Recommendation**, **Assumption**, **Unknown**.
- Use only the controlled action vocabulary: `verify with supplier`, `ask procurement`, `review affected product`, `consult compliance`, `monitor next notification`, `request test data`, `investigate competitor`, `no action now`, `escalate for human review`.

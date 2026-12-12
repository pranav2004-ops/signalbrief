---
description: Domain knowledge for EV battery-pack intelligence, chemistry taxonomy (LFP/NMC/solid-state), cell procurement tiers, Indian BIS/AIS-156/AIS-038 regulatory ecosystem, and lab-vs-commercial readiness evaluation.
---

# EV Battery Intelligence Skill

Use this procedure when analysing EV battery, cell supply, safety, or Indian regulatory stories (and adapt dynamically when the active organization profile is in another sector).

## 1. Chemistry & Commercial Readiness
- **LFP (Lithium Iron Phosphate)** vs **NMC (Nickel Manganese Cobalt)**: Distinguish prismatic vs cylindrical form factors, energy density vs cycle life, and thermal runaway onset temperatures.
- **Lab Breakthroughs vs Commercial Production**: When evaluating announcements (e.g., solid-state 2x range claims), require:
  1. Independent third-party test data (e.g., ARAI, NABL, UL)
  2. Commercial SOP timeline and pilot line capacity
  3. Unit cost (`$/kWh`) and cycle-life / thermal performance at Indian ambient temperatures (`40–45°C`).
  Without these, label as a `company_claim` with `Low` evidence confidence.

## 2. Procurement & Order-Tier Mechanics
- Check order-volume thresholds (`< 1 MWh` spot/pilot batches vs `>= 1 MWh` or `>= 5 MWh` indexed OEM contracts) against the active company's `procurement_profile`.
- Separate raw input signals (lithium carbonate, cathode precursor, graphite) from finished cell pricing notices.

## 3. Indian Regulatory Ecosystem
- Key standards and bodies: **BIS** (`IS 17855`), **ARAI / MoRTH** (`AIS-156`, `AIS-038` Phase 2/amendments), **Ministry of Heavy Industries**, **Ministry of Power**, **NITI Aayog**, **CPCB** (Battery Waste Management).
- Never assume an older draft or consultation is final law. Always verify `document_status`, `publication_date`, vehicle categories (`L1`/`L2` 2W, `L5` 3W, `< 15 kWh`), and exemptions (e.g., stationary storage `> 50 kWh`).

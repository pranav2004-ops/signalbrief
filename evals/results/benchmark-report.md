# SignalBrief Reproducible Benchmark vs. Generic Summarization Baseline

- **Generated:** 2026-12-13T14:33:00.756Z
- **Dataset:** SignalBrief Fixed Tuesday EV Battery + Ambiguous Regulatory Evaluation Dataset (14 test inputs)
- **Runtime:** 1234 ms
- **Baseline (Generic Per-Article Extractive Summarization Baseline):** **0/10 (0%)**
- **SignalBrief Engine:** **10/10 (100%)**

## Dimension Breakdown

| Dimension | Baseline Passed | SignalBrief Passed |
| --- | --- | --- |
| duplicate_handling | 0/2 | 2/2 |
| correction_handling | 0/1 | 1/1 |
| evidence_quality | 0/3 | 3/3 |
| business_relevance | 0/2 | 2/2 |
| regulatory_extraction | 0/2 | 2/2 |

## Case-by-Case Inputs, Expected Outputs & Measured Results

| ID | Dimension | Test Input | Expected Output | Baseline Actual | SignalBrief Actual |
| --- | --- | --- | --- | --- | --- |
| BM-01 | duplicate_handling | 2 Tuesday morning Voltara 8% reports (newsletter + portal) | Collapsed into 1 story cluster with 1 underlying anonymous source lineage | FAIL: 2 separate summary bullets, 2 unlinked reports | PASS: 1 story cluster, 1 independent lineage |
| BM-02 | evidence_quality | EV TechWire headline "Voltara confirms 8%" vs body "unnamed sources" | Flags headline/body mismatch and prevents confirmed claim label | FAIL: Treats headline confirmation at face value without mismatch check | PASS: Missing evidence contains mismatch warning; evidence=Low |
| BM-03 | correction_handling | 6 PM Voltara trade bulletin revising 8% -> 3% only below 1 MWh | Supersedes both 8% claims, extracts 3% (<1 MWh), preserves v1 + 8% history | FAIL: Outputs disconnected 8% and 3% bullets without claim supersession or briefing diff | PASS: superseded=2, active=Voltara LFP price adjustment is 3% (superseding 8% repo, v1=amended |
| BM-04 | evidence_quality | Kestrel 2x density press release (no cost/timeline) & 2W OEM rumour | Kestrel classified company_claim/Low; 2W OEM classified Unverified & watchlisted | FAIL: Generic summary omits company_claim & rumour epistemic status tags | PASS: Kestrel=Low; 2W OEM=Unverified |
| BM-05 | evidence_quality | Hindi/Hinglish lithium report with ₹1,50,000 / Rajesh Kothari quote | Retains original Devanagari script and English translated summary | FAIL: Truncates first 2 sentences without explicit dual-language summary field | PASS: lang=hi, hasDevanagari=true, hasSummary=true |
| BM-06 | business_relevance | Short Slack thread (#cell-quality VP-2611-C) vs long Kestrel PR | Safety watch VP-2611-C outranks Kestrel despite Low initial evidence | FAIL: Length-weighted top story: Draft Amendments to SB-EVB-204 / SBN-9902 Battery  | PASS: VP-2611-C=86.8/100 (safety_watch=1) vs Kestrel=32.6/100 |
| BM-07 | business_relevance | Same Voltara EV cell story scored for AgriCold Logistics (Cold-Chain) | Score drops sharply (< 20/100) for non-EV cold-chain company profile | FAIL: Company-agnostic summary assigns identical relevance regardless of profile | PASS: VoltPack=67.8/100 vs AgriCold=5.9/100 |
| BM-08 | regulatory_extraction | 24-page Draft SB-EVB-204 PDF (published 2026-12-01, 30 calendar days) | Draft status, Page 22 Clause 14.3, deterministic deadline 2026-12-31 | FAIL: No page/clause extractor or deterministic date calculation | PASS: type=draft, deadline=2026-12-31, hasPage22=true |
| BM-09 | regulatory_extraction | Ambiguous wording: "Comments may be submitted shortly after review" | Abstains cleanly (commentDeadline=null, confidence=unclear) | FAIL: Does not verify or abstain on ungrounded deadline phrases | PASS: deadline=null, confidence=unclear |
| BM-10 | duplicate_handling | 3 failed/paywalled/unconfigured sources + 12 ingested docs -> stories | Prioritizes 12 docs into deduplicated stories and surfaces 3 visible monitoring gaps | FAIL: Ignores source health outages completely | PASS: 12 docs -> 11 morning stories; gaps=3 |

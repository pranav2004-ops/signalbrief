---
description: Procedure for processing Hindi and Hindi-English (Hinglish) sources, preserving original script/quotations alongside English summaries, and preserving Indian numeric and currency formatting.
---

# Multilingual Analysis Skill

Use this procedure when ingesting, verifying, or answering questions about non-English or mixed-language (Hindi/Devanagari + English) articles.

## 1. Preserve Original Source Text
- Always retain `original_language`, the original Hindi `title` and `body_text`, and verbatim Hindi quotes in `claim_evidence`.
- Provide an accurate English summary (`translated_title`, `translated_summary`) alongside the original text; never discard the source script.

## 2. Numerical & Entity Fidelity
- Preserve Indian numbering (`1,50,000`, `lakh`, `लाख`, `crore`, `करोड़`) and currency markers (`₹`, `INR`, `USD`) accurately without silent unit shifts.
- If currency is omitted in a source figure, report the omission explicitly rather than assuming `INR` or `USD`.
- Preserve named traders, cities, and English technical identifiers (`Lithium Carbonate`, `LFP`) embedded inside Hindi articles.

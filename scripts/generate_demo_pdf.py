"""
Generates the 24-page illustrative fictional SB-REG-27 / SB-EVB-204 draft consultation PDF
for SignalBrief's Tuesday demo dataset (Page 22 contains Clause 14.3).
"""
import os
import fitz  # PyMuPDF

OUT_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "data",
    "demo",
    "bis-draft-battery-safety-amendment-2026.pdf",
)

def build_demo_pdf():
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    doc = fitz.open()

    for page_num in range(1, 25):
        page = doc.new_page(width=595, height=842)
        if page_num == 1:
            text = (
                "ILLUSTRATIVE FICTIONAL DEMO DOCUMENT - NOT AN OFFICIAL GOVERNMENT PUBLICATION\n\n"
                "SIGNALBRIEF ILLUSTRATIVE STANDARDS AUTHORITY (FICTIONAL DEMO)\n"
                "Document No: SB-REG-27/2026-DRAFT\n"
                "Status: DRAFT FOR PUBLIC CONSULTATION\n"
                "Publication Date: 2026-12-01\n\n"
                "Title: Draft Amendments to SB-EVB-204 / SBN-9902 Traction Battery Pack\n"
                "Thermal Propagation and Cell Traceability Requirements.\n\n"
                "Notice: Comments are invited within 30 calendar days of publication\n"
                "from electric vehicle OEMs, battery pack manufacturers, and testing labs.\n"
            )
        elif page_num == 2:
            text = (
                "Section 2: Scope and Vehicle Categories\n\n"
                "2.1 This draft amendment applies to Rechargeable Energy Storage Systems (REESS)\n"
                "used in L1, L2 (electric two-wheelers) and L5 (electric three-wheelers)\n"
                "certified under SB-EVB-204 and SBN-9902.\n"
                "2.2 Both LFP and NMC battery pack chemistries below 15 kWh are covered.\n"
            )
        elif page_num == 22:
            text = (
                "Section 14.3 - Thermal Propagation & BMS Telemetry Requirements\n\n"
                "Clause 14.3.1: All LFP and NMC traction battery packs below 15 kWh rated\n"
                "capacity for L1/L2 two-wheeler and L5 three-wheeler EVs shall incorporate\n"
                "minimum 1.5 mm inter-cell thermal barrier spacing or equivalent phase-change\n"
                "isolation verified per Annex D.\n\n"
                "Clause 14.3.2: The Battery Management System (BMS) firmware shall emit a\n"
                "thermal runaway pre-warning alert at least 5 minutes prior to cell venting\n"
                "and log cell-group temperature telemetry at >= 1 Hz.\n\n"
                "Clause 14.3.3: Cell batch QR serialization must be retained in pack assembly records.\n"
            )
        elif page_num == 23:
            text = (
                "Section 15 - Exemptions & Proposed Transition Schedule\n\n"
                "Clause 15.1: Stationary grid energy storage systems exceeding 50 kWh\n"
                "are exempt from this draft amendment and governed by CEA storage norms.\n\n"
                "Clause 15.2: Proposed transition period is 180 days from final gazette\n"
                "notification. Because this document is a draft consultation, final\n"
                "mandatory effective dates are not yet binding.\n"
            )
        elif page_num == 24:
            text = (
                "Annex D - Illustrative Thermal Runaway Initiation Test Matrix\n\n"
                "Test Method | Chemistry | Target Metric\n"
                "Nail Penetration | LFP / NMC | No external flame for 5 min\n"
                "Heater Trigger | LFP / NMC | BMS warning >= 5 min before vent\n"
            )
        else:
            text = (
                f"Section {page_num}.1 - Technical Provisions (Illustrative Placeholder Page {page_num})\n\n"
                f"General mechanical vibration, ingress protection (IP67), and connector\n"
                f"dielectric test cross-references for SB-EVB-204 / SBN-9902 pack assemblies.\n"
                f"Page {page_num} of 24 - SB-REG-27/2026-DRAFT.\n"
            )

        page.insert_text((50, 70), text, fontsize=11)

    doc.set_metadata({
        "title": "Draft Amendments to SB-EVB-204 / SBN-9902 Battery Pack Safety (Fictional Demo)",
        "author": "SignalBrief Fictional Standards Demo Panel",
        "creationDate": "D:20261201043000Z",
    })
    doc.save(OUT_PATH)
    doc.close()
    print(f"Generated 24-page demo PDF at: {OUT_PATH}")

if __name__ == "__main__":
    build_demo_pdf()

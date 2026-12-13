export interface DemoFixtureDocument {
  readonly id: string;
  readonly sourceId: string;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  readonly language: "en" | "hi";
  readonly author: string | null;
  readonly publishedAt: string;
  readonly sourceType: string;
  readonly upstreamHint?: string;
  readonly headlineStrength?: "strong_confirmation" | "reported" | "speculative" | "neutral";
  readonly isCorrection?: boolean;
  readonly isEveningTrigger?: boolean;
  readonly pdfPages?: ReadonlyArray<{
    readonly pageNumber: number;
    readonly sectionHeading: string;
    readonly textContent: string;
  }>;
}

export const TUESDAY_DEMO_DOCUMENTS: readonly DemoFixtureDocument[] = [
  {
    id: "demo-art-1",
    sourceId: "src_trade_newsletter",
    url: "https://demo.signalbrief.local/articles/voltara-lfp-newsletter-8pct",
    title: "Trade Note: Voltara LFP cell prices allegedly rising 8% next quarter",
    body: [
      "Battery & Cell Supply Weekly (Illustrative Demo Data): Industry sources say Voltara Cells may raise contract prices for automotive-grade LFP prismatic cells by 8% starting next quarter (Q1 2027).",
      "Two unnamed regional distributors mentioned preliminary pricing discussions, though no formal customer circular or revised rate card has been issued by Voltara.",
      "Pack assemblers in Bengaluru and Pune are monitoring whether any adjustment applies across all volume tiers or only spot buyers.",
    ].join("\n\n"),
    language: "en",
    author: "Supply Desk",
    publishedAt: "2026-12-12T01:45:00.000Z", // 07:15 IST
    sourceType: "rss",
    upstreamHint: "unnamed_voltara_distributor_rumour",
    headlineStrength: "reported",
  },
  {
    id: "demo-art-2",
    sourceId: "src_industry_portal",
    url: "https://demo.signalbrief.local/articles/ev-techwire-voltara-confirms-8pct",
    title: "Voltara confirms 8% LFP cell price rise for Q1 deliveries",
    body: [
      "EV TechWire India (Illustrative Demo Data): LFP cell pricing could become tighter in early 2027.",
      "According to unnamed sources familiar with supplier quotes, Voltara is preparing an 8% price increase next quarter due to precursor cost pressures.",
      "EV TechWire has not seen an official Voltara notice and company representatives did not respond to requests for comment by press time.",
    ].join("\n\n"),
    language: "en",
    author: "Staff Reporter",
    publishedAt: "2026-12-12T02:20:00.000Z", // 07:50 IST
    sourceType: "html",
    upstreamHint: "unnamed_voltara_distributor_rumour",
    headlineStrength: "strong_confirmation",
  },
  {
    id: "demo-art-3",
    sourceId: "src_gov_safety_pdf",
    url: "https://demo.signalbrief.local/docs/bis-draft-battery-safety-amendment-2026.pdf",
    title: "Draft Amendments to SB-EVB-204 / SBN-9902 Battery Pack Thermal Propagation & Cell Traceability Standards",
    body: [
      "SignalBrief Illustrative Standards Authority Draft Notification No. SB-REG-27/2026-DRAFT (Fictional Illustrative Demo Data).",
      "Document Status: DRAFT FOR PUBLIC CONSULTATION. Published on 2026-12-01. Comments invited within 30 calendar days of publication.",
      "Clause 14.3 (Page 22): Traction battery packs for L1/L2 two-wheeler and L5 three-wheeler vehicles (LFP and NMC chemistries below 15 kWh) shall incorporate cell-level thermal barrier spacing >= 1.5 mm and continuous BMS thermal runaway pre-warning telemetry logged at 1 Hz.",
      "Exemption Note (Page 23): Stationary grid storage > 50 kWh is excluded from this draft amendment and covered under separate grid storage norms.",
    ].join("\n\n"),
    language: "en",
    author: "SignalBrief Fictional Standards Demo Panel",
    publishedAt: "2026-12-01T04:30:00.000Z",
    sourceType: "pdf",
    headlineStrength: "neutral",
    pdfPages: [
      {
        pageNumber: 1,
        sectionHeading: "Cover & Consultation Notice",
        textContent:
          "DOCUMENT NO: SB-REG-27/2026-DRAFT (FICTIONAL ILLUSTRATIVE DEMO DOCUMENT)\nSTATUS: DRAFT FOR PUBLIC CONSULTATION\nIssue / Publication Date: 2026-12-01\nStakeholder Comments: Comments are invited within 30 calendar days of publication from OEMs, battery pack manufacturers, and testing agencies.",
      },
      {
        pageNumber: 2,
        sectionHeading: "Scope & Definitions",
        textContent:
          "Section 2: Applies to rechargeable energy storage systems (REESS) used in L1, L2 (electric 2-wheelers) and L5 (electric 3-wheelers) vehicles certified under SB-EVB-204 and SBN-9902.",
      },
      {
        pageNumber: 22,
        sectionHeading: "Section 14.3 — Thermal Propagation & BMS Telemetry Requirements",
        textContent:
          "Clause 14.3.1: All LFP and NMC traction battery packs below 15 kWh rated capacity for 2W/3W EVs shall implement minimum 1.5 mm inter-cell thermal barrier spacing or equivalent phase-change isolation verified per Annex D.\nClause 14.3.2: Battery Management System (BMS) firmware shall emit a thermal runaway pre-warning alert at least 5 minutes prior to cell venting and record cell-group temperature telemetry at >= 1 Hz.",
      },
      {
        pageNumber: 23,
        sectionHeading: "Section 15 — Exemptions & Transition Schedule",
        textContent:
          "Clause 15.1: Stationary energy storage systems exceeding 50 kWh are exempt from this amendment.\nClause 15.2: Proposed transition period is 180 days from final gazette notification; this draft does not yet impose binding compliance dates.",
      },
    ],
  },
  {
    id: "demo-art-4",
    sourceId: "src_kestrel_pr",
    url: "https://demo.signalbrief.local/articles/kestrel-solid-state-2x-range",
    title: "Kestrel Energy claims solid-state breakthrough delivering 2x EV range",
    body: [
      "Kestrel Energy Press Release (Illustrative Demo Data): Kestrel Energy today announced a next-generation solid-state cell prototype that it claims can double electric two-wheeler driving range in laboratory bench tests.",
      "The company statement provides no commercial production timeline, no unit cost $/kWh estimate, no cycle-life curve at 45C, and cites no independent third-party certification or NABL/ARAI test report.",
    ].join("\n\n"),
    language: "en",
    author: "Kestrel Corporate Communications",
    publishedAt: "2026-12-12T00:30:00.000Z", // 06:00 IST
    sourceType: "html",
    headlineStrength: "strong_confirmation",
  },
  {
    id: "demo-art-5",
    sourceId: "src_social_analyst",
    url: "https://demo.signalbrief.local/articles/social-2w-oem-pack-supplier-rumour",
    title: "Analyst social post hints a major 2W OEM may drop a current pack supplier",
    body: [
      "Social Analyst Post (Illustrative Demo Data): Hearing chatter from Hosur supply chain circles that a top-3 Indian 2W EV OEM is quietly preparing to drop one of its external battery pack vendors over Q1 delivery slippage. No OEM or supplier named; unverified.",
    ].join("\n\n"),
    language: "en",
    author: "@ev_supply_watch",
    publishedAt: "2026-12-12T01:10:00.000Z", // 06:40 IST
    sourceType: "social",
    headlineStrength: "speculative",
  },
  {
    id: "demo-art-6",
    sourceId: "src_hindi_daily",
    url: "https://demo.signalbrief.local/articles/dainik-udyog-lithium-3-month-low-hi",
    title: "लिथियम कीमतें तीन महीने के निचले स्तर पर, बैटरी पैक निर्माताओं को राहत की उम्मीद",
    body: [
      "दैनिक उद्योग व्यापार पत्रिका (डेमो समाचार): घरेलू और आयातित लिथियम कार्बोनेट (Lithium Carbonate) की कीमतें शुक्रवार को तीन महीने के निचले स्तर पर आ गईं।",
      "मुंबई के बैटरी सामग्री व्यापारी राजेश कोठारी ने बताया कि चीन से सप्लाई बढ़ने और रिफाइनिंग इन्वेंट्री अधिक होने के कारण स्पॉट कीमतों में लगभग 6.5% की नरमी आई है, जिससे भारतीय LFP सेल और पैक निर्माताओं की इनपुट लागत पर दबाव कम हो सकता है।",
      "रिपोर्ट के साथ जारी मूल्य चार्ट के अनुसार अक्टूबर के बाद से लिथियम कार्बोनेट में लगातार गिरावट देखी गई है।",
    ].join("\n\n"),
    language: "hi",
    author: "विवेक शर्मा",
    publishedAt: "2026-12-12T01:30:00.000Z", // 07:00 IST
    sourceType: "rss",
    headlineStrength: "reported",
  },
  {
    id: "demo-art-7",
    sourceId: "src_slack_eng",
    url: "https://demo.signalbrief.local/articles/slack-thermal-batch-observation",
    title: "#cell-quality thread: Possible elevated thermal events in LFP batch VP-2611-C (12 replies)",
    body: [
      "Internal Engineering Slack Thread Summary (Illustrative Demo Data, 12 replies):",
      "Field Service Lead (06:55 IST): Seeing 2 warranty pack returns from Pune fleet showing abnormal cell-3 temperature rise (+14C delta) during fast charging on batch VP-2611-C.",
      "QA Engineer (07:08 IST): Independent lab chamber test on 3 spare modules from the same batch VP-2611-C also observed elevated internal resistance variance at 40C soak.",
      "BMS Lead (07:22 IST): No thermal runaway occurred, BMS cut off charge at threshold, but root cause (tab weld vs cell lot defect) is not yet confirmed across the 12 replies.",
    ].join("\n\n"),
    language: "en",
    author: "Pack Engineering #cell-quality",
    publishedAt: "2026-12-12T01:52:00.000Z", // 07:22 IST
    sourceType: "slack_demo",
    headlineStrength: "speculative",
  },
  {
    id: "demo-art-8",
    sourceId: "src_voltara_correction",
    url: "https://demo.signalbrief.local/articles/voltara-evening-correction-3pct-1mwh",
    title: "Correction & Clarification: Voltara LFP price adjustment is 3%, applies only below 1 MWh",
    body: [
      "CORRECTION NOTICE — Voltara Commercial Desk / Trade Bulletin (Illustrative Demo Data, 18:00 IST):",
      "Clarifying earlier morning trade reports citing an 8% Voltara LFP price hike: Voltara's revised Q1 2027 distributor schedule reflects a 3% price increase (not 8%), and applies exclusively to spot/small-volume orders below 1 MWh per quarter.",
      "Orders at or above 1 MWh per quarter remain unchanged under existing indexed contracts, though direct written confirmation for VoltPack's Bengaluru plant account should still be requested from the Voltara account manager.",
    ].join("\n\n"),
    language: "en",
    author: "Voltara Trade Desk Bulletin",
    publishedAt: "2026-12-12T12:30:00.000Z", // 18:00 IST
    sourceType: "manual",
    isCorrection: true,
    isEveningTrigger: true,
    headlineStrength: "reported",
  },
];

// Additional background noise items (~40 representative items + clusterable/filtered noise)
// representing the high-volume stream (e.g. 200 raw signals in demo counter) collapsed into clean stories
export const BACKGROUND_NOISE_ARTICLES: readonly DemoFixtureDocument[] = [
  {
    id: "demo-bg-1",
    sourceId: "src_cat_08",
    url: "https://demo.signalbrief.local/articles/bg-lfp-cathode-china-export",
    title: "LFP cathode precursor shipments steady out of Ningbo port in early December",
    body: "Trade logistics data indicates LFP cathode precursor shipping volumes held steady week-over-week with normal customs clearance times for Indian cell importers.",
    language: "en",
    author: "Port Watch",
    publishedAt: "2026-12-11T16:00:00.000Z",
    sourceType: "rss",
  },
  {
    id: "demo-bg-2",
    sourceId: "src_cat_15",
    url: "https://demo.signalbrief.local/articles/bg-2w-ev-festive-registrations",
    title: "Electric two-wheeler retail registrations rise 14% YoY across Tier-2 cities",
    body: "Vahan registration tallies show steady two-wheeler EV demand growth in Jaipur, Surat, and Nagpur, led by commuter scooters with 2.5–3.5 kWh LFP packs.",
    language: "en",
    author: "Mobility Desk",
    publishedAt: "2026-12-11T14:30:00.000Z",
    sourceType: "rss",
  },
  {
    id: "demo-bg-3",
    sourceId: "src_cat_21",
    url: "https://demo.signalbrief.local/articles/bg-competitor-gujarat-land",
    title: "ApexCell acquires 40-acre industrial parcel in Sanand for future pack assembly",
    body: "ApexCell announced land allocation in Gujarat for a future commercial-vehicle battery pack facility targeted for late 2028 commissioning. No immediate impact on 2W/3W tenders.",
    language: "en",
    author: "Industrial Bureau",
    publishedAt: "2026-12-11T11:00:00.000Z",
    sourceType: "rss",
  },
  {
    id: "demo-bg-4",
    sourceId: "src_cat_23",
    url: "https://demo.signalbrief.local/articles/bg-bms-afe-leadtimes",
    title: "Automotive-grade 16S BMS AFE IC lead times stabilize at 10-12 weeks",
    body: "Distributor inventory checks show 16-series automotive BMS analog front-end chips stabilizing at 10-12 weeks, easing urgent spot premiums seen in Q3.",
    language: "en",
    author: "Semiconductor Digest",
    publishedAt: "2026-12-11T09:00:00.000Z",
    sourceType: "rss",
  },
  {
    id: "demo-bg-5",
    sourceId: "src_cat_31",
    url: "https://demo.signalbrief.local/articles/bg-recycling-blackmass-pilot",
    title: "EcoLoop commissions 5,000 TPA LFP hydrometallurgical recycling pilot in Pune",
    body: "EcoLoop started pilot trials for lithium recovery from spent LFP packs in Maharashtra, targeting battery-grade lithium carbonate purity by mid-2027.",
    language: "en",
    author: "Circular Energy",
    publishedAt: "2026-12-11T06:00:00.000Z",
    sourceType: "rss",
  },
];

# SignalBrief

> **Less noise. Earlier signals. Better decisions.**

**Live Deployment (Vercel):** https://signalbrief-mu.vercel.app

SignalBrief is an evidence-backed industry intelligence analyst built on **Vercel `eve` (`^1.11.0`)**, Next.js 16, React 19, TypeScript, SQLite (`node:sqlite`), PyMuPDF, and OpenRouter.

Most news tools summarize 200 articles into disconnected bullets. SignalBrief models **evolving stories and atomic claims**, separates **business relevance (0–100)** from **evidence confidence (`High`, `Moderate`, `Low`, `Unverified`, `Disputed`)**, collapses **repeated anonymous sourcing** into a single lineage, preserves **immutable correction histories** (`8%` -> `3% < 1 MWh`), and verifies **regulatory PDFs down to the exact page and clause**.

> **Judge Quick Note (Illustrative Demo vs. Live Mode):**
> - All Tuesday demo entities (*VoltPack Systems Pvt. Ltd.*, *AgriCold Logistics Pvt. Ltd.*, *Voltara*, *Kestrel Energy*, and `SB-REG-27/2026-DRAFT` / `SB-EVB-204`) are **clearly badged synthetic demo fixtures** so evaluation is 100% deterministic offline.
> - Real public RSS/Atom/HTML/`t.me/s/` feeds and national/international news (`news_tracker`) are ingested separately (`is_demo_data = 0`) and never mixed up with synthetic items.
> - Without `OPENROUTER_API_KEY` (or when using deterministic mode), the app runs end-to-end in **Scripted Offline Demo** mode (`eve` deterministic tools backed by live SQLite).

---

## 60-Second Judge Quickstart

**Prerequisites:** Node.js `26+`, npm, Python `3.10+` with `pymupdf` (`pip install pymupdf==1.25.5`).

```powershell
# 1. Enter project directory & install dependencies
cd signalbrief
npm install          # Windows PowerShell: npm.cmd install
python -m pip install pymupdf==1.25.5

# 2. Configure environment (optional OPENROUTER_API_KEY; works without a key)
copy .env.example .env.local

# 3. Run the local Next.js + Vercel eve server
npm run dev          # Windows PowerShell: npm.cmd run dev
```

Open **http://localhost:3000** in your browser and click **Load Demo Workspace** in the top bar.

---

## Key Features

- **Automated 15-Minute Live News Tracker (`server/news/tracker.ts`, `server/news/scheduler.ts`):** Polls national and international RSS feeds (NDTV, ABP News, Economic Times, LiveMint, Google News, MS News / Bing News, New York Times, BBC World) every 15 minutes, filters strictly by core industry keywords for the active company profile, drops paywalled/restricted feeds automatically, and merges duplicate brand coverage.
- **3-Minute Morning Brief (`/brief`):** Executive summary of yesterday's/recent top news ordered by importance—featuring a read-time indicator, browser Text-to-Speech **Audio Brief**, **Top 3 Must-Knows** (*What happened* + *Why it matters*), 4 fixed topic tabs (*Markets & Macro*, *Tech & Supply Chain*, *Policy & Regulation*, *Competitor & Industry Moves*), and expandable story cards.
- **Triaged Story Intelligence (`/stories` & `/stories/[id]`):** Groups signals into *Action Required*, *Developing Signals* (2-column grid), and muted *Ecosystem Noise (`<50%`)*, with 3-point cards, hover quick actions (Bookmark, Share, Dismiss), a right-side slide-over detail drawer, and a focused 2-column executive briefing page (*1. What happened?*, *2. Why does it matter?*, *3. Evidence and Sources*).
- **Competitors & Technology Claims (`/competitors`):** Separates *Commercial / CapEx*, *Early Stage / R&D*, and *Policy / Macro* moves with extracted entity pills, strategic impact takeaways, and one-click competitor tracking.
- **No False Corroboration & Headline/Body Mismatch Detection:** Flags headlines that overstate body sourcing and collapses repeated anonymous/syndicated reports into one underlying lineage.
- **Transactional Correction Engine:** Supersedes prior claims (`superseded` -> `corrected`) without erasing history, preserves prior briefings, and creates visible correction alerts.
- **Regulatory PDF Specialist (`/regulations`):** Uses PyMuPDF (`scripts/pdf_extract.py`) for page-by-page extraction, table/heading detection, OCR/unreadable-page limitation flags, deterministic calendar/working-day deadline calculation, and direct clause viewing.
- **Multilingual (Hindi / Hinglish) Preservation:** Retains original Devanagari title/body and Indian numeric formatting (`1,50,000`, `lakh`, `crore`, `₹`) alongside English summaries.
- **Company-Aware Relevance Scoring & Settings (`/settings`):** Left-nav settings workspace with visual industry switching (*VoltPack Systems* vs *AgriCold Logistics*), tag-chip editors for suppliers/competitors/ignored topics, a 100-point **Signal Scoring Model** with factor descriptions, an **Approval Queue**, and unsaved-changes protection.
- **Scripted Offline Demo + Live OpenRouter Support:** Runs end-to-end with zero external keys in deterministic mode (`eve/evals` `mockModel`) or switches automatically to live OpenRouter models when `OPENROUTER_API_KEY` is configured.

---

## 3-Minute Judge Walkthrough (Three Signature Workflows)

1. **Non-False Corroboration & Headline/Body Mismatch (`/stories`):**
   - Two morning reports repeat Voltara's `+8%` price rumour. SignalBrief clusters them into **one story** with **`1` independent anonymous lineage** (not `2` confirmations) and flags **Headline/Body Mismatch** where *EV TechWire*'s headline says *"confirms"* over unnamed distributor sourcing.
   - Low-certainty internal safety alert (`#cell-quality VP-2611-C`, `Low` evidence) ranks **#1 Act Now** (`86.8/100`), whereas *Kestrel*'s hype press release (`Low`, missing cost/SOP/test data) is held out of top actions.
   - Switching profile to **AgriCold Logistics** (`Compare Other Profile`) immediately re-scores Voltara EV battery news down (`< 20/100`), proving company-aware relevance.

2. **Page-Level Regulatory Verification (`/regulations`):**
   - Inspect synthetic consultation PDF `SB-REG-27/2026-DRAFT` (`SB-EVB-204 / SBN-9902`).
   - SignalBrief verifies it is a **Draft for Public Consultation** (never mislabelled as final law), extracts **Page 22, Clause 14.3.1** (`>= 1.5 mm` barrier spacing, `1 Hz` BMS telemetry), computes the deterministic deadline `2026-12-31` (`2026-12-01 + 30 calendar days`), discloses scanned-page limitations, and abstains cleanly when deadline wording is ambiguous.

3. **Transactional 6 PM Correction + Ask SignalBrief (`/brief` & `/ask`):**
   - Click **Simulate 6 PM Correction** in the top bar:
     - Supersedes both prior `8%` claims (`superseded` -> `corrected`) with `3%` scoped strictly to `< 1 MWh/quarter` orders.
     - Preserves earlier claims and Briefing v1 in audit history, updates CEO forwarded-correction drafts, and logs an alert for previously shared briefings.
   - Open **Ask SignalBrief** (`/ask`) and click:
     - `"What is the history of Voltara pricing, and what should procurement verify?"`
     - `"What battery regulation should we respond to? Cite the exact clause and deadline."`
     - `"Draft and send the morning briefing email to the CEO."` *(demonstrates explicit human-in-the-loop pause via `eve/tools/approval`)*.

---

## Why SignalBrief Beats Generic Summarization

| Problem in Raw News & Generic LLM Summaries | How SignalBrief Solves It |
| --- | --- |
| Five sites syndicating one unnamed rumour look like five confirmations | **Source Lineage Grouping** collapses shared unnamed sources / wire stories into **1 independent source lineage** |
| Clickbait headlines (*"confirms"*) over weak body text (*"sources say"*) | **Headline vs. Body Verification** flags overstatements + `overstatement-guard` `eve` hook blocks ungrounded certainty |
| Corrections silently overwrite yesterday's facts | **Transactional Correction Engine** preserves `superseded` claims & prior briefings while issuing diff alerts |
| Draft consultations mistaken for final law; dates guessed from fetch date | **Regulatory PDF Analyzer (PyMuPDF)** maps exact page/clause quotes and anchors deadlines strictly to publication dates |
| Raw `₹` prices or Hindi hedges dropped during translation | **Multilingual Normalization** retains original Devanagari, Indian units (`₹1,50,000`, `lakh`, `crore`), and epistemic hedges (*"may"*) |
| Low-ranked hype clutters top stories while failures stay invisible | **6-Factor Company Relevance Scorer** + **Source Monitor** surface failed/paywalled feeds honestly |

---

## Architecture & Vercel `eve` Design

SignalBrief uses **Vercel `eve` (`^1.11.0`)** exclusively (zero LangChain, LangGraph, or CrewAI):

```text
Live Feeds (RSS/Atom, Google Alerts, t.me/s/, NDTV/ET/LiveMint/NYT/BBC) + Manual URL/PDF/Slack/Demo Fixtures
        │
        ▼
Safe Ingestion Layer (SSRF Guard · Readability HTML · PyMuPDF Page Extractor · Hindi/English Norm.)
        │
        ▼
SQLite Persistence (node:sqlite WAL · Migrations · Claim Evidence · Lineage · Audit Log · Outbox)
        │
        ▼
Deterministic Intelligence Pipeline (Clustering · Claim Diff · Correction Tx · Regulatory Deadlines · Scorer)
        │
        ▼
Vercel eve Runtime (agent/agent.ts · instructions.md · 6 Skills · 13 Root Tools · 4 Subagents · 3 Schedules · Guard Hook)
        │
        ▼
Next.js 16 + React 19 Workspace (withEve + useEveAgent streaming UI & HITL approvals)
```

| `eve` Component | Location | Responsibility |
| --- | --- | --- |
| **Root Agent & Model Routing** | `agent/agent.ts`, `server/llm/provider.ts`, `server/llm/config.ts` | Routes OpenRouter models via `@ai-sdk/openai-compatible`, handles `429`/socket retries & fallback, or runs deterministic `mockModel` when `OPENROUTER_API_KEY` is blank. |
| **Root Instructions** | `agent/instructions.md` | Enforces evidence-before-certainty, no false corroboration, untrusted-input prompt-injection defense, and `Fact / Implication / Recommendation / Assumption / Unknown` formatting. |
| **6 Modular `SKILL.md` Skills** | `agent/skills/*/SKILL.md` | Load-on-demand domain rules for `ev-battery-intelligence`, `regulatory-analysis`, `evidence-verification`, `business-impact`, `correction-handling`, and `multilingual-analysis`. |
| **13 Custom Root Tools** | `agent/tools/*.ts` | `ingest_document`, `news_tracker`, `web_fetch`, `search_story_history`, `get_story_timeline`, `get_claim_evidence`, `verify_claims`, `track_correction`, `analyse_regulation`, `generate_brief`, `get_source_health`, `update_user_preferences`, `request_external_share_approval`. |
| **4 Isolated Specialist Subagents** | `agent/subagents/*/` | `source-analyst`, `regulatory-analyst`, `verification-analyst`, and `impact-analyst`—each explicitly declares its own `agent.ts`, `instructions.md`, scoped `tools/`, and `skills/` (`0` implicit inheritance). |
| **Overstatement Guard Hook** | `agent/hooks/overstatement-guard.ts` | `defineHook` (`content.completed` + `turn.settled`) stops replies claiming `High`/`confirmed` on stored `Low`/`Unverified` stories or `final law` on a `draft`. |
| **Human-in-the-Loop Approval** | `agent/tools/request_external_share_approval.ts` | Uses `approval: always()` (`eve/tools/approval`) so CEO digests, Slack, and external shares always pause for human approval before recording into `notification_outbox`. |
| **3 Cron Schedules (IST)** | `agent/schedules/*.ts`, `server/schedules/runner.ts` | `morning-briefing` (`0 8 * * 1-5`), `monitoring-cycle` (`*/15 * * * *`), and `weekly-trend-review` (`30 8 * * 1`, `Asia/Kolkata`) poll sources, enforce keyed alert dedupe (`sent_alert_keys`), and call `to(telegram, { chatId }).send(...)` when configured. |
| **Two-Way Telegram Channel** | `agent/channels/telegram.ts` | Mounted at `POST /eve/v1/telegram` with private-chat owner guard (`TELEGRAM_CHAT_ID`), supporting `"more"`, `"dropped"`, `"You missed this"`, Hindi briefs, and plain-language topic muting. |
| **18 `eve eval` Cases** | `evals/signalbrief-core.eval.ts` | Tests Tuesday demo, unseen Day-2 generalization (`Zentrix 11% -> 4%`, `Helios 18% -> 5%`, `Voltara NMC 13%` isolation), plain-language muting, prompt injection resistance, and `"You missed this"`. |

---

## Application Routes & Project Map

| Route / Path | Purpose |
| --- | --- |
| `/` (`src/app/page.tsx`) | Intelligence Overview: volume reduction, priority signals, active corrections, regulatory deadlines, source gaps |
| `/brief` (`src/app/brief/page.tsx`) | Morning Brief: company-scoped Top-3 highlights, ticker summary, category filter tabs, audio read-aloud, and expandable analysis (`api/briefings`) |
| `/stories` & `/stories/[id]` | Clustered Story Intelligence: clickable claims, exact quotes, independent source lineages, `8% -> 3%` correction timeline, structured business recommendation, relevance feedback |
| `/regulations` (`src/app/regulations/page.tsx`) | Regulatory Workspace: draft/final status, deterministic deadline formula, Clause 14.3 quick-jump, interactive 24-page PDF text viewer & `/api/documents/[id]/pdf#page=22` |
| `/signals` & `/watchlist` | Live feed stream & low-confidence watchlist holding hype/rumours until primary evidence arrives |
| `/sources` (`src/app/sources/page.tsx`) | Source Monitor: real vs. synthetic badge separation, live feed refresh, failing/paywalled gap diagnostics, manual URL/PDF/text ingestion |
| `/competitors` (`src/app/competitors/page.tsx`) | Competitor & supplier signal tracker filtered to the active organization profile |
| `/ask` (`src/app/ask/page.tsx`) | Streaming Vercel `eve` chat UI (`useEveAgent`) with visible tool execution pills & interactive HITL approval cards |
| `/settings` (`src/app/settings/page.tsx`) | Organization profile editor, 6 relevance scoring weights, muted topics, news tracker controls, and `notification_outbox` log |

---

## Live Public Sources vs. Synthetic Demo Fixtures

SignalBrief strictly separates **live public sources (`is_demo_data = 0`)** from **synthetic demo fixtures (`is_demo_data = 1`)**:

| Category | Included Sources | Purpose & Notes |
| --- | --- | --- |
| **Verified Live EV / Regulatory Feeds (7)** | `CleanTechnica`, `Electrek`, `electrive`, `Bureau of Indian Standards (BIS)`, `InsideEVs`, `Google Alerts EV Battery India RSS`, `CleanTechnica Public Telegram (t.me/s/)` | Pre-configured HTTP 200 public endpoints fetchable in Source Monitor. Also supports Slack JSON exports and `.eml`/forwarded newsletters via `ingest_document`. |
| **Live National & International News Tracker (`news_tracker`)** | `NDTV Top Stories`, `NDTV Profit Business`, `ABP News`, `The Economic Times`, `LiveMint`, `Google News India`, `Google News India Business`, `NYT World`, `NYT Business`, `BBC News World`, plus targeted Bing/MS News RSS | Filters live world & Indian business headlines strictly by relevance to the active company profile (`server/news/tracker.ts`). |
| **Synthetic Tuesday Demo Dataset (50 sources)** | `Voltara` reports + 6 PM correction, fictional `SB-REG-27/2026-DRAFT` (`SB-EVB-204 / SBN-9902`) 24-page PDF, `Kestrel` 2x PR, `2W OEM` rumour, Hindi `Dainik Udyog` article, `#cell-quality VP-2611-C` Slack thread, `3` simulated outages/paywalls, + `39` background noise items | Reproducible offline evaluation of lineage deduplication, headline mismatch, non-English numeric fidelity, safety urgency override, and source gaps. |

---

## Measured Tests, Benchmarks & `eve` Verification

All verification results below were directly executed against the repository:

```powershell
npm run typecheck    # TypeScript: 0 errors
npm test             # Vitest: 7 suites, 34/34 tests passed
npm run eval         # eve eval (Scripted Offline Demo): 18/18 passed (69/69 gates)
npm run benchmark    # Reproducible Baseline Comparison: Baseline 0/10 vs SignalBrief 10/10
npx eve info --json  # eve manifest: status "ready", 0 errors, 0 warnings (6 skills, 13 custom root tools, 4 subagents, 3 schedules)
```

- **Test Suite Coverage (`tests/phase1`–`phase11`):** covers 85 adversarial edge cases (SSRF guards, malformed feeds, corrupted/scanned PDFs, Hindi numeric traps, rate-limit retries), unseen-entity generalization (`Zentrix 11% -> 4%`, `Helios 18% -> 5%`, `Voltara NMC 13%` chemistry isolation), milestone alert dedupe (`7/3/1` days), forwarded CEO correction alerts, Telegram owner filter, overstatement hook, `"You missed this"`, `"What I dropped"`, rupee (`₹`) exposure, open loops, and Hindi brief generation.
- **Live OpenRouter Note (`npm run eval:live`):** Requires `OPENROUTER_API_KEY` and available quota; does **not** fall back silently to mocks. In live testing against `nvidia/nemotron-3.5-lightning:free`, `9/18` evals (`38/57` gates) completed end-to-end before upstream OpenRouter free-tier daily quota (`free-models-per-day`) / rate limits throttled remaining calls.

---

## Screenshots

### Overview Dashboard
![Overview Dashboard](screenshots/01-overview.png)

### Morning Brief (3-Minute Brief)
![Morning Brief](screenshots/02-morning-brief.png)

### Live Signals & Manual Ingestion
![Live Signals](screenshots/03-live-signals.png)

### Story Intelligence
![Story Intelligence](screenshots/04-story-intelligence.png)

### Story Detail Briefing
![Story Detail](screenshots/05-story-detail.png)

### Regulations
![Regulations](screenshots/06-regulations.png)

### Competitors & Technology Claims
![Competitors](screenshots/07-competitors.png)

### Watchlist
![Watchlist](screenshots/08-watchlist.png)

### Source Monitor & Automated Live News
![Source Monitor](screenshots/09-sources.png)

### Ask SignalBrief (`eve` Agent)
![Ask SignalBrief](screenshots/10-ask.png)

### Settings & Scoring Model
![Settings](screenshots/11-settings.png)

---

## Environment Variables (`.env.example`)

Never commit or share `.env.local` or secret values:
- `OPENROUTER_API_KEY` — *(Optional)* Leave blank for zero-key **Scripted Offline Demo** mode; set for live OpenRouter inference
- `OPENROUTER_BASE_URL` — `https://openrouter.ai/api/v1`
- `SIGNALBRIEF_MODEL` / `SIGNALBRIEF_REASONING_MODEL` / `SIGNALBRIEF_FALLBACK_MODEL` — OpenRouter free/custom model IDs (defaults: `nvidia/nemotron-3.5-lightning:free`, `nvidia/nemotron-3.5-super-vl:free`, `openrouter/free`)
- `DATABASE_URL` — `file:./data/signalbrief.db` locally (automatically defaults to `file:/tmp/signalbrief.db` on Vercel serverless when unset)
- `APP_BASE_URL` — `http://localhost:3000` locally (automatically uses `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` on Vercel when unset)
- `SIGNALBRIEF_TIMEZONE` — `Asia/Kolkata`
- `TESSERACT_PATH` — *(Optional)* Path to local Tesseract executable for OCR on scanned image-only PDFs
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET_TOKEN` — *(Optional)* Two-way Telegram delivery and private-chat owner allowlist

---

## Live Deployment (Vercel)

SignalBrief is deployed on Vercel at **https://signalbrief-mu.vercel.app** (linked to `pranav2004-ops/signalbrief` on `main`):
- **Serverless SQLite:** Uses `DATABASE_URL=file:/tmp/signalbrief.db` on Vercel so `node:sqlite` writes to the writable `/tmp` directory (ephemeral per warm instance).
- **Demo Mode:** Runs out-of-the-box with `SIGNALBRIEF_DEMO_MODE=true`; add `OPENROUTER_API_KEY` in Vercel Project Settings -> Environment Variables for live OpenRouter synthesis.
- **Demo PDF & Fallback:** `/api/documents/[articleId]/pdf` serves the bundled 24-page demo PDF via `outputFileTracingIncludes`, while demo workspace seeding falls back cleanly to embedded `pdfPages` when Python/PyMuPDF is unavailable in serverless Node.js.

---

## Security, Limitations & Scope

- **Security:** Strict SSRF validation blocks `localhost`, private/link-local IPs, metadata hosts, `file://`, and private redirects (`server/ingestion/security.ts`). Ingested web/RSS/PDF/Slack content is treated strictly as untrusted data. No API keys ever reach client bundles.
- **Known Limitations:** Free OpenRouter tiers have strict daily quotas (`free-models-per-day`); image-only scanned PDFs mark `scanned_no_text` unless local Tesseract OCR is configured; live Telegram delivery requires a public HTTPS webhook + bot token (otherwise recorded cleanly in `notification_outbox`); on Vercel serverless, `/tmp/signalbrief.db` resets across cold starts and live PyMuPDF PDF upload extraction requires a Python runtime.

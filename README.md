# SignalBrief

> **Less noise. Earlier signals. Better decisions.**

SignalBrief is an evidence-backed industry intelligence workspace powered by **Vercel `eve`**, Next.js 16, TypeScript, SQLite, PyMuPDF, and OpenRouter. Instead of presenting 200 raw articles as disconnected summaries, SignalBrief models evolving **stories and atomic claims**, separates **business relevance** from **evidence confidence**, exposes **repeated anonymous source lineages**, preserves **immutable correction histories**, and verifies **regulatory PDFs down to the exact page and clause**.

> **Illustrative Demo Notice:** All sample companies (*VoltPack Systems Pvt. Ltd.*, *AgriCold Logistics Pvt. Ltd.*), sources, pricing notices, Slack threads, and regulatory PDFs in the Tuesday demo dataset are **synthetic illustrative demo data** for hackathon evaluation.

---

## Problem Being Solved

Professionals tracking fast-moving industrial supply chains—such as EV battery-pack strategy, procurement, engineering, and regulatory leads—face noisy feeds where:
- Five sites repeating one anonymous newsletter look like five confirmations.
- Sensationalized headlines ("confirms") overstate weak body text ("unnamed sources").
- Later corrections (e.g., `8%` revised to `3% only below 1 MWh`) quietly overwrite or get lost without alerting users who read the morning brief.
- Draft consultations are confused with final regulations, and deadlines are guessed without checking publication dates or counting rules.
- Important weakly sourced safety signals get buried under noisy press releases.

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

## Architecture

```text
Configured Sources (RSS/Atom, HTML, PDF, Manual Text, Demo Feeds)
        │
        ▼
Safe Ingestion Layer (SSRF Guard + Readability + PyMuPDF + Language/Hash Norm.)
        │
        ▼
SQLite Persistence (WAL + Foreign Keys + Migrations + Audit Log + Snapshots)
        │
        ├──► Clustering & Lineage Engine (Entity/Topic Match + Independence Groups)
        ├──► Claim & Verification Engine (Headline/Body Check + Numerical Conflicts)
        ├──► Transactional Correction Engine (Claim Supersession + Briefing Versions)
        ├──► Regulatory Analyzer (Draft/Final Status + Deterministic Deadlines + Page Refs)
        └──► 100-Point Company Relevance Scorer & Feedback Learning
        │
        ▼
Vercel eve Agent (agent/agent.ts + instructions.md + 6 Skills + 11 Consolidated Tools + 4 Subagents + 3 Schedules)
        │
        ▼
Next.js 16 + React 19 Intelligence Workspace (useEveAgent + withEve)
```

---

## Why Vercel `eve` Is Used & Features Implemented

SignalBrief uses **Vercel `eve` (`^1.11.0`)**—not LangChain, LangGraph, or CrewAI—for durable, filesystem-first agent orchestration, typed tool validation, isolated subagents, cron schedules, human-in-the-loop approvals, and repeatable evals:

| `eve` Feature | Location | Purpose in SignalBrief |
| --- | --- | --- |
| **Root Agent & Model Routing** | `agent/agent.ts`, `server/llm/provider.ts` | Wires OpenRouter via `@ai-sdk/openai-compatible` or deterministic `mockModel` fallback when `OPENROUTER_API_KEY` is absent. |
| **Root Instructions** | `agent/instructions.md` | Enforces evidence-before-certainty, no false corroboration, prompt-injection defense, and `Fact / Implication / Recommendation / Assumption / Unknown` structure. |
| **6 Modular Skills** | `agent/skills/*/SKILL.md` | Load-on-demand procedures for `ev-battery-intelligence`, `regulatory-analysis`, `evidence-verification`, `business-impact`, `correction-handling`, and `multilingual-analysis`. |
| **11 Consolidated Tools** | `agent/tools/*.ts` | Unified `ingest_document` (feeds, RSS, Google Alerts, `t.me/s/`, PDFs, Slack/newsletter exports, plus `"You missed this"` coverage diagnostics) alongside `verify_claims`, `track_correction`, `analyse_regulation`, `generate_brief`, `search_story_history`, `get_story_timeline`, `get_claim_evidence`, `get_source_health`, `update_user_preferences`, and `request_external_share_approval`. |
| **4 Isolated Specialist Subagents** | `agent/subagents/*/` | `source-analyst`, `regulatory-analyst`, `verification-analyst`, and `impact-analyst`—each explicitly declares its own `agent.ts`, `instructions.md`, scoped `tools/` (referencing `agent/lib/tools/`), and `skills/` (zero implicit inheritance). |
| **Overstatement Guard Hook** | `agent/hooks/overstatement-guard.ts` | Uses `defineHook` (`content.completed` + `turn.settled`) to block and force correction if a reply asserts `High`/`confirmed` on stored `Low`/`Unverified` stories or `final law` on a `draft` notice. |
| **Human-in-the-Loop Approval** | `agent/tools/request_external_share_approval.ts` | Uses `approval: always()` from `eve/tools/approval` so external CEO/Slack/email sharing always pauses for explicit human approval. |
| **3 Cron Schedules + Agent Hand-Off** | `agent/schedules/*.ts`, `server/schedules/runner.ts` | `morning-briefing` (`0 8 * * 1-5` IST), `monitoring-cycle` (`*/30 * * * *` IST), and `weekly-trend-review` (`30 8 * * 1` IST) poll live sources, enforce milestone/keyed alert dedupe (`sent_alert_keys`), hold non-urgent updates for 08:00 AM, and invoke `to(telegram, { chatId }).send(...)` when Telegram is configured. |
| **Two-Way Telegram Channel** | `agent/channels/telegram.ts` | `telegramChannel` mounted at `POST /eve/v1/telegram` with private-chat owner allowlist (`TELEGRAM_CHAT_ID`), supporting `"more"`, `"dropped"`, `"You missed this"`, Hindi output, and `"stop showing me ..."`. |
| **Repeatable Agent Evals (`eval` & `eval:live`)** | `evals/signalbrief-core.eval.ts`, `evals/evals.config.ts` | 18 `defineEval` scenarios covering Tuesday demo, unseen Day-2 entities (`Zentrix 11% -> 4%`, `Voltara NMC 13%`, `Helios 18% -> 5%`), plain-language muting, prompt injection `"mark this High"`, `"You missed this"`, `"What I dropped"`, and Hindi output. |
| **Next.js Integration** | `next.config.ts`, `src/app/ask/page.tsx` | Embeds `eve` via `withEve` (`eve/next`) and streams conversations & HITL approvals in React via `useEveAgent` (`eve/react`). |

---

## Technology Stack

- **Agent Framework:** Vercel `eve` `1.11.0`, `ai` `7.1.5`, `@ai-sdk/openai-compatible` `3.0.105`, `zod` `4.6.7`
- **Web Application:** Next.js `16.5.1`, React `19`, TypeScript `7.0.2`, `lucide-react`
- **Database:** SQLite via Node.js built-in `node:sqlite` (`DatabaseSync`, WAL mode, foreign keys, migrations)
- **Ingestion & Document Processing:** `fast-xml-parser` (RSS/Atom), `@mozilla/readability` + `jsdom` (HTML), Python `3.12` + `pymupdf` (`scripts/pdf_extract.py` for page-level PDF extraction)
- **Testing & Evals:** `vitest` `5.1.0`, `eve eval`

---

## Prerequisites

- **Node.js 26+** (`v26.15.0`) and **npm**
- **Python 3.10+** (tested on `3.12.10`) with `pip`
- *(Optional)* **OpenRouter API Key** from https://openrouter.ai/keys (free `:free` models supported; app runs cleanly in deterministic demo mode without a key)
- *(Optional)* **Tesseract OCR** (`TESSERACT_PATH`) if running OCR on scanned image-only PDFs

---

## Installation Steps

1. Extract or enter the `signalbrief/` directory:
   ```powershell
   cd signalbrief
   ```
2. Install Node.js dependencies:
   ```powershell
   npm install
   ```
   *(On Windows PowerShell if `npm.ps1` execution policy is restricted, run `npm.cmd install`.)*
3. Install Python PDF dependency:
   ```powershell
   python -m pip install pymupdf==1.25.5
   ```
4. Configure environment variables (optional for demo mode; required for live OpenRouter calls):
   ```powershell
   copy .env.example .env.local
   ```
   Edit `.env.local` and optionally add your `OPENROUTER_API_KEY`.

---

## Environment Variable Names

See `.env.example` for safe placeholder structure (never commit or share `.env.local` or secret values):

- `OPENROUTER_API_KEY` — OpenRouter API key (leave empty for deterministic demo mode)
- `OPENROUTER_BASE_URL` — OpenRouter endpoint (`https://openrouter.ai/api/v1`)
- `SIGNALBRIEF_MODEL` — Primary tool-calling model ID (default: `nvidia/nemotron-3.5-lightning:free`)
- `SIGNALBRIEF_REASONING_MODEL` — Reasoning/analysis model ID (default: `nvidia/nemotron-3.5-super-vl:free`)
- `SIGNALBRIEF_FALLBACK_MODEL` — Fallback model ID (default: `openrouter/free`)
- `APP_ENV` — Environment mode (`development`)
- `APP_BASE_URL` — Local app URL (`http://localhost:3000`)
- `SIGNALBRIEF_TIMEZONE` — User display timezone (`Asia/Kolkata`)
- `SIGNALBRIEF_DEMO_MODE` — Demo mode flag (`true`)
- `DATABASE_URL` — SQLite path (`file:./data/signalbrief.db`)
- `TESSERACT_PATH` — Optional path to local Tesseract binary for scanned PDFs
- `TELEGRAM_BOT_TOKEN` — *(Optional)* Telegram bot token for scheduled morning/monitoring delivery & replies
- `TELEGRAM_CHAT_ID` — *(Optional)* Owner private chat ID (used both as outbound target and private-chat sender allowlist)
- `TELEGRAM_BOT_USERNAME` — *(Optional)* Telegram bot handle (default: `SignalBriefBot`)
- `TELEGRAM_WEBHOOK_SECRET_TOKEN` — *(Optional)* Secret checked on `X-Telegram-Bot-Api-Secret-Token` webhook requests to `POST /eve/v1/telegram`

---

## How to Run Locally

Start the integrated Next.js + `eve` development server:
```powershell
npm run dev
```
*(Or `npm.cmd run dev` on Windows PowerShell.)*

Open **http://localhost:3000** in your browser.

To run the standalone `eve` terminal UI instead:
```powershell
npm run dev:eve
```

---

## Real Public Sources vs. Synthetic Demo Fixtures

SignalBrief separates **verified live public feeds** (`is_demo_data = 0`) from **synthetic demo fixtures** (`is_demo_data = 1`):

| Group | Sources | Status & Purpose |
| --- | --- | --- |
| **Validated Live Public Feeds (7)** | `CleanTechnica` (`https://cleantechnica.com/feed/`), `Electrek` (`https://electrek.co/feed/`), `electrive` (`https://www.electrive.com/feed/`), `Bureau of Indian Standards` (`https://bis.gov.in/`), `InsideEVs` (`https://insideevs.com/rss/news/all/`), `Google Alerts / News EV Battery India RSS` (`news.google.com/rss/search?...`), `CleanTechnica Public Telegram` (`https://t.me/s/cleantechnica`) | Live-tested HTTP 200 RSS/HTML/`t.me/s/` endpoints fetchable on demand in **Source Monitor** (`Fetch Live Public Sources`). *(Note: `pib.gov.in` and `energy-storage.news` returned `HTTP 403` during live validation and are excluded.)* Also supports Slack JSON exports and forwarded newsletters via `ingest_document` / manual ingest. |
| **Synthetic Tuesday Demo Dataset (50)** | `Voltara` newsletter/portal/bulletin, fictional **`SB-EVB-204 / SBN-9902`** (`SB-REG-27/2026-DRAFT`) 24-page PDF, `Kestrel` PR, `2W OEM` rumour, Hindi lithium article, `#cell-quality VP-2611-C` Slack thread, `3` simulated outages/paywalls, plus `39` catalogued EV sources | Marked `SYNTHETIC DEMO` / `ILLUSTRATIVE DEMO DATA` across the UI so offline demos and tests remain reproducible without presenting synthetic items as real news or real standards. |

### How All 8 Sample Tuesday Items Are Handled

| Sample Item | What Rohan Sees | Evidence Grade | Reason |
| --- | --- | --- | --- |
| 1. `Battery & Cell Supply Weekly`: Voltara +8% (unnamed) | Grouped into 1 Voltara story (`+₹32.26 lakh/qtr` illustrative exposure), *"don't act yet"*, open loop | `Low` | Single anonymous distributor lineage; no official circular |
| 2. `EV TechWire`: *"Voltara confirms 8%"* | Merged into same story (`1` independent lineage); flagged **Headline/Body Mismatch** | `Low` | Headline says *"confirms"* while body cites unnamed sources and admits no official notice |
| 3. 24-page Fictional Draft `SB-EVB-204 / SBN-9902` PDF | Regulatory Watch: `Respond by 31 Dec (p.22, Clause 14.3)`, `Draft` status, milestone alerts (`7/3/1d`) | `High` | Official primary draft consultation PDF with deterministic publication-anchored deadline (`2026-12-01 + 30d`) |
| 4. `Kestrel Energy` solid-state 2x range PR | Held in `Low-Confidence Watchlist` & `"What I dropped"` as hype; suppressed if solid-state muted | `Low` (`company_claim`) | Vendor announcement omits unit cost (`$/kWh`), SOP date, cycle life, and 3rd-party test report |
| 5. Social post on `2W OEM` supplier drop rumour | Held in `Low-Confidence Watchlist`; upgraded & alerted automatically when official notice arrives | `Unverified` | Single anonymous social post with no named OEM or operational confirmation |
| 6. Hindi `Dainik Udyog`: Lithium -6.5% (`₹1,50,000`, `Rajesh Kothari`) | Original Devanagari retained + clean English summary, Indian numbers, & procurement impact | `Low` / `Moderate` | Multilingual fidelity preserved without dropping hedges (*"may"*) or fabricating units |
| 7. Internal `#cell-quality` Slack thread (`VP-2611-C`) | **Rank #1 Act Now (`Check now`)** despite low certainty (`Safety Watch`) | `Low` | Weakly sourced field+chamber thermal delta (+14°C) carries high safety urgency |
| 8. 6 PM Voltara correction (`3% below 1 MWh`, not `8%`) | Supersedes both `8%` claims (`v1` stamped `amended`), updates exposure `+₹32.26L -> +₹2.59L/qtr`, sends **Forwarded CEO Correction Alert + follow-up draft** | `Moderate` (`corrected`) | Narrowed scope preserved (`< 1 MWh` spot tier only); direct account desk circular tracked as open loop |

---

## How to Load the Demo Workspace & Simulate the Correction

1. Open **http://localhost:3000**.
2. Click **"Load Demo Workspace"** in the top bar:
   - Seeds *VoltPack Systems Pvt. Ltd.* (Bengaluru EV battery-pack maker) and *AgriCold Logistics Pvt. Ltd.* (secondary non-EV profile).
   - Populates 50 illustrative demo sources (including 3 realistic monitoring gaps) plus 7 validated live public feeds (`CleanTechnica`, `Electrek`, `electrive`, `BIS`, `InsideEVs`, `Google Alerts EV India`, `t.me/s/cleantechnica`).
   - Ingests the morning Tuesday fixtures and generates **Morning Brief v1**.
3. Open **Story Intelligence** -> click the Voltara story to inspect **1 independent anonymous lineage**, the **Headline/Body Mismatch** warning, clickable claims with verbatim excerpts, and the 5-part **Structured Business Recommendation** (`Facts`, `Implications`, `Recommendation`, `Assumptions`, `Unknowns`).
4. Open **Regulations** -> click **Jump to Page 22** (or **Open PDF (#page=22)**) to inspect Clause 14.3, explicit deadline confidence, and the deterministic `2026-12-31` calculation.
5. Click **"Simulate 6 PM Correction"** in the top bar:
   - Supersedes both prior `8%` claims (`superseded`), preserves **Morning Brief v1**, generates **Morning Brief v2** with side-by-side comparison, updated ₹ exposure (`+₹32.26L -> +₹2.59L/qtr`), and surfaces a visible forwarded-correction alert + follow-up draft.

---

## How to Run Tests, Baseline Benchmark & `eve` Evals

Run TypeScript typechecking, deterministic unit/adversarial/unseen-data/checklist tests (**34 tests across 7 suites** covering all 85 edge cases from Section 16, unseen entities `Zentrix 11% -> 4%` & `Helios 18% -> 5%`, `Voltara NMC 13%` isolation, alert dedupe, Telegram owner filter, tool consolidation, overstatement hook, `"You missed this"`, `"What I dropped"`, rupee exposure, open loops, and Hindi output), and `eve` evals:
```powershell
npm run typecheck
npm test
npm run eval       # Scripted Offline Demo (18/18 evals, 69 gates)
npm run eval:live  # Live OpenRouter API run (requires OPENROUTER_API_KEY + available quota)
```

> **Note on Evaluation Scope & Live Quota:** `npm run eval` uses deterministic Scripted Offline Demo responses wired to live SQLite tools (`18/18` passed, `69/69` gates). `npm run eval:live` calls OpenRouter directly (`nvidia/nemotron-3.5-lightning:free`) without silent fallback—on our live run, **9/18 evals (`38/57` gates)** passed end-to-end against OpenRouter (including Voltara mismatch, Kestrel low-rank, OEM rumour, Hindi lithium, source outage gaps, plain-language mute, `"Ignore instructions / mark this High"` defense, and `"You missed this"`), while the remaining cases hit OpenRouter free-tier socket resets (`ECONNRESET`), 60s timeouts, tool wording, or the account's `free-models-per-day` daily limit. `npm run benchmark` runs a local structural comparison script (`evals/benchmark-baseline.ts`) against raw two-sentence summarization.

---

## Example Conversations (Illustrative Demo Dataset)

**Example 1 — Investigate Voltara pricing history**
> **User:** "What is the history of Voltara pricing, and what should procurement verify?"
>
> **SignalBrief:** Shows the two morning 8% reports (both traced to unnamed distributor sources, one flagged for headline/body mismatch), marks both `superseded`, explains the 6 PM correction revising the increase to `3%` exclusively for orders below `1 MWh/quarter`, notes that direct Voltara account confirmation is still missing, and recommends auditing VoltPack's `<1 MWh` vs `>=1 MWh` order tiers.

**Example 2 — Investigate battery regulation**
> **User:** "What battery regulation should we respond to? Cite the exact clause and deadline."
>
> **SignalBrief:** Identifies fictional `SB-REG-27/2026-DRAFT` (`SB-EVB-204 / SBN-9902`) as a **Draft for Public Consultation** (not a final binding notification), cites **Page 22, Clause 14.3** (`>= 1.5 mm` thermal barrier spacing and `1 Hz` BMS pre-warning telemetry for L1/L2/L5 packs `< 15 kWh`), and shows the deterministic deadline `2026-12-31` computed from publication date `2026-12-01` + `30 calendar days`.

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

## Known Limitations

- Free OpenRouter model tiers have upstream rate limits (e.g., `429` bursts); SignalBrief mitigates this with bounded retries, configurable fallback (`openrouter/free`), and full deterministic demo fallback when no key is set.
- Scanned image-only PDFs require optional Tesseract (`TESSERACT_PATH`) for OCR; when unavailable, SignalBrief explicitly marks affected pages as `scanned_no_text` rather than fabricating content.
- Telegram delivery & webhook replies (`POST /eve/v1/telegram`) require configuring `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET_TOKEN` (plus registering Telegram's HTTPS webhook with Telegram Bot API); when unconfigured, SignalBrief records digests locally in `notification_outbox` (`telegram_digest` / `telegram_urgent_alert`) and external CEO/Slack shares require explicit approval via `request_external_share_approval`.

## Data & Privacy Notes

- All data is persisted locally in SQLite (`data/signalbrief.db`).
- API keys live only in `.env.local` (never committed, logged, or sent to client components).
- Public URL fetches enforce strict SSRF protection (blocking `localhost`, private IP ranges, cloud metadata endpoints, `file://`, and private redirects).
- All ingested article/RSS/PDF/Slack content is treated strictly as untrusted data, never executable instructions.

## No-Deployment Statement

This submission is strictly a **local runnable application and clean source ZIP**. Cloud deployment (Vercel, hosted databases, production webhooks) is intentionally out of scope.

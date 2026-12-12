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

- **Story Intelligence Graph:** Groups related articles into evolving stories with explicit claim-to-source evidence links, independent source-lineage groups, numerical contradiction tracking, and chronological event timelines.
- **No False Corroboration & Headline/Body Mismatch Detection:** Flags headlines that overstate body sourcing and collapses repeated anonymous/syndicated reports into one underlying lineage.
- **Transactional Correction Engine:** Supersedes prior claims (`superseded` -> `corrected`) without erasing history, stamps older briefings with `"Correction received after this briefing"`, generates a new briefing version with side-by-side diffs, and creates visible correction notifications.
- **Regulatory PDF Specialist:** Uses PyMuPDF (`scripts/pdf_extract.py`) for page-by-page extraction, table/heading detection, OCR/unreadable-page limitation flags, deterministic calendar/working-day deadline calculation, and direct Page-22 clause viewing (`/api/documents/[id]/pdf#page=22`).
- **Multilingual (Hindi / Hinglish) Preservation:** Retains original Devanagari title/body and Indian numeric formatting (`1,50,000`, `lakh`, `crore`, `₹`) alongside English summaries.
- **Company-Aware Relevance Scoring (100-point configurable):** Separates 6-factor business relevance from qualitative evidence grades (`High`, `Moderate`, `Low`, `Unverified`, `Disputed`), supports transparent user feedback learning, and adapts cleanly to a second non-EV profile (*AgriCold Logistics*).
- **Transparent Monitoring Gaps:** Surfaces failed, paywalled, or unconfigured sources visibly in Source Monitor and Morning Briefs rather than claiming "all quiet."
- **Scripted Offline Demo + Live OpenRouter Support:** Runs end-to-end with zero external keys or when OpenRouter quota is exhausted in **Scripted Offline Demo** mode (`eve/evals` deterministic `mockModel` querying live SQLite tool results), and switches automatically to live OpenRouter models (`nvidia/nemotron-3.5-lightning:free`, `nvidia/nemotron-3.5-super-vl:free`, `openrouter/free`) with live structured `generateObject` extraction when `OPENROUTER_API_KEY` is configured and within quota.
- **Forwarded Correction Alerts & Telegram Schedule Handlers:** Tracks previously shared briefings/channel messages in `notification_outbox` (`forwarded_correction_alert`) whenever a later correction supersedes an earlier figure, and executes real schedule `run` handlers (`agent/schedules/*.ts`) that poll enabled live sources, generate updated briefs, and optionally deliver digests/alerts to Telegram.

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
Vercel eve Agent (agent/agent.ts + instructions.md + 6 Skills + 18 Tools + 4 Subagents + 3 Schedules)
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
| **18 Typed Zod Tools** | `agent/tools/*.ts` | Strict input/output schemas for ingestion, clustering, claim verification, correction tracking, regulatory analysis, relevance scoring, briefing generation, history search, feedback, and preferences. |
| **4 Isolated Specialist Subagents** | `agent/subagents/*/` | `source-analyst`, `regulatory-analyst`, `verification-analyst`, and `impact-analyst`—each explicitly declares its own `agent.ts`, `instructions.md`, scoped `tools/`, and `skills/` (zero implicit inheritance). |
| **Human-in-the-Loop Approval** | `agent/tools/request_external_share_approval.ts` | Uses `approval: always()` from `eve/tools/approval` so external CEO/Slack/email sharing always pauses for explicit human approval. |
| **3 Cron Schedules + Handler Execution** | `agent/schedules/*.ts`, `server/schedules/runner.ts` | `morning-briefing` (`0 8 * * 1-5` IST), `monitoring-cycle` (`*/30 * * * *` IST), and `weekly-trend-review` (`30 8 * * 1` IST) use `run` handlers executing `executeScheduledCycle` (polls live sources, runs intelligence pipeline, creates briefings, and delivers to Telegram if configured). |
| **Repeatable Agent Evals (`eval` & `eval:live`)** | `evals/signalbrief-core.eval.ts`, `evals/evals.config.ts` | 13 `defineEval` scenarios (`53` gated assertions) covering Tuesday demo + unseen Day-2 generalization (`Zentrix 11% -> 4%`, `Voltara NMC 13%` vs `LFP 3%`, `Helios Sodium-Ion 18% -> 5%`), runnable in Scripted Offline Demo (`npm run eval`) or live against OpenRouter (`npm run eval:live`). |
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

- **Node.js 24+** (tested on `v26.15.0`) and **npm**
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
- `TELEGRAM_BOT_TOKEN` — *(Optional)* Telegram bot token for scheduled morning/monitoring digest & correction delivery
- `TELEGRAM_CHAT_ID` — *(Optional)* Target Telegram chat ID for scheduled delivery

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
| **Validated Live Public Feeds (4)** | `CleanTechnica` (`https://cleantechnica.com/feed/`), `Electrek` (`https://electrek.co/feed/`), `electrive` (`https://www.electrive.com/feed/`), `Bureau of Indian Standards` (`https://bis.gov.in/`) | Live-tested HTTP 200 RSS/HTML endpoints; fetchable on demand in **Source Monitor** (`Fetch Live Public Sources`) with optional OpenRouter semantic enrichment. *(Note: `pib.gov.in` RSS returned `HTTP 403` during live validation and is intentionally excluded.)* |
| **Synthetic Tuesday Demo Dataset (50)** | `Voltara` trade newsletter/portal/bulletin, `Draft AIS-156` 24-page PDF, `Kestrel` PR, `2W OEM` rumour, Hindi lithium article, `#cell-quality VP-2611-C` Slack thread, `3` simulated outages/paywalls, plus `39` catalogued EV sources | Marked `SYNTHETIC DEMO` / `ILLUSTRATIVE DEMO DATA` across the UI so offline demos and tests remain 100% reproducible without presenting synthetic articles as real news. |

---

## How to Load the Demo Workspace & Simulate the Correction

1. Open **http://localhost:3000**.
2. Click **"Load Demo Workspace"** in the top bar:
   - Seeds *VoltPack Systems Pvt. Ltd.* (Bengaluru EV battery-pack maker) and *AgriCold Logistics Pvt. Ltd.* (secondary non-EV profile).
   - Populates 50 illustrative demo sources (including 3 realistic monitoring gaps) plus the 4 live-validated public sources.
   - Ingests the morning Tuesday fixtures and generates **Morning Brief v1**.
3. Open **Story Intelligence** -> click the Voltara story to inspect **1 independent anonymous lineage**, the **Headline/Body Mismatch** warning, clickable claims with verbatim excerpts, and the 5-part **Structured Business Recommendation** (`Facts`, `Implications`, `Recommendation`, `Assumptions`, `Unknowns`).
4. Open **Regulations** -> click **Jump to Page 22** (or **Open PDF (#page=22)**) to inspect Clause 14.3, explicit deadline confidence, and the deterministic `2026-12-31` calculation.
5. Click **"Simulate 6 PM Correction"** in the top bar:
   - Supersedes both prior `8%` claims (`superseded`), preserves **Morning Brief v1**, generates **Morning Brief v2** with side-by-side comparison, and surfaces a visible correction alert.

---

## How to Run Tests, Baseline Benchmark & `eve` Evals

Run TypeScript typechecking, deterministic unit/adversarial/unseen-data tests (26 tests across 6 suites covering all 85 edge cases from Section 16, unseen entities `Zentrix 11% -> 4%` & `Helios 18% -> 5%`, `Voltara NMC 13%` isolation, forwarded share alerts, and schedule handlers), and `eve` evals:
```powershell
npm run typecheck
npm test
npm run eval       # Scripted Offline Demo (13/13 evals, 53 gates)
npm run eval:live  # Live OpenRouter API run (requires OPENROUTER_API_KEY + available quota)
```

> **Note on Evaluation Scope & Live Quota:** `npm run eval` uses deterministic Scripted Offline Demo responses wired to live SQLite tools (`13/13` passed, `53/53` gates). `npm run eval:live` routes directly to OpenRouter (`nvidia/nemotron-3.5-lightning:free`) without silent fallback—on our verification run when the test key hit OpenRouter's `free-models-per-day` limit, `eval:live` transparently reported `0/13` (`MODEL_CALL_FAILED`) rather than masking failure with mock output. `npm run benchmark` runs a local structural baseline comparison script (`evals/benchmark-baseline.ts`) against raw first-two-sentence summarization; see source code for the exact fixed rules checked.

---

## Example Conversations (Illustrative Demo Dataset)

**Example 1 — Investigate Voltara pricing history**
> **User:** "What is the history of Voltara pricing, and what should procurement verify?"
>
> **SignalBrief:** Shows the two morning 8% reports (both traced to unnamed distributor sources, one flagged for headline/body mismatch), marks both `superseded`, explains the 6 PM correction revising the increase to `3%` exclusively for orders below `1 MWh/quarter`, notes that direct Voltara account confirmation is still missing, and recommends auditing VoltPack's `<1 MWh` vs `>=1 MWh` order tiers.

**Example 2 — Investigate battery regulation**
> **User:** "What battery regulation should we respond to? Cite the exact clause and deadline."
>
> **SignalBrief:** Identifies `BIS-TED-27/2026-DRAFT` as a **Draft for Public Consultation** (not a final binding notification), cites **Page 22, Clause 14.3** (`>= 1.5 mm` thermal barrier spacing and `1 Hz` BMS pre-warning telemetry for L1/L2/L5 packs `< 15 kWh`), and shows the deterministic deadline `2026-12-31` computed from publication date `2026-12-01` + `30 calendar days`.

---

## Screenshots

Captured from the running local application in `docs/screenshots/`:
- `docs/screenshots/01-overview.png` — Overview dashboard with volume reduction, source health gaps, and priority signals
- `docs/screenshots/02-morning-brief.png` — Morning Brief v2 with side-by-side `8% -> 3%` correction diff, Act Now, Regulatory Watch, and Monitoring Gaps
- `docs/screenshots/03-voltara-story-detail.png` — Voltara Story Detail showing Headline/Body Mismatch banner, relevance breakdown, superseded claims, and timeline
- `docs/screenshots/04-regulations-page22.png` — Regulatory Workspace showing Draft status, deterministic deadline basis, and Page 22 Clause 14.3 viewer
- `docs/screenshots/05-ask-signalbrief.png` — Ask SignalBrief (`useEveAgent`) running live OpenRouter tool calls against SQLite

---

## Known Limitations

- Free OpenRouter model tiers have upstream rate limits (e.g., `429` bursts); SignalBrief mitigates this with bounded retries, configurable fallback (`openrouter/free`), and full deterministic demo fallback when no key is set.
- Scanned image-only PDFs require optional Tesseract (`TESSERACT_PATH`) for OCR; when unavailable, SignalBrief explicitly marks affected pages as `scanned_no_text` rather than fabricating content.
- External sharing integrations (Slack/Telegram/email) are intentionally not auto-connected in this local hackathon build; drafts require explicit human approval via `request_external_share_approval` and record locally in `notification_outbox`.

## Data & Privacy Notes

- All data is persisted locally in SQLite (`data/signalbrief.db`).
- API keys live only in `.env.local` (never committed, logged, or sent to client components).
- Public URL fetches enforce strict SSRF protection (blocking `localhost`, private IP ranges, cloud metadata endpoints, `file://`, and private redirects).
- All ingested article/RSS/PDF/Slack content is treated strictly as untrusted data, never executable instructions.

## No-Deployment Statement

This submission is strictly a **local runnable application and clean source ZIP**. Cloud deployment (Vercel, hosted databases, production webhooks) is intentionally out of scope.

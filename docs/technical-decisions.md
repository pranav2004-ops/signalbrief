# SignalBrief Technical Decisions

Recorded during Phase 0 research and throughout implementation.

## 1. Runtime & Framework Versions (Verified at Implementation Time)

- **Node.js**: `v26.15.0` (satisfies `eve` requirement `>= 24`).
- **npm / npx**: `11.21.3` (note: on Windows PowerShell with restricted script execution policy, invoke `npm.cmd` and `npx.cmd`).
- **Python**: `3.12.10` (`pip 25.0.1`) for optional PDF/OCR document extraction utilities.
- **Vercel `eve`**: `1.11.0` (`^1.11.0`) — owns agent orchestration, tools, skills, subagents, schedules, evals, and HTTP/session streaming. No LangChain, LangGraph, or CrewAI.
- **AI SDK**: `ai@7.1.5` (`^7.0.172`).
- **Zod**: `4.6.7`.
- **TypeScript**: `7.0.2` (strict mode).
- **Local Sandbox**: `just-bash` installed as a devDependency so `eve dev` and `eve eval` run deterministically on Windows without attempting runtime `npm install`. (Note: `HostSandbox` is POSIX-only; `JustBashSandbox` / `DefaultSandbox` works on Windows).

## 2. OpenRouter Provider & Missing-Key Fallback

- **Provider Package**: `@ai-sdk/openai-compatible@3.0.105` (verified peer/dependency match with `ai@7.1.5`: `@ai-sdk/provider@4.0.40`, `@ai-sdk/provider-utils@5.0.92`).
- **Endpoint**: `OPENROUTER_BASE_URL` defaults to `https://openrouter.ai/api/v1` using `createOpenAICompatible({ name: "openrouter", baseURL, apiKey, includeUsage: true })`.
- **Verified Free Models (checked against `https://openrouter.ai/api/v1/models` and live-probed on 2026-12-12)**:
  - `SIGNALBRIEF_MODEL` default: `nvidia/nemotron-3.5-lightning:free` (1M context, live-verified `200 OK` with `eve` tool calling).
  - `SIGNALBRIEF_REASONING_MODEL` default: `nvidia/nemotron-3.5-super-vl:free` (1M context, live-verified `200 OK` with `tools`, `response_format`, `reasoning`).
  - `SIGNALBRIEF_FALLBACK_MODEL` default: `openrouter/free` (200K context, live-verified `200 OK` OpenRouter free auto-router).
  - *(Note: `google/gemma-4-26b-a4b-it:free` and `google/gemma-4-31b-it:free` returned upstream `429` rate limits during live probing, so Nemotron 3.5 free + `openrouter/free` were selected as reliable defaults.)*
- **Missing API Key Fallback**: When `OPENROUTER_API_KEY` is absent (or `SIGNALBRIEF_DEMO_MODE=mock`), `resolveSignalBriefModel` returns `mockModel` from `eve/evals`, allowing the real `eve` runtime, tools, and session loop to run deterministically without external credentials.
- **Error Handling**: Explicit classification and non-retryable handling for `401` (invalid key), `402` (credits), `403` (disabled key), `404` (model unavailable), and bounded exponential backoff + jitter only for transient errors (`408`, `429`, `5xx`, malformed responses).

## 3. Database & Persistence Strategy

- **SQLite Engine**: Node.js `v26.15.0` built-in `node:sqlite` (`DatabaseSync`).
  - **Why**: Zero native C++ addon compilation (`node-gyp`) required on Windows, full synchronous transactional support (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`), foreign-key enforcement (`PRAGMA foreign_keys = ON`), WAL mode (`PRAGMA journal_mode = WAL`), and clean migration runner.
- **Timestamps**: Stored in UTC ISO 8601 format (`YYYY-MM-DDTHH:mm:ss.sssZ`), rendered in the user's configured IANA timezone (default `Asia/Kolkata`).

## 4. `eve` Architecture Choices (from Installed v1.11.0 Docs)

- **Root Agent**: `agent/agent.ts` (`defineAgent` with `modelContextWindowTokens: 200_000` for custom OpenRouter provider).
- **HTTP Channel**: `agent/channels/eve.ts` using `localDev()` with `allowToolStubs: true` and `allowAgentInfo: true` in local development, plus safe local session handling for Next.js.
- **Subagents**: `agent/subagents/<name>/agent.ts` — isolated per `node_modules/eve/docs/subagents/index.mdx` (each explicitly declares its own `instructions.md`, `tools/`, and `skills/`).
- **Schedules**: `agent/schedules/` with explicit `timezone: "Asia/Kolkata"` where required, plus local dev dispatch route `POST /eve/v1/dev/schedules/:scheduleId` and UI "Run now" controls.
- **Human-in-the-Loop**: `request_external_share_approval` tool uses `approval: always()` from `eve/tools/approval` so external sharing cannot execute without explicit human approval.
- **Next.js Integration**: `eve/next` (`withEve`) with Next.js 16 + React 19, keeping `/eve/v1/*` proxied to the `eve` service and `useEveAgent` in React client components.

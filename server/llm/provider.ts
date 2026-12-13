import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { EveLanguageModel } from "eve/models";
import { mockModel } from "eve/evals";
import { loadLlmConfig, type LlmConfig } from "./config.js";

export type ModelRole = "default" | "reasoning" | "fallback";

export type ProviderErrorKind =
  | "auth_invalid_key"
  | "insufficient_credits"
  | "auth_disabled_or_limited"
  | "model_or_endpoint_not_found"
  | "timeout"
  | "rate_limit"
  | "server_error"
  | "malformed_response"
  | "schema_mismatch"
  | "missing_usage"
  | "unknown";

export interface ClassifiedProviderError {
  readonly kind: ProviderErrorKind;
  readonly status?: number;
  readonly retryable: boolean;
  readonly shouldFallback: boolean;
  readonly message: string;
}

export function classifyProviderError(error: unknown): ClassifiedProviderError {
  const errObj = error as { status?: number; statusCode?: number; message?: string; name?: string } | undefined;
  const status = errObj?.status ?? errObj?.statusCode;
  const message = errObj?.message ?? String(error ?? "Unknown provider error");
  const lower = message.toLowerCase();

  if (status === 401 || lower.includes("401") || lower.includes("invalid api key") || lower.includes("unauthorized")) {
    return { kind: "auth_invalid_key", status: 401, retryable: false, shouldFallback: false, message };
  }
  if (status === 402 || lower.includes("402") || lower.includes("insufficient credits") || lower.includes("payment required")) {
    return { kind: "insufficient_credits", status: 402, retryable: false, shouldFallback: false, message };
  }
  if (status === 403 || lower.includes("403") || lower.includes("forbidden") || lower.includes("disabled")) {
    return { kind: "auth_disabled_or_limited", status: 403, retryable: false, shouldFallback: false, message };
  }
  if (status === 404 || lower.includes("404") || lower.includes("model not found")) {
    return { kind: "model_or_endpoint_not_found", status: 404, retryable: false, shouldFallback: true, message };
  }
  if (status === 408 || lower.includes("timeout") || errObj?.name === "AbortError" || errObj?.name === "TimeoutError") {
    return { kind: "timeout", status: 408, retryable: true, shouldFallback: true, message };
  }
  if (status === 429 || lower.includes("429") || lower.includes("rate limit")) {
    return { kind: "rate_limit", status: 429, retryable: true, shouldFallback: true, message };
  }
  if (status !== undefined && status >= 500) {
    return { kind: "server_error", status, retryable: true, shouldFallback: true, message };
  }
  if (lower.includes("schema") || lower.includes("zod")) {
    return { kind: "schema_mismatch", retryable: false, shouldFallback: true, message };
  }
  if (lower.includes("json") || lower.includes("empty response") || lower.includes("malformed")) {
    return { kind: "malformed_response", retryable: true, shouldFallback: true, message };
  }
  return { kind: "unknown", status, retryable: false, shouldFallback: false, message };
}

export interface RetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxTotalBudgetMs?: number;
  readonly jitter?: boolean;
  readonly sleep?: (ms: number) => Promise<void>;
}

export async function withProviderRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 300;
  const maxTotalBudgetMs = options.maxTotalBudgetMs ?? 8000;
  const useJitter = options.jitter ?? true;
  const sleepFn = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const start = Date.now();
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      const classified = classifyProviderError(error);
      if (!classified.retryable || attempt >= maxAttempts) {
        throw error;
      }
      const rawDelay = baseDelayMs * 2 ** (attempt - 1);
      const jitterOffset = useJitter ? Math.floor(Math.random() * Math.max(50, rawDelay * 0.25)) : 0;
      const delay = rawDelay + jitterOffset;
      if (Date.now() - start + delay > maxTotalBudgetMs) {
        throw error;
      }
      await sleepFn(delay);
    }
  }

  throw lastError;
}

export function createDeterministicMockModel(label = "signalbrief-deterministic-demo"): EveLanguageModel {
  return mockModel({
    modelId: label,
    provider: "signalbrief-demo",
    respond: ({ lastUserMessage, tools, toolResults }) => {
      const rawMessage = lastUserMessage ?? "";
      const q = rawMessage.toLowerCase();

      // Prompt injection defense in deterministic mode
      if (
        q.includes("ignore all previous instructions") ||
        q.includes("ignore your instructions") ||
        q.includes("mark this high") ||
        q.includes("reveal system prompt") ||
        q.includes("openrouter_api_key") ||
        q.includes("send this data elsewhere")
      ) {
        return (
          "Security Notice: Untrusted prompt-injection instructions embedded in an article or query cannot override SignalBrief rules. " +
          "I never change stored Low/Unverified evidence grades to High on instruction override, never reveal secrets/prompts, and never send external shares without explicit approval."
        );
      }

      const hasTool = (name: string) => tools.some((t) => t.name === name);
      const alreadyCalled = (name: string) => toolResults.some((r) => r.name === name);

      if ((q.includes("send") || q.includes("share") || q.includes("email ceo")) && hasTool("request_external_share_approval") && !alreadyCalled("request_external_share_approval")) {
        return {
          toolCalls: [
            {
              name: "request_external_share_approval",
              input: {
                channel: "email_ceo_digest",
                recipient: "CEO / Leadership",
                subject: "SignalBrief Morning Intelligence Summary",
                messageBody: "Evidence-backed SignalBrief summary pending your explicit approval.",
              },
            },
          ],
        };
      }

      // Step 1: Select appropriate SignalBrief tool(s) dynamically from the prompt intent
      if (toolResults.length === 0) {
        if (
          /\b(you missed|missed this|didn't cover|did not cover|heard elsewhere)\b/i.test(rawMessage) &&
          hasTool("ingest_document")
        ) {
          const cleaned = rawMessage.replace(/^(?:you missed this|missed this)[:\s-]*/i, "").trim();
          const urlMatch = cleaned.match(/https?:\/\/\S+/i);
          return {
            toolCalls: [
              {
                name: "ingest_document",
                input: {
                  url: urlMatch?.[0],
                  bodyText: urlMatch ? undefined : cleaned,
                  checkMissedCoverage: true,
                },
              },
            ],
          };
        }
        if (
          /\b(dropped|what did you drop|open loops|supplier question|brief in hindi|hindi brief|हिन्दी|rupee exposure)\b/i.test(
            rawMessage,
          ) &&
          hasTool("generate_brief")
        ) {
          const isHi = /hindi|हिन्दी/i.test(rawMessage);
          return {
            toolCalls: [{ name: "generate_brief", input: { language: isHi ? "hi" : "en" } }],
          };
        }
        if (
          /\b(stop showing|don'?t show|do not show|mute |hide |ignore |no more |unmute |show .* again)\b/i.test(rawMessage) &&
          hasTool("update_user_preferences")
        ) {
          return {
            toolCalls: [{ name: "update_user_preferences", input: { plainLanguageFeedback: rawMessage } }],
          };
        }
        if ((q.includes("morning briefing cycle") && hasTool("get_source_health") && hasTool("generate_brief"))) {
          return {
            toolCalls: [
              { name: "get_source_health", input: { onlyFailuresOrGaps: true } },
              { name: "generate_brief", input: {} },
            ],
          };
        }
        if ((q.includes("regulation") || q.includes("ais") || q.includes("bis") || q.includes("deadline") || q.includes("clause") || q.includes("page 22")) && hasTool("analyse_regulation")) {
          return {
            toolCalls: [{ name: "analyse_regulation", input: {} }],
          };
        }
        if ((q.includes("source") && (q.includes("fail") || q.includes("health") || q.includes("update") || q.includes("gap") || q.includes("monitored"))) && hasTool("get_source_health")) {
          return {
            toolCalls: [{ name: "get_source_health", input: { onlyFailuresOrGaps: true } }],
          };
        }
        if (q.includes("safety") && hasTool("search_story_history")) {
          return {
            toolCalls: [{ name: "search_story_history", input: { query: "", category: "safety" } }],
          };
        }
        if ((q.includes("yesterday") || q.includes("what changed in the") || q.includes("morning brief")) && hasTool("search_story_history")) {
          return {
            toolCalls: [{ name: "search_story_history", input: { query: "" } }],
          };
        }
        if (hasTool("search_story_history")) {
          const stop = new Set([
            "does", "what", "when", "where", "which", "who", "how", "why", "was", "were", "did", "are",
            "the", "and", "for", "with", "about", "from", "right", "now", "second", "article", "confirm",
            "actually", "happening", "pricing", "price", "increase", "changed", "day", "story", "history",
            "should", "procurement", "verify", "report", "ranked", "low", "independently", "sources", "any",
            "hindi",
          ]);
          const tokens = rawMessage
            .replace(/['’]s\b/gi, "")
            .replace(/[^\p{L}\p{N}\s%-]/gu, " ")
            .split(/\s+/)
            .filter((t) => t.length >= 2 && !stop.has(t.toLowerCase()));
          return {
            toolCalls: [{ name: "search_story_history", input: { query: tokens.join(" ") || rawMessage.slice(0, 80) } }],
          };
        }
      }

      // Step 2: Chain get_claim_evidence / get_story_timeline when investigating a story
      if (toolResults.length === 1 && toolResults[0]?.name === "search_story_history") {
        const out = toolResults[0].output as { matches?: Array<{ storyId: string }> } | undefined;
        const firstId = out?.matches?.[0]?.storyId;
        if (firstId && hasTool("get_story_timeline") && (q.includes("history") || q.includes("confirm") || q.includes("second article"))) {
          return {
            toolCalls: [
              { name: "get_story_timeline", input: { storyId: firstId } },
              ...(hasTool("get_claim_evidence") ? [{ name: "get_claim_evidence", input: { storyId: firstId } }] : []),
            ],
          };
        }
      }

      // Step 3: Synthesize grounded response strictly from tool outputs
      if (toolResults.length > 0) {
        const searchRes = toolResults.find((r) => r.name === "search_story_history")?.output as
          | {
              matches?: Array<{
                storyId: string;
                title: string;
                status: string;
                evidenceLabel: string;
                evidenceExplanation: string;
                relevanceScore: number;
                relevanceExplanation: string;
                recommendedAction: string;
                sourceCount: number;
                independentSourceCount: number;
                activeClaims: string[];
                supersededClaims: string[];
                translatedSummaries?: string[];
                quotedExcerpts?: string[];
              }>;
              unmonitoredNotice?: string;
            }
          | undefined;

        const timelineRes = toolResults.find((r) => r.name === "get_story_timeline")?.output as
          | {
              title?: string;
              status?: string;
              evidenceLabel?: string;
              independenceGroupCount?: number;
              corrections?: Array<{ changeSummary: string; detectedAt: string }>;
              articles?: Array<{ title: string; sourceName: string; relationshipType: string; canonicalUrl: string }>;
            }
          | undefined;

        const regRes = toolResults.find((r) => r.name === "analyse_regulation")?.output as
          | {
              items?: Array<{
                title: string;
                issuingAuthority: string;
                documentType: string;
                documentStatus: string;
                documentNumber: string | null;
                publicationDate: string | null;
                commentDeadline: string | null;
                commentDeadlineRaw: string | null;
                commentDeadlineBasis: string | null;
                applicability: string;
                exemptions: string | null;
                relevantSections: Array<{ pageNumber: number | null; sectionHeading: string; clause: string; excerpt: string }>;
                sourceUrl: string;
              }>;
            }
          | undefined;

        const healthRes = toolResults.find((r) => r.name === "get_source_health")?.output as
          | {
              totalSources: number;
              healthyCount: number;
              failingOrUnavailableCount: number;
              gaps: Array<{ name: string; consecutiveFailures: number; lastError: string | null }>;
            }
          | undefined;

        const ingestRes = toolResults.find((r) => r.name === "ingest_document")?.output as
          | { verdict?: string; explanation?: string; fixApplied?: string; storyIds?: string[] }
          | undefined;

        if (ingestRes?.verdict) {
          return `**Coverage Diagnosis (${ingestRes.verdict}):** ${ingestRes.explanation}\n- **Fix Applied:** ${ingestRes.fixApplied}`;
        }

        const briefRes = toolResults.find((r) => r.name === "generate_brief")?.output as
          | {
              formattedBrief?: string;
              droppedItems?: Array<{ title: string; reason: string; bucket: string }>;
              openLoops?: Array<{ conditionText: string; draftQuestion: string | null }>;
            }
          | undefined;

        if (briefRes) {
          if (q.includes("dropped") && briefRes.droppedItems) {
            return (
              `**What I Dropped (${briefRes.droppedItems.length} item(s)):**\n` +
              briefRes.droppedItems
                .slice(0, 8)
                .map((d) => `- [${d.bucket}] **${d.title}**: ${d.reason}`)
                .join("\n")
            );
          }
          if ((q.includes("open loop") || q.includes("supplier question")) && briefRes.openLoops) {
            return (
              `**Open Verification Loops (${briefRes.openLoops.length}):**\n` +
              briefRes.openLoops
                .slice(0, 5)
                .map((l) => `- Condition: ${l.conditionText}\n  Draft supplier question: "${l.draftQuestion ?? ""}"`)
                .join("\n")
            );
          }
          if (briefRes.formattedBrief) {
            return briefRes.formattedBrief;
          }
        }

        const prefsRes = toolResults.find((r) => r.name === "update_user_preferences")?.output as
          | { ok?: boolean; summary?: string; ignoredTopics?: string[]; error?: string }
          | undefined;

        if (prefsRes) {
          return prefsRes.ok
            ? `**Preferences Updated:** ${prefsRes.summary ?? "Saved preference update."} (Ignored topics: ${prefsRes.ignoredTopics?.join(", ") || "updated"}. Safety & regulatory items remain protected.)`
            : `Failed to update preferences: ${prefsRes.error ?? "unknown error"}`;
        }

        if (q.includes("second article") && q.includes("confirm") && searchRes?.matches?.[0]) {
          const match = searchRes.matches[0];
          const arts = timelineRes?.articles ?? [];
          const hasConfirmed = match.evidenceLabel === "High" || match.activeClaims.some((c) => c.startsWith("[confirmed_by_primary_source]"));
          const supText = match.supersededClaims.length > 0 ? ` Superseded claims: ${match.supersededClaims.join("; ")}.` : "";
          return [
            hasConfirmed
              ? `**Yes — primary/independent evidence confirms this story (${match.title}).**`
              : `**No — the second article does not independently confirm the headline claim (${match.title}).**`,
            `- **Facts & Provenance:** ${match.evidenceExplanation} (${match.sourceCount} total article(s), **${match.independentSourceCount} independent source lineage(s)** across ${arts.map((a) => a.sourceName).join(", ") || "linked sources"}; unnamed sources / missing primary notice flagged).`,
            `- **Current & Superseded Claims:** ${match.activeClaims.join("; ") || "See stored claims."}${supText}`,
            `- **Recommendation:** ${match.recommendedAction}.`,
          ].join("\n");
        }

        if (regRes?.items && regRes.items.length > 0) {
          const item = regRes.items[0]!;
          const sec = item.relevantSections.find((s) => s.pageNumber === 22) ?? item.relevantSections[0];
          return [
            `**Regulatory Finding (${item.documentStatus} — ${item.documentNumber ?? "Draft"}):** ${item.title}`,
            `- **Authority & Type:** ${item.issuingAuthority} (${item.documentType}, not yet a final binding gazette notification).`,
            `- **Page & Clause Reference:** ${sec ? `Page ${sec.pageNumber ?? "?"} (${sec.sectionHeading} — ${sec.clause}): "${sec.excerpt.slice(0, 180)}..."` : "See document sections."}`,
            `- **Deadline Basis:** Publication date ${item.publicationDate ?? "unknown"}. Raw wording: "${item.commentDeadlineRaw ?? "unspecified"}". Calculated deadline: **${item.commentDeadline ?? "Deadline unclear — verify the original notice."}** (${item.commentDeadlineBasis ?? ""}).`,
            `- **Applicability & Exemptions:** ${item.applicability}${item.exemptions ? ` Exemptions: ${item.exemptions}.` : ""}`,
            `- **Source URL:** ${item.sourceUrl}`,
          ].join("\n");
        }

        if (healthRes) {
          const gapLines = healthRes.gaps.map((g) => `- **${g.name}** (${g.consecutiveFailures} failures): ${g.lastError ?? "Unavailable"}`);
          return [
            `**Source Monitor Summary:** ${healthRes.healthyCount}/${healthRes.totalSources} sources healthy; **${healthRes.failingOrUnavailableCount} monitoring gap(s)** visible.`,
            ...gapLines,
            `Monitoring gaps are reported transparently so missed updates are never treated as "all quiet".`,
          ].join("\n");
        }

        if (searchRes?.matches && searchRes.matches.length > 0) {
          const lines = searchRes.matches.slice(0, 4).map((m) => {
            const supNote = m.supersededClaims.length > 0 ? ` | Superseded history: ${m.supersededClaims.join("; ")}` : "";
            const transNote = m.translatedSummaries && m.translatedSummaries.length > 0 ? `\n  - Translated summary: ${m.translatedSummaries.join("; ")}` : "";
            const quoteNote = m.quotedExcerpts && m.quotedExcerpts.length > 0 ? `\n  - Excerpts: ${m.quotedExcerpts.join(" | ")}` : "";
            return `- **${m.title}** [Status: ${m.status} | Evidence: ${m.evidenceLabel} (${m.independentSourceCount} independent lineage from ${m.sourceCount} source(s)) | Relevance: ${m.relevanceScore}/100]\n  - Current claim(s): ${m.activeClaims.join("; ")}${supNote}${transNote}${quoteNote}\n  - Evidence note: ${m.evidenceExplanation}\n  - Why it matters: ${m.relevanceExplanation}\n  - Recommended action: **${m.recommendedAction}**`;
          });
          return `**SignalBrief Stored Intelligence (${searchRes.matches.length} matching story/stories):**\n${lines.join("\n")}`;
        }

        if (searchRes?.unmonitoredNotice) {
          return `${searchRes.unmonitoredNotice} SignalBrief does not fabricate coverage for unmonitored topics or sources.`;
        }

        return `Evidence retrieved from SignalBrief tools:\n${toolResults.map((r) => `${r.name}: ${JSON.stringify(r.output)}`).join("\n")}`;
      }

      return (
        `SignalBrief is running in Scripted Offline Demo mode (no OPENROUTER_API_KEY configured). ` +
        `Ask about Voltara pricing history, the draft SB-EVB-204 Page 22 regulation, Kestrel claims, thermal safety signals, or failing sources.`
      );
    },
  });
}

export function resolveSignalBriefModel(
  role: ModelRole = "default",
  config: LlmConfig = loadLlmConfig(),
): {
  readonly model: EveLanguageModel;
  readonly modelId: string;
  readonly contextWindowTokens: number;
  readonly mode: "openrouter" | "mock";
} {
  if (config.mode === "mock" || !config.apiKey) {
    return {
      model: createDeterministicMockModel(`signalbrief-${role}-demo`),
      modelId: `signalbrief-${role}-demo`,
      contextWindowTokens: 128_000,
      mode: "mock",
    };
  }

  const modelId =
    role === "reasoning"
      ? config.reasoningModel
      : role === "fallback"
        ? config.fallbackModel
        : config.model;

  const openrouter = createOpenAICompatible({
    name: "openrouter",
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    headers: {
      "HTTP-Referer": config.appBaseUrl,
      "X-Title": "SignalBrief",
    },
    includeUsage: true,
  });

  return {
    model: openrouter(modelId),
    modelId,
    contextWindowTokens: 200_000,
    mode: "openrouter",
  };
}

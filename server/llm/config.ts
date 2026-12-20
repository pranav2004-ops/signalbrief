import { z } from "zod";

export const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const DEFAULT_SIGNALBRIEF_MODEL = "nvidia/nemotron-3.5-lightning:free";
export const DEFAULT_SIGNALBRIEF_REASONING_MODEL = "nvidia/nemotron-3.5-super-vl:free";
export const DEFAULT_SIGNALBRIEF_FALLBACK_MODEL = "openrouter/free";

const LlmEnvSchema = z.object({
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().optional(),
  SIGNALBRIEF_MODEL: z.string().min(1).optional(),
  SIGNALBRIEF_REASONING_MODEL: z.string().min(1).optional(),
  SIGNALBRIEF_FALLBACK_MODEL: z.string().min(1).optional(),
  SIGNALBRIEF_DEMO_MODE: z.string().optional(),
  APP_BASE_URL: z.string().url().optional(),
});

export interface LlmConfig {
  readonly mode: "openrouter" | "mock";
  readonly hasApiKey: boolean;
  readonly apiKey?: string;
  readonly baseURL: string;
  readonly model: string;
  readonly reasoningModel: string;
  readonly fallbackModel: string;
  readonly appBaseUrl: string;
  readonly warnings: readonly string[];
}

export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const warnings: string[] = [];
  const parsed = LlmEnvSchema.safeParse({
    OPENROUTER_API_KEY: env.OPENROUTER_API_KEY?.trim() || undefined,
    OPENROUTER_BASE_URL: env.OPENROUTER_BASE_URL?.trim() || undefined,
    SIGNALBRIEF_MODEL: env.SIGNALBRIEF_MODEL?.trim() || undefined,
    SIGNALBRIEF_REASONING_MODEL: env.SIGNALBRIEF_REASONING_MODEL?.trim() || undefined,
    SIGNALBRIEF_FALLBACK_MODEL: env.SIGNALBRIEF_FALLBACK_MODEL?.trim() || undefined,
    SIGNALBRIEF_DEMO_MODE: env.SIGNALBRIEF_DEMO_MODE?.trim() || undefined,
    APP_BASE_URL: env.APP_BASE_URL?.trim() || undefined,
  });

  const data = parsed.success ? parsed.data : {};
  if (!parsed.success) {
    warnings.push("Some LLM environment variables failed validation; falling back to safe defaults.");
  }

  const apiKey = data.OPENROUTER_API_KEY;
  const forceMock = data.SIGNALBRIEF_DEMO_MODE === "mock";
  const hasApiKey = Boolean(apiKey && apiKey.length > 0);
  const mode: "openrouter" | "mock" = hasApiKey && !forceMock ? "openrouter" : "mock";

  if (!hasApiKey) {
    warnings.push("OPENROUTER_API_KEY is not configured; SignalBrief agent running in deterministic mock/demo mode.");
  }

  const vercelOrigin = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
    ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
    : env.VERCEL_URL?.trim()
      ? `https://${env.VERCEL_URL.trim()}`
      : undefined;

  return {
    mode,
    hasApiKey,
    apiKey: mode === "openrouter" ? apiKey : undefined,
    baseURL: data.OPENROUTER_BASE_URL ?? DEFAULT_OPENROUTER_BASE_URL,
    model: data.SIGNALBRIEF_MODEL ?? DEFAULT_SIGNALBRIEF_MODEL,
    reasoningModel: data.SIGNALBRIEF_REASONING_MODEL ?? DEFAULT_SIGNALBRIEF_REASONING_MODEL,
    fallbackModel: data.SIGNALBRIEF_FALLBACK_MODEL ?? DEFAULT_SIGNALBRIEF_FALLBACK_MODEL,
    appBaseUrl: data.APP_BASE_URL ?? vercelOrigin ?? "http://localhost:3000",
    warnings,
  };
}

export function summarizeLlmConfigSafe(config: LlmConfig): Record<string, unknown> {
  return {
    mode: config.mode,
    hasApiKey: config.hasApiKey,
    baseURL: config.baseURL,
    model: config.model,
    reasoningModel: config.reasoningModel,
    fallbackModel: config.fallbackModel,
    warnings: config.warnings,
  };
}

import { defineAgent } from "eve";
import { resolveSignalBriefModel } from "../../../server/llm/provider.js";

const resolved = resolveSignalBriefModel("default");

export default defineAgent({
  description:
    "Specialist subagent for scoring business relevance against the active organization profile, evaluating financial/procurement/compliance/safety implications, and recommending controlled verification steps.",
  model: resolved.model,
  modelContextWindowTokens: resolved.contextWindowTokens,
});

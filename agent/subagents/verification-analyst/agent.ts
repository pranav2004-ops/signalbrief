import { defineAgent } from "eve";
import { resolveSignalBriefModel } from "../../../server/llm/provider.js";

const resolved = resolveSignalBriefModel("reasoning");

export default defineAgent({
  description:
    "Specialist subagent for mapping atomic claims to source evidence, detecting shared anonymous/syndicated source lineage, identifying independent corroboration, comparing numerical figures, and handling corrections and retractions.",
  model: resolved.model,
  modelContextWindowTokens: resolved.contextWindowTokens,
});

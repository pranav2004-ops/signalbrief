import { defineAgent } from "eve";
import { resolveSignalBriefModel } from "../server/llm/provider.js";

const resolved = resolveSignalBriefModel("default");

export default defineAgent({
  model: resolved.model,
  modelContextWindowTokens: resolved.contextWindowTokens,
});

import { defineAgent } from "eve";
import { resolveSignalBriefModel } from "../../../server/llm/provider.js";

const resolved = resolveSignalBriefModel("default");

export default defineAgent({
  description:
    "Specialist subagent for classifying incoming documents, extracting metadata and language (including Hindi/Hinglish), detecting press releases vs news vs social rumours, comparing headline vs body, and flagging missing text or paywalls.",
  model: resolved.model,
  modelContextWindowTokens: resolved.contextWindowTokens,
});

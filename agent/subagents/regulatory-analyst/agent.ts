import { defineAgent } from "eve";
import { resolveSignalBriefModel } from "../../../server/llm/provider.js";

const resolved = resolveSignalBriefModel("reasoning");

export default defineAgent({
  description:
    "Specialist subagent for classifying regulatory documents (draft, consultation, final, amendment, withdrawn), extracting exact page/clause citations, validating applicability/exemptions, and calculating deadlines deterministically.",
  model: resolved.model,
  modelContextWindowTokens: resolved.contextWindowTokens,
});

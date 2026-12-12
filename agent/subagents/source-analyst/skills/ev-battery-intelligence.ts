import { defineSkill } from "eve/skills";
import { loadRootSkillMarkdown } from "../../../lib/load-skill.js";

export default defineSkill(loadRootSkillMarkdown("ev-battery-intelligence"));

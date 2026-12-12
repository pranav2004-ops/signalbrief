import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function loadRootSkillMarkdown(skillName: string): { description: string; content: string } {
  const filePath = resolve(process.cwd(), "agent", "skills", skillName, "SKILL.md");
  const raw = readFileSync(filePath, "utf8");
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { description: `Procedure for ${skillName}`, content: raw };
  }
  const frontmatter = match[1] ?? "";
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
  return {
    description: descMatch ? descMatch[1]!.trim() : `Procedure for ${skillName}`,
    content: (match[2] ?? "").trim(),
  };
}

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface Skill {
  name: string;
  description: string;
  path: string; // relative to the project folder, ready for the read tool
}

/**
 * Reads the `name: value` lines between the two --- lines at the top of a file.
 * Handles one-line values only, which is all a skill needs.
 */
function parseFrontmatter(text: string): Record<string, string> {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const colon = line.indexOf(":"); // the first one, so a description can contain colons
    if (colon === -1) continue;
    const value = line.slice(colon + 1).trim();
    fields[line.slice(0, colon).trim()] = value.replace(/^(["'])(.*)\1$/, "$2");
  }
  return fields;
}

/** Finds every skills/<folder>/SKILL.md. A broken skill is reported and skipped. */
export async function findSkills(root: string, warn: (message: string) => void): Promise<Skill[]> {
  const folders = await readdir(join(root, "skills")).catch(() => []); // no skills folder is fine
  const skills: Skill[] = [];

  for (const folder of folders.sort()) {
    const path = `skills/${folder}/SKILL.md`;
    const text = await readFile(join(root, path), "utf8").catch(() => null);
    if (text === null) continue; // not a skill folder

    const { name, description } = parseFrontmatter(text);
    if (!name || !description) {
      warn(`Skipped ${path}: it needs a name and a description at the top.`);
      continue;
    }
    skills.push({ name, description, path });
  }
  return skills;
}

/** The part of the system prompt that tells the model which skills exist. */
export function describeSkills(skills: Skill[]): string {
  if (skills.length === 0) return "";
  const list = skills.map((s) => `- ${s.name}: ${s.description} (${s.path})`).join("\n");
  return `

Skills are instructions for specific jobs. Before you use any other tool or answer, check this list. If the request matches a skill's description, reading that skill's file must be your first step, even if the request looks easy. Then follow it.
Available skills:
${list}`;
}

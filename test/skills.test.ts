import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { describeSkills, findSkills } from "../src/skills.js";

let root: string;
let warnings: string[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lowkey-"));
  warnings = [];
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function addSkill(folder: string, text: string): Promise<void> {
  await mkdir(join(root, "skills", folder), { recursive: true });
  await writeFile(join(root, "skills", folder, "SKILL.md"), text);
}

const find = () => findSkills(root, (message) => warnings.push(message));

describe("findSkills", () => {
  it("reads the name and description of every skill", async () => {
    await addSkill("tutor", "---\nname: tutor\ndescription: Gives hints\n---\nBody");
    await addSkill("cook", '---\nname: cook\ndescription: "Use for food: recipes"\n---\nBody');
    expect(await find()).toEqual([
      { name: "cook", description: "Use for food: recipes", path: "skills/cook/SKILL.md" },
      { name: "tutor", description: "Gives hints", path: "skills/tutor/SKILL.md" },
    ]);
    expect(warnings).toEqual([]);
  });

  it("returns nothing when there is no skills folder", async () => {
    expect(await find()).toEqual([]);
  });

  it("skips a broken skill with a warning and keeps the good ones", async () => {
    await addSkill("broken", "# I forgot the top part");
    await addSkill("good", "---\nname: good\ndescription: Works\n---");
    expect((await find()).map((s) => s.name)).toEqual(["good"]);
    expect(warnings).toEqual([
      "Skipped skills/broken/SKILL.md: it needs a name and a description at the top.",
    ]);
  });

  it("ignores loose files and folders without a SKILL.md", async () => {
    await mkdir(join(root, "skills", "empty"), { recursive: true });
    await writeFile(join(root, "skills", "notes.txt"), "hi");
    expect(await find()).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe("describeSkills", () => {
  it("lists what each skill is for, but not its instructions", async () => {
    await addSkill("tutor", "---\nname: tutor\ndescription: Gives hints\n---\nSECRET BODY");
    const text = describeSkills(await find());
    expect(text).toContain("- tutor: Gives hints (skills/tutor/SKILL.md)");
    expect(text).not.toContain("SECRET BODY");
  });

  it("adds nothing when there are no skills", () => {
    expect(describeSkills([])).toBe("");
  });
});

it("every skill in this project loads", async () => {
  const skills = await findSkills(process.cwd(), (message) => warnings.push(message));
  expect(warnings).toEqual([]);
  expect(skills.map((s) => s.name)).toEqual(["code-explainer", "study-tutor"]);
});

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { google } from "@ai-sdk/google";
import pkg from "../package.json" with { type: "json" };
import { createAgent } from "./agent.js";
import { banner } from "./banner.js";
import { describeSkills, findSkills } from "./skills.js";
import { createTools, ROOT } from "./tools.js";

async function chat(): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error(
      "Missing GOOGLE_GENERATIVE_AI_API_KEY. Copy .env.example to .env and add a key from https://aistudio.google.com/apikey",
    );
    process.exit(1);
  }

  const modelId = process.env.MODEL || "gemini-3.5-flash";

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = (question: string) => rl.question(question);

  const skills = await findSkills(ROOT, (message) => console.error(message));

  const instructions = `You are lowkey, a helpful assistant running in the user's terminal.
The project folder is ${ROOT}. Use your tools to look at files and run commands instead of guessing.
Keep answers short; the user is reading them in a terminal.${describeSkills(skills)}`;

  const agent = createAgent({
    model: google(modelId),
    tools: createTools(ask),
    instructions,
  });

  // The logo needs 24-bit colour. Without it, the banner is plain text.
  const colour = process.stdout.isTTY && process.stdout.hasColors(2 ** 24);
  const folder = ROOT.replace(homedir(), "~");
  console.log(
    banner([`lowkey ${pkg.version}`, modelId, folder, 'Type "exit" or press Ctrl+D to quit'], colour),
  );

  if (skills.length > 0) console.log(`Skills: ${skills.map((s) => s.name).join(", ")}\n`);

  // Ctrl+D closes the input stream; end the session cleanly.
  rl.on("close", () => {
    console.log();
    process.exit(0);
  });

  while (true) {
    const input = (await ask("> ")).trim();
    if (!input) continue;
    if (input === "exit" || input === "quit") break;

    try {
      const reply = await agent.send(input);
      console.log(`\n${reply}\n`);
    } catch (err) {
      console.error(`\nError: ${(err as Error).message}\n`);
    }
  }

  rl.close();
}

// argv is [node, script, ...what you typed], so your first word is at index 2.
const command = process.argv[2];

if (command === undefined) {
  await chat();
} else if (command === "review") {
  // No AI here, so no API key needed. The flashcards arrive in step 5.
  console.log("No flashcards yet. The review command is built in step 5.");
} else {
  console.error(`Unknown command: ${command}\nUsage: npm start (chat) or npm run review (flashcards)`);
  process.exit(1);
}

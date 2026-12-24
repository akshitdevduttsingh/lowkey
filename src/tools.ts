import { exec } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { tool } from "ai";
import { z } from "zod";

/** Project root: every relative path is resolved from here. */
export const ROOT = process.cwd();

const MAX_READ_CHARS = 20_000;
const MAX_BASH_OUTPUT_CHARS = 10_000;
const BASH_TIMEOUT_MS = 30_000;

/** Asks the user a question in the terminal and returns their answer. */
export type Ask = (question: string) => Promise<string>;

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [truncated ${text.length - max} characters]`;
}

/** Resolves a path and returns null if it points outside the project folder. */
function insideProject(root: string, path: string): string | null {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (rel.startsWith("..") || resolve(root, rel) !== full) return null;
  return full;
}

/** True for .env, .env.local and so on. The example file holds no secrets. */
function isSecretFile(path: string): boolean {
  const name = basename(path).toLowerCase(); // macOS opens .env for ".ENV" too
  return (name === ".env" || name.startsWith(".env.")) && name !== ".env.example";
}

/**
 * The model can ask for several tools at once, but there is only one keyboard.
 * This makes each question wait until the one before it has been answered.
 */
export function oneAtATime(ask: Ask): Ask {
  let last: Promise<unknown> = Promise.resolve();
  return (question) => {
    const answer = last.then(() => ask(question));
    last = answer.catch(() => {}); // a failed question must not block the next one
    return answer;
  };
}

export function createTools(ask: Ask, root: string = ROOT) {
  const askInTurn = oneAtATime(ask);

  return {
    read: tool({
      description: "Read a text file and return its contents.",
      inputSchema: z.object({
        path: z.string().describe("File path, relative to the project folder"),
      }),
      execute: async ({ path }) => {
        try {
          // realpath follows symlinks, so a link to .env is caught as well.
          const full = await realpath(resolve(root, path));
          if (isSecretFile(path) || isSecretFile(full)) {
            return `Error: ${path} may contain secrets, so it can't be read.`;
          }
          const text = await readFile(full, "utf8");
          return truncate(text, MAX_READ_CHARS);
        } catch (err) {
          return `Error: ${(err as Error).message}`;
        }
      },
    }),

    write: tool({
      description:
        "Write text to a file, creating it (and its folders) if needed. Overwrites existing files. Only works inside the project folder.",
      inputSchema: z.object({
        path: z.string().describe("File path, relative to the project folder"),
        content: z.string().describe("The full text to write"),
      }),
      execute: async ({ path, content }) => {
        const full = insideProject(root, path);
        if (!full) return `Error: ${path} is outside the project folder.`;
        try {
          await mkdir(dirname(full), { recursive: true });
          await writeFile(full, content, "utf8");
          return `Wrote ${content.length} characters to ${relative(root, full)}`;
        } catch (err) {
          return `Error: ${(err as Error).message}`;
        }
      },
    }),

    bash: tool({
      description:
        "Run a shell command in the project folder and return its output. The user must approve each command.",
      inputSchema: z.object({
        command: z.string().describe("The shell command to run"),
      }),
      execute: async ({ command }) => {
        const answer = await askInTurn(`\n  Run \`${command}\`? (y/n) `);
        if (answer.trim().toLowerCase() !== "y") {
          return "The user declined to run this command.";
        }
        return new Promise<string>((done) => {
          exec(
            command,
            { cwd: root, timeout: BASH_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
            (err, stdout, stderr) => {
              let out = stdout + (stderr ? `\n[stderr]\n${stderr}` : "");
              if (err?.killed) out += `\n[timed out after ${BASH_TIMEOUT_MS / 1000}s]`;
              else if (err) out += `\n[exit code ${err.code ?? "unknown"}]`;
              done(truncate(out.trim() || "(no output)", MAX_BASH_OUTPUT_CHARS));
            },
          );
        });
      },
    }),
  };
}

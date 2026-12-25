import { mkdtemp, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTools, oneAtATime, type Ask } from "../src/tools.js";

const yes: Ask = async () => "y";
const no: Ask = async () => "n";

let root: string;

// Every test gets its own empty folder, so tests never touch the real project.
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lowkey-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Runs a tool directly, the way the AI SDK would. */
function run(name: "read" | "write" | "bash" | "image", input: object, ask: Ask = yes): Promise<any> {
  const tool = createTools(ask, root)[name] as unknown as {
    execute: (input: object) => Promise<any>;
  };
  return tool.execute(input);
}

describe("read", () => {
  it("returns the file's text", async () => {
    await writeFile(join(root, "notes.txt"), "hello");
    expect(await run("read", { path: "notes.txt" })).toBe("hello");
  });

  it("returns an error for a missing file instead of throwing", async () => {
    expect(await run("read", { path: "nope.txt" })).toMatch(/^Error: ENOENT/);
  });

  it("truncates long files", async () => {
    await writeFile(join(root, "big.txt"), "x".repeat(20_005));
    expect(await run("read", { path: "big.txt" })).toContain("[truncated 5 characters]");
  });

  it.each([".env", ".env.local", "./.env"])("refuses %s", async (path) => {
    await writeFile(join(root, path), "KEY=secret");
    const result = await run("read", { path });
    expect(result).toContain("may contain secrets");
    expect(result).not.toContain("KEY=secret");
  });

  it("refuses a symlink that points to .env", async () => {
    await writeFile(join(root, ".env"), "KEY=secret");
    await symlink(join(root, ".env"), join(root, "innocent.txt"));
    expect(await run("read", { path: "innocent.txt" })).toContain("may contain secrets");
  });

  it("still allows .env.example", async () => {
    await writeFile(join(root, ".env.example"), "KEY=");
    expect(await run("read", { path: ".env.example" })).toBe("KEY=");
  });
});

describe("write", () => {
  it("creates the file and its folders", async () => {
    await run("write", { path: "a/b.txt", content: "hi" });
    expect(await readFile(join(root, "a/b.txt"), "utf8")).toBe("hi");
  });

  it("refuses paths outside the project", async () => {
    expect(await run("write", { path: "../escape.txt", content: "x" })).toContain(
      "outside the project folder",
    );
  });
});

describe("image", () => {
  it("returns the picture as base64 with its type", async () => {
    await writeFile(join(root, "photo.PNG"), "pixels");
    expect(await run("image", { path: "photo.PNG" })).toEqual({
      summary: "photo.PNG (image/png, 1 KB)",
      mediaType: "image/png",
      data: Buffer.from("pixels").toString("base64"),
    });
  });

  it("refuses files that are not images", async () => {
    await writeFile(join(root, "notes.pdf"), "x");
    expect(await run("image", { path: "notes.pdf" })).toContain("not a supported image");
  });

  it("refuses a symlink that only looks like an image", async () => {
    await writeFile(join(root, ".env"), "KEY=secret");
    await symlink(join(root, ".env"), join(root, "photo.png"));
    expect(await run("image", { path: "photo.png" })).toContain("not a supported image");
  });

  it("refuses images over the size limit", async () => {
    await writeFile(join(root, "huge.jpg"), "");
    await truncate(join(root, "huge.jpg"), 8 * 1024 * 1024); // stretch it to 8 MB
    expect(await run("image", { path: "huge.jpg" })).toBe("Error: huge.jpg is 8.0 MB. The limit is 7 MB.");
  });

  it("returns an error for a missing image instead of throwing", async () => {
    expect(await run("image", { path: "nope.png" })).toMatch(/^Error: ENOENT/);
  });
});

describe("bash", () => {
  it("runs an approved command", async () => {
    expect(await run("bash", { command: "echo hi" })).toBe("hi");
  });

  it("does not run a declined command", async () => {
    const result = await run("bash", { command: "touch ran.txt" }, no);
    expect(result).toContain("declined");
    await expect(readFile(join(root, "ran.txt"))).rejects.toThrow();
  });

  it("reports stderr and the exit code when a command fails", async () => {
    const result = await run("bash", { command: "echo oops >&2; exit 3" });
    expect(result).toContain("oops");
    expect(result).toContain("[exit code 3]");
  });

  it("asks one question at a time when two commands arrive together", async () => {
    let open = 0;
    let mostOpen = 0;
    const slowAsk: Ask = async () => {
      open++;
      mostOpen = Math.max(mostOpen, open);
      await new Promise((r) => setTimeout(r, 10));
      open--;
      return "y";
    };
    const { bash } = createTools(slowAsk, root) as any;
    const results = await Promise.all([
      bash.execute({ command: "echo first" }),
      bash.execute({ command: "echo second" }),
    ]);
    expect(results).toEqual(["first", "second"]);
    expect(mostOpen).toBe(1);
  });
});

describe("oneAtATime", () => {
  it("keeps going after a question fails", async () => {
    let calls = 0;
    const ask = oneAtATime(async () => {
      if (++calls === 1) throw new Error("boom");
      return "y";
    });
    const first = ask("1");
    const second = ask("2");
    await expect(first).rejects.toThrow("boom");
    expect(await second).toBe("y");
  });
});

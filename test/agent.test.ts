import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAgent } from "../src/agent.js";
import { createTools } from "../src/tools.js";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** A model reply that is plain text. */
const says = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
});

/** A model reply with no words in it, only a reason. */
const saysNothing = (unified: "stop" | "content-filter", raw: string) => ({
  content: [],
  finishReason: { unified, raw },
  usage,
  warnings: [],
});

/** A model reply that asks for a tool. */
const callsTool = (toolName: string, input: object) => ({
  content: [{ type: "tool-call" as const, toolCallId: "1", toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
});

const callsEcho = (text: string) => callsTool("echo", { text });

const tools = {
  echo: tool({
    description: "Repeats the text",
    inputSchema: z.object({ text: z.string() }),
    execute: async ({ text }) => `echo: ${text}`,
  }),
};

/** An agent whose model gives these replies in order. */
function agentWith(...replies: (() => any)[]) {
  let i = 0;
  const model = new MockLanguageModelV4({ doGenerate: async () => replies[Math.min(i++, replies.length - 1)]!() });
  return { agent: createAgent({ model, tools, instructions: "test" }), model };
}

/** What the model was sent on its nth call, as text. */
const sent = (model: MockLanguageModelV4, n: number) => JSON.stringify(model.doGenerateCalls[n]!.prompt);

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("agent", () => {
  it("runs a tool, sends the result back, then returns the answer", async () => {
    const { agent, model } = agentWith(() => callsEcho("hi"), () => says("done"));
    expect(await agent.send("go")).toBe("done");
    expect(sent(model, 1)).toContain("echo: hi");
  });

  it("remembers earlier turns", async () => {
    const { agent, model } = agentWith(() => says("nice to meet you"), () => says("Sam"));
    await agent.send("my name is Sam");
    await agent.send("what is my name?");
    expect(sent(model, 1)).toContain("my name is Sam");
    expect(sent(model, 1)).toContain("nice to meet you");
  });

  it("forgets a turn that failed", async () => {
    const { agent, model } = agentWith(
      () => {
        throw new Error("API down");
      },
      () => says("ok"),
    );
    await expect(agent.send("first try")).rejects.toThrow("API down");
    expect(await agent.send("second try")).toBe("ok");
    expect(sent(model, 1)).not.toContain("first try");
  });

  it("sends a tool's picture as an image, and keeps its data out of the terminal", async () => {
    const root = await mkdtemp(join(tmpdir(), "lowkey-"));
    await writeFile(join(root, "photo.png"), "pixels");
    const data = Buffer.from("pixels").toString("base64");
    const replies: any[] = [callsTool("image", { path: "photo.png" }), says("a cat")];
    const model = new MockLanguageModelV4({ doGenerate: async () => replies.shift() });
    const agent = createAgent({ model, tools: createTools(async () => "n", root), instructions: "test" });

    await agent.send("what is in photo.png?");
    await rm(root, { recursive: true, force: true });

    const toolMessage = model.doGenerateCalls[1]!.prompt.at(-1) as any;
    expect(toolMessage.content[0].output).toMatchObject({
      type: "content",
      value: [{ type: "text" }, { type: "file", mediaType: "image/png", data: { type: "data", data } }],
    });
    const printed = log.mock.calls.flat().join("\n");
    expect(printed).toContain("photo.png (image/png, 1 KB)");
    expect(printed).not.toContain(data);
  });

  it("explains a reply blocked for copying published text", async () => {
    const { agent } = agentWith(() => saysNothing("content-filter", "RECITATION"));
    expect(await agent.send("what does the page say?")).toContain("copy published text");
  });

  it("gives the reason for any other empty reply", async () => {
    const { agent } = agentWith(() => saysNothing("content-filter", "SAFETY"));
    expect(await agent.send("hi")).toContain("Reason: SAFETY");
  });

  it("stops after 10 steps if the model never finishes", async () => {
    const { agent, model } = agentWith(() => callsEcho("again"));
    expect(await agent.send("loop")).toContain("ran out of steps");
    expect(model.doGenerateCalls).toHaveLength(10);
    expect(log.mock.calls.flat().join("\n")).toContain("stopped after 10 steps");
  });
});

import { generateText, stepCountIs, type LanguageModel, type ModelMessage, type ToolSet } from "ai";

const MAX_STEPS = 10;
const PREVIEW_CHARS = 300;

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

function preview(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > PREVIEW_CHARS ? `${oneLine.slice(0, PREVIEW_CHARS)}…` : oneLine;
}

export interface AgentOptions {
  model: LanguageModel;
  tools: ToolSet;
  instructions: string;
}

/**
 * The harness: keeps the conversation between turns and prints every step.
 * generateText itself runs the call → tool → call cycle until the model
 * stops calling tools or MAX_STEPS is reached.
 */
export function createAgent({ model, tools, instructions }: AgentOptions) {
  const messages: ModelMessage[] = [];

  async function send(userText: string): Promise<string> {
    messages.push({ role: "user", content: userText });

    const result = await generateText({
      model,
      instructions,
      messages,
      tools,
      stopWhen: stepCountIs(MAX_STEPS),
      // Printed before the tool runs, so it shows up ahead of any y/n prompt.
      onToolExecutionStart: ({ toolCall }) => {
        console.log(cyan(`  → ${toolCall.toolName}`) + dim(` ${preview(toolCall.input)}`));
      },
      onStepEnd: (step) => {
        // Text the model wrote alongside its tool calls ("Let me check…").
        if (step.toolCalls.length > 0 && step.text.trim()) {
          console.log(dim(`  ${preview(step.text)}`));
        }
        for (const res of step.toolResults) {
          console.log(dim(`  ← ${res.toolName}: ${preview(res.output)}`));
        }
      },
    }).catch((err) => {
      messages.pop(); // forget the failed turn so the history stays valid
      throw err;
    });

    messages.push(...result.responseMessages);

    if (result.steps.length >= MAX_STEPS && result.finalStep.toolCalls.length > 0) {
      console.log(yellow(`  (stopped after ${MAX_STEPS} steps)`));
    }
    return result.text;
  }

  return { send };
}

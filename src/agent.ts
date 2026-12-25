import { generateText, stepCountIs, type LanguageModel, type ModelMessage, type ToolSet } from "ai";

const MAX_STEPS = 10;
const PREVIEW_CHARS = 300;

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

/** One short line for the terminal. A tool can provide its own `summary`. */
function preview(value: unknown): string {
  const summary = (value as { summary?: unknown } | null)?.summary;
  const text =
    typeof value === "string" ? value : typeof summary === "string" ? summary : JSON.stringify(value);
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > PREVIEW_CHARS ? `${oneLine.slice(0, PREVIEW_CHARS)}…` : oneLine;
}

/** Says why there is no answer, so the user never sees a blank reply. */
function explainEmpty(reason: string, rawReason: string | undefined): string {
  if (rawReason === "RECITATION") {
    return "(No answer: the model was about to copy published text, so its provider blocked the reply. Ask for a summary or an explanation instead.)";
  }
  if (reason === "tool-calls") {
    return "(No answer yet: the model ran out of steps. Ask it to continue.)";
  }
  return `(No answer: the model sent back an empty reply. Reason: ${rawReason ?? reason}.)`;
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
    if (!result.text.trim()) {
      return explainEmpty(result.finishReason, result.finalStep.rawFinishReason);
    }
    return result.text;
  }

  return { send };
}

import { z } from "zod";
import type { ProgressList } from "../shared/contracts.ts";
import type { Block } from "../shared/parse.ts";

export const TOOL_NAME = "progress";
export const TOOL_TITLE = "Fortschritt";
// paseo serves plugin tools from its MCP server `paseo`; a new agent gets this entry so calls are not prompted.
export const TOOL_APPROVAL = { kind: "mcp", server: "paseo", tool: TOOL_NAME } as const;

export const TOOL_DESCRIPTION =
  "Records the progress list the user sees for this session. Use it only when your own instructions ask you to " +
  "keep a progress list, and never as a helper or subagent working for another agent. Pass the whole list every " +
  "time: the goal and every item with its number, title and state. A number stays with its item for the whole " +
  "session. States: done, running (you work on it now), waiting (blocked until the user answers), open, dropped " +
  "(say why in the detail). Set you=true on an open item the user will have to do.";

const item = z.object({
  n: z.number().int().min(1).max(999),
  title: z.string().trim().min(1).max(120),
  state: z.enum(["done", "running", "waiting", "open", "dropped"]),
  detail: z.string().trim().max(160).optional(),
  you: z.boolean().optional(),
});

export const toolInput = z.object({
  goal: z.string().trim().max(120),
  items: z
    .array(item)
    .min(1)
    .max(100)
    .superRefine((items, ctx) => {
      const seen = new Set<number>();
      for (const { n } of items) {
        const message = `Item number ${n} is used twice; every item needs its own number.`;
        if (seen.has(n)) ctx.addIssue({ code: "custom", message });
        seen.add(n);
      }
    }),
});

export type ToolInput = z.output<typeof toolInput>;

export function toBlock(input: ToolInput): Block {
  const items = input.items.map(({ n, title, state, detail, you }) => ({
    n,
    title,
    state,
    you: you === true && state === "open",
    ...(detail ? { detail } : {}),
  }));
  return { goal: input.goal, numbered: true, items };
}

// Answers a call that would replace the stored list: after a compaction the agent cannot see it any more.
export function refusal({ goal, items }: ProgressList): string {
  const lines = items.map(
    ({ n, state, you, title, detail }) =>
      `${n}. [${state}${you ? ", you=true" : ""}] ${title}${detail ? ` | ${detail}` : ""}`,
  );
  return [
    "Not recorded: this session already has the list below. Continue it: call again with its items under these " +
      "numbers and their state now, and give new items the next free numbers. Only if you want a new list instead, " +
      "repeat this call unchanged.",
    goal,
    ...lines,
  ].join("\n");
}

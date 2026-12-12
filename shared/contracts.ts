import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

const progressState = z.enum(["done", "running", "waiting", "open", "dropped"]);

const progressItem = z.object({
  // Absent on items from legacy (unnumbered) blocks.
  n: z.number().int().min(1).max(999).optional(),
  title: z.string(),
  detail: z.string().optional(),
  state: progressState,
  you: z.boolean(),
  // When the plugin saw the item turn done (ISO); absent while not done and for earlier work listed late.
  doneAt: z.string().optional(),
});

const seen = z.object({
  at: z.string(),
  items: z.array(z.object({ key: z.string(), state: progressState })),
});

export const progressList = z.object({
  goal: z.string(),
  items: z.array(progressItem),
  updatedAt: z.string(),
  seen: seen.nullable(),
});

const boardEvent = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  list: progressList.nullable(),
});

export type ProgressState = z.infer<typeof progressState>;
export type ProgressItem = z.infer<typeof progressItem>;
export type Seen = z.infer<typeof seen>;
export type ProgressList = z.infer<typeof progressList>;
export type BoardEvent = z.infer<typeof boardEvent>;

export const boardSub = defineSubscription({
  name: "session-progress.board",
  input: z.object({}),
  event: boardEvent,
});

export const seenRpc = defineRpc({
  name: "session-progress.seen",
  input: z.object({ agentId: z.string() }),
  output: z.object({ ok: z.literal(true) }),
});

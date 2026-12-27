import { homedir } from "node:os";
import path from "node:path";
import { defineAgentTool, type PluginServerContext, type PluginSubscriptionContext } from "@getpaseo/plugin/server";
import { ProgressBoard } from "./server/board.ts";
import { BLOCK_INSTRUCTION, TOOL_INSTRUCTION } from "./server/instruction.ts";
import { TurnReader, turnText } from "./server/live.ts";
import { restarts } from "./server/merge.ts";
import { ProgressStore } from "./server/store.ts";
import {
  TOOL_APPROVAL,
  TOOL_DESCRIPTION,
  TOOL_NAME,
  TOOL_TITLE,
  answer,
  refusal,
  toBlock,
  toolInput,
} from "./server/tool.ts";
import { boardSub, seenRpc, type BoardEvent } from "./shared/contracts.ts";
import { parseBlocks, type Block } from "./shared/parse.ts";

// A hook never throws, so an agent always opens and runs as without the plugin.
async function guard<T>(hook: string, body: () => T | Promise<T>): Promise<T | undefined> {
  try {
    return await body();
  } catch (error) {
    console.error(`${hook} failed`, error);
  }
}

export default function contribute(server: PluginServerContext): () => void {
  const home = process.env.PASEO_HOME?.trim() || path.join(homedir(), ".paseo");
  const store = new ProgressStore(path.join(home, "plugin-data", "session-progress"));
  const board = new ProgressBoard((agentId, entry) => {
    const done = entry ? store.write(agentId, entry) : store.archive(agentId);
    done.catch((error: unknown) => console.error(`saving ${agentId} failed`, error));
  });
  // Everything that touches the board waits for the lists on disk first.
  const ready = store.load().then(
    (entries) => board.load(entries),
    (error: unknown) => console.error("loading lists failed", error),
  );
  // Per agent, the restore its last turn started; its blocks wait for it.
  const restoring = new Map<string, Promise<void>>();
  // Bumped when a turn starts or the agent is archived, so a read that was pending meanwhile is dropped.
  const generations = new Map<string, number>();
  const bump = (agentId: string) => generations.set(agentId, (generations.get(agentId) ?? 0) + 1);
  // Per agent, the generation in which it called the progress tool. Text blocks of that turn are ignored: one
  // replayed at the turn end would undo the tool's newer state.
  const toolTurns = new Map<string, number | undefined>();
  const usedTool = (agentId: string, generation: number | undefined) =>
    toolTurns.has(agentId) && toolTurns.get(agentId) === generation;
  // Per agent, the restarted list its last call was refused with; the same list again replaces the stored one.
  const refused = new Map<string, Block>();

  const tool = defineAgentTool({
    name: TOOL_NAME,
    title: TOOL_TITLE,
    description: TOOL_DESCRIPTION,
    input: toolInput,
    // paseo parses the input before it calls and hands a parse error to the agent.
    async execute(input, { agent }) {
      const { workspaceId } = agent;
      if (agent.background || !workspaceId) return { text: "Not recorded: this agent has no workspace.", isError: true };
      const generation = generations.get(agent.id);
      // An archived list comes back before the call applies, as for live blocks.
      await (restoring.get(agent.id) ?? ready);
      if (generations.get(agent.id) !== generation) {
        const text = "Not recorded: the agent was archived or a new turn began; call again with the list now.";
        return { text, isError: true };
      }
      const block = toBlock(input);
      const stored = board.get(agent.id);
      const before = refused.get(agent.id);
      if (stored && restarts(stored, block) && (!before || restarts(before, block))) {
        refused.set(agent.id, block);
        return { text: refusal(stored), isError: true };
      }
      refused.delete(agent.id);
      toolTurns.set(agent.id, generation);
      const list = board.apply(agent.id, workspaceId, [block], new Date());
      console.log(`tool ${agent.id} items=${list?.items.length ?? 0}`);
      return { text: answer(input, list?.items ?? []) };
    },
  });

  server.addHook("agent.open.before", (payload) =>
    guard("agent.open.before", () => {
      const { request } = payload;
      // A history open only reads the timeline, also of an archived agent. Without a workspace no list is kept.
      if (request.background || request.purpose === "history" || !request.workspaceId) return;
      // paseo keeps the tool from an agent that has no agent tools, or whose provider disables it by its bare name. Its
      // own schema has these fields as optional; without them the block works everywhere.
      const { capabilities } = request;
      const reached = capabilities?.tools && !capabilities.disabledTools?.includes(TOOL_NAME);
      return {
        ...request,
        tools: [...request.tools, tool],
        appendSystemPrompt: [...(request.appendSystemPrompt ?? []), reached ? TOOL_INSTRUCTION : BLOCK_INSTRUCTION],
      };
    }),
  );

  // The tool only writes this plugin's list; without the entry every call outside bypass mode waits for a person.
  server.addHook("agent.create.before", (payload) =>
    guard("agent.create.before", () => {
      const { request } = payload;
      const preapproved = request.config.toolPolicy?.preapproved ?? [];
      const approved = preapproved.some(
        (ref) => ref.kind === "mcp" && ref.server === TOOL_APPROVAL.server && ref.tool === TOOL_APPROVAL.tool,
      );
      if (approved) return request;
      const toolPolicy = { ...request.config.toolPolicy, preapproved: [...preapproved, TOOL_APPROVAL] };
      return { ...request, config: { ...request.config, toolPolicy } };
    }),
  );

  // A running turn's live timeline subscription; the hook's paseo keeps it until turn.after (checked on 0.20.3).
  const live = new Map<string, () => void>();
  const stopLive = (agentId: string) => {
    live.get(agentId)?.();
    live.delete(agentId);
  };

  server.addHook("agent.turn.before", (payload, { paseo }) =>
    guard("agent.turn.before", () => {
      const { agent } = payload;
      bump(agent.id);
      stopLive(agent.id);
      const { workspaceId } = agent;
      if (agent.background || !workspaceId) return;
      const generation = generations.get(agent.id);
      // paseo unarchives an agent on its next prompt, so an archived list comes back before this turn's blocks.
      const restored = ready
        .then(async () => {
          if (board.has(agent.id)) return;
          const entry = await store.restore(agent.id);
          if (!entry) return;
          if (generations.get(agent.id) === generation) board.restore(agent.id, entry);
          // Archived again meanwhile: the file goes back.
          else await store.archive(agent.id);
        })
        .catch((error: unknown) => console.error(`restoring ${agent.id} failed`, error));
      restoring.set(agent.id, restored);
      const reader = new TurnReader();
      // Replacement and rewind events are left to the read at turn end.
      const subscription = paseo.agents.ref(agent.id).timeline.subscribe((update) => {
        // Runs outside the hook's guard, so it guards itself.
        try {
          const event = update?.event;
          if (event?.type !== "timeline" || event.item?.type !== "assistant_message") return;
          const blocks = reader.feed(event.item.text);
          if (!blocks.length) return;
          restored
            .then(() => {
              if (generations.get(agent.id) !== generation || usedTool(agent.id, generation)) return;
              const list = board.apply(agent.id, workspaceId, blocks, new Date());
              console.log(`live ${agent.id} blocks=${blocks.length} items=${list?.items.length ?? 0}`);
            })
            .catch((error: unknown) => console.error(`live ${agent.id} failed`, error));
        } catch (error) {
          console.error(`live ${agent.id} failed`, error);
        }
      });
      // A turn that ends before the subscription is up releases it, and `ready` rejects; the turn-end read covers it.
      subscription.ready.catch((error: unknown) => {
        if (live.get(agent.id) === subscription) console.error(`live ${agent.id} failed`, error);
      });
      live.set(agent.id, subscription);
    }),
  );

  // Failed and canceled turns count too: a block was the agent's state when it wrote it.
  server.addHook("agent.turn.after", (payload, { paseo }) =>
    guard("agent.turn.after", async () => {
      const { agent, turnId } = payload;
      stopLive(agent.id);
      if (agent.background || !agent.workspaceId || turnId === null) return;
      const generation = generations.get(agent.id);
      await (restoring.get(agent.id) ?? ready);
      if (usedTool(agent.id, generation)) return;
      const { entries } = await paseo.agents
        .ref(agent.id)
        .timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
      if (generations.get(agent.id) !== generation) return;
      // Every block of the turn, in order: a turn may hold several partial blocks.
      const blocks = parseBlocks(turnText(entries, turnId));
      if (!blocks.length) return;
      const list = board.apply(agent.id, agent.workspaceId, blocks, new Date());
      console.log(`turn ${agent.id} blocks=${blocks.length} items=${list?.items.length ?? 0}`);
    }),
  );

  server.addHook("agent.archive.after", (payload) =>
    guard("agent.archive.after", async () => {
      const { id } = payload.agent;
      bump(id);
      stopLive(id);
      // A restore the last turn started settles first; it sees the bump and puts the file back.
      const pending = restoring.get(id) ?? ready;
      await pending;
      if (restoring.get(id) === pending) restoring.delete(id);
      board.remove(id);
    }),
  );

  async function stream({ push, signal }: PluginSubscriptionContext<BoardEvent>): Promise<void> {
    await ready;
    if (signal.aborted) return;
    const send = async (event: BoardEvent) => {
      try {
        await push(event);
      } catch (error) {
        console.error("push failed", error);
      }
    };
    // No await between snapshot and listener, so no change falls between them.
    for (const event of board.snapshot()) void send(event);
    signal.addEventListener("abort", board.onChange(send), { once: true });
  }

  // Returns nothing: a returned promise would close the subscription when it settles.
  server.handle(boardSub, (_input, context) => {
    void stream(context);
  });

  server.handle(seenRpc, async ({ agentId }) => {
    await ready;
    board.markSeen(agentId, new Date());
    return { ok: true as const };
  });

  return () => {
    for (const agentId of [...live.keys()]) stopLive(agentId);
  };
}

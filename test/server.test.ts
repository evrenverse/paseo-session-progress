import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server.ts";
import { ProgressBoard } from "../server/board.ts";
import { BLOCK_INSTRUCTION, TOOL_INSTRUCTION } from "../server/instruction.ts";
import type { BoardEvent } from "../shared/contracts.ts";
import { parseBlocks } from "../shared/parse.ts";

type Handler = (first: unknown, context: unknown) => unknown;

const BLOCK = "Los geht's\n<!-- progress: Ziel\n[x] a\n[ ] b\n-->";
const turn = (text: string, turnId = "t1") => ({ entries: [{ turnId, item: { type: "assistant_message", text } }] });
const agent = { id: "a1", workspaceId: "w1", background: false };
const completed = { agent, turnId: "t1", outcome: { kind: "completed" } };
const VALID = {
  goal: "Ziel",
  items: [
    { n: 1, title: "a", state: "done" },
    { n: 2, title: "b", state: "open" },
  ],
};
type ToolResult = { text?: string; isError?: boolean };
const ITEMS = [
  { title: "a", state: "done", you: false },
  { title: "b", state: "open", you: false },
];
const openRequest = (over: object = {}) => ({
  agentId: "a1",
  workspaceId: "w1",
  provider: "claude",
  purpose: "interactive",
  background: false,
  capabilities: { tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: true },
  tools: [],
  ...over,
});
// The subscription handler starts its work and returns; this lets that work run.
const settle = () => new Promise((resolve) => setImmediate(resolve));
const exists = (file: string) => access(file).then(() => true, () => false);
// Files are written in the background; wait until the check holds (or give up after a second).
async function eventually(check: () => Promise<boolean>) {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  return check();
}
function deferred() {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>((done) => (resolve = done));
  return { promise, resolve };
}
// updatedAt and seen.at are the wall clock; tests compare the rest.
const shape = (event: BoardEvent) => ({
  ...event,
  list: event.list && { ...event.list, updatedAt: "T", seen: event.list.seen && { ...event.list.seen, at: "T" } },
});
const listed = (items: unknown[] = ITEMS, seen: unknown = null) => ({
  agentId: "a1",
  workspaceId: "w1",
  list: { goal: "Ziel", items, updatedAt: "T", seen },
});

async function home(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), "session-progress-server-"));
  const before = process.env.PASEO_HOME;
  process.env.PASEO_HOME = dir;
  t.after(() => {
    if (before === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = before;
  });
  return dir;
}

function setup(t: TestContext) {
  const log = t.mock.method(console, "log", () => {});
  const error = t.mock.method(console, "error", () => {});
  const hooks = new Map<string, Handler>();
  const handlers = new Map<string, Handler>();
  const cleanup = contribute({
    addHook: (name: string, handler: Handler) => hooks.set(name, handler),
    handle: (contract: { name: string }, handler: Handler) => handlers.set(contract.name, handler),
  } as unknown as PluginServerContext);

  const refetch = t.mock.fn(async (_options: unknown): Promise<unknown> => turn(BLOCK));
  // Each live subscription: its handler and how often it was released.
  const live: { handler: (update: unknown) => void; released: number }[] = [];
  const timelineSubscribe = t.mock.fn((handler: (update: unknown) => void) => {
    const entry = { handler, released: 0 };
    live.push(entry);
    return Object.assign(() => void entry.released++, { ready: Promise.resolve(), subscriptionId: "s" });
  });
  const ref = t.mock.fn((_agentId: string) => ({ timeline: { refetch, subscribe: timelineSubscribe } }));
  const paseo = { agents: { ref } };

  const hook = (name: string, payload: unknown) => hooks.get(name)!(payload, { paseo });
  const open = (over?: object) => hook("agent.open.before", { request: openRequest(over) });
  // Calls the progress tool the open hook hands out, as paseo would: it parses the input first and hands a parse
  // error's message back to the agent.
  async function call(input: unknown, who: object = agent): Promise<ToolResult> {
    type Tool = {
      input: { parseAsync: (input: unknown) => Promise<unknown> };
      execute: (input: unknown, context: unknown) => unknown;
    };
    const [tool] = ((await open()) as { tools: Tool[] }).tools;
    let parsed: unknown;
    try {
      parsed = await tool!.input.parseAsync(input);
    } catch (error) {
      return { isError: true, text: (error as Error).message };
    }
    return (await tool!.execute(parsed, { agent: who, paseo, signal: new AbortController().signal })) as ToolResult;
  }
  async function subscribe() {
    const events: BoardEvent[] = [];
    const controller = new AbortController();
    const returned = handlers.get("session-progress.board")!(
      {},
      { paseo, signal: controller.signal, push: async (event: BoardEvent) => void events.push(event) },
    );
    await settle();
    return { events, controller, returned };
  }
  const seen = (agentId: string) => handlers.get("session-progress.seen")!({ agentId }, { paseo });
  const say = (index: number, text: string) =>
    live[index]!.handler({ agentId: "a1", event: { type: "timeline", provider: "claude", turnId: "t1", item: { type: "assistant_message", text } } });
  return { hooks, handlers, hook, open, call, subscribe, seen, refetch, ref, log, error, cleanup, live, say, timelineSubscribe };
}

test("the block instruction's own format parses as one numbered block with every marker", () => {
  const blocks = parseBlocks(BLOCK_INSTRUCTION);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]!.numbered, true);
  assert.ok(blocks[0]!.goal);
  assert.deepEqual(
    blocks[0]!.items.map((item) => item.n),
    [1, 2, 3, 4, 5, 6],
  );
  const states = blocks[0]!.items.map((item) => [item.state, item.you]);
  assert.deepEqual(states, [
    ["done", false],
    ["running", false],
    ["waiting", false],
    ["open", false],
    ["open", true],
    ["dropped", false],
  ]);
});

test("open.before leaves background agents and history opens alone", async (t) => {
  await home(t);
  const { open } = setup(t);
  assert.equal(await open({ background: true }), undefined);
  assert.equal(await open({ purpose: "history" }), undefined);
});

// Such an agent can keep no list: every progress call would fail, and its blocks are dropped.
test("open.before leaves agents without a workspace alone", async (t) => {
  await home(t);
  const { open } = setup(t);
  assert.equal(await open({ workspaceId: null }), undefined);
});

test("open.before adds the progress tool next to the instruction and changes nothing else", async (t) => {
  await home(t);
  const { open } = setup(t);
  for (const [given, appended] of [[["x"], ["x", TOOL_INSTRUCTION]], [undefined, [TOOL_INSTRUCTION]]] as const) {
    const result = (await open(given && { appendSystemPrompt: given })) as { tools: { name: string; title: string }[] };
    const { tools, ...rest } = result;
    assert.deepEqual(tools.map((tool) => [tool.name, tool.title]), [["progress", "Fortschritt"]]);
    const { tools: _, ...expected } = openRequest({ appendSystemPrompt: appended });
    assert.deepEqual(rest, expected);
  }
});

test("open.before gives an agent the tool does not reach the block instruction", async (t) => {
  await home(t);
  const { open, error } = setup(t);
  const without = [
    { tools: false, disabledTools: [] },
    { tools: true, disabledTools: ["create_agent", "progress"] },
    // paseo's schema has both fields and the object itself as optional.
    { tools: false },
    undefined,
  ];
  for (const capabilities of without) {
    const result = (await open({ capabilities })) as { appendSystemPrompt: string[] };
    assert.deepEqual(result.appendSystemPrompt, [BLOCK_INSTRUCTION]);
  }
  for (const capabilities of [{ tools: true, disabledTools: ["create_agent"] }, { tools: true }]) {
    const result = (await open({ capabilities })) as { appendSystemPrompt: string[] };
    assert.deepEqual(result.appendSystemPrompt, [TOOL_INSTRUCTION]);
  }
  assert.equal(error.mock.callCount(), 0);
});

const APPROVAL = { kind: "mcp", server: "paseo", tool: "progress" };
const createRequest = (toolPolicy?: object) => ({
  config: { provider: "claude", cwd: "/w", ...(toolPolicy ? { toolPolicy } : {}) },
  env: { A: "1" },
  metadata: {},
  workspaceId: "w1",
});

test("create.before pre-approves the progress tool and keeps the policy's entries", async (t) => {
  await home(t);
  const { hook } = setup(t);
  // Since 0.21, a policy may also name a built-in tool, which has no server.
  const other = [{ kind: "mcp", server: "other", tool: "x" }, { kind: "tool", name: "Bash" }];
  const result = await hook("agent.create.before", { request: createRequest({ preapproved: other }) });
  assert.deepEqual(result, {
    ...createRequest(),
    config: { ...createRequest().config, toolPolicy: { preapproved: [...other, APPROVAL] } },
  });
});

test("create.before adds the approval once", async (t) => {
  await home(t);
  const { hook } = setup(t);
  const again = await hook("agent.create.before", { request: createRequest({ preapproved: [APPROVAL] }) });
  assert.deepEqual((again as { config: { toolPolicy: unknown } }).config.toolPolicy, { preapproved: [APPROVAL] });
  const fresh = await hook("agent.create.before", { request: createRequest() });
  assert.deepEqual((fresh as { config: { toolPolicy: unknown } }).config.toolPolicy, { preapproved: [APPROVAL] });
});

test("a progress call updates the board at once", async (t) => {
  await home(t);
  const { hook, subscribe, call, log } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  assert.deepEqual(await call(VALID), { text: "Recorded." });
  assert.deepEqual(
    events.map((event) => event.list?.items.map((item) => [item.n, item.title, item.state])),
    [[[1, "a", "done"], [2, "b", "open"]]],
  );
  assert.ok(log.mock.calls.some((entry) => String(entry.arguments[0]).startsWith("tool a1 items=2")));
});

test("after a progress call the turn's text blocks are ignored, live and at the turn end", async (t) => {
  await home(t);
  const { hook, subscribe, call, say, refetch } = setup(t);
  const { events } = await subscribe();
  const stale = "<!-- progress: Ziel\n1. [ ] a\n-->";
  refetch.mock.mockImplementation(async () => turn(stale));
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call(VALID);
  say(0, stale);
  await settle();
  await hook("agent.turn.after", completed);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0]!.list!.items.map((item) => item.state), ["done", "open"]);
});

test("the next turn takes text blocks again", async (t) => {
  await home(t);
  const { hook, subscribe, call, refetch } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call(VALID);
  await hook("agent.turn.after", completed);
  refetch.mock.mockImplementation(async () => turn("<!-- progress: Ziel\n2. [x] b\n-->", "t2"));
  await hook("agent.turn.before", { agent, turnId: "t2" });
  await hook("agent.turn.after", { ...completed, turnId: "t2" });
  assert.deepEqual(events.at(-1)!.list!.items.map((item) => item.state), ["done", "done"]);
});

// After a compaction agents number a new list from 1; recording it at once would throw the stored one away.
test("a progress call that restarts the list gets the stored one back once; sent again, it replaces it", async (t) => {
  await home(t);
  const { hook, subscribe, call } = setup(t);
  const { events } = await subscribe();
  const list = (states: string[], ...titles: string[]) => ({
    goal: "Ziel",
    items: titles.map((title, i) => ({ n: i + 1, title, state: states[i] ?? "open" })),
  });
  await hook("agent.turn.before", { agent, turnId: "t1" });
  const first = list(["done", "running"], "a", "b", "c");
  await call({ ...first, items: [{ ...first.items[0], detail: "ok" }, first.items[1], { ...first.items[2], you: true }] });
  const refused = await call(list([], "x", "y", "z"));
  assert.equal(refused.isError, true);
  assert.match(refused.text!, /^Not recorded/);
  assert.ok(refused.text!.endsWith("\nZiel\n1. [done] a | ok\n2. [running] b\n3. [open, you=true] c"), refused.text);
  assert.equal(events.length, 1);
  // The same list with a newer state still counts as the same call.
  assert.deepEqual(await call(list(["done"], "x", "y", "z")), { text: "Recorded." });
  assert.deepEqual(events.at(-1)!.list!.items.map((item) => [item.title, item.state]), [["x", "done"], ["y", "open"], ["z", "open"]]);
  // Every restart is answered with the stored list first, also when an earlier one was repeated.
  assert.equal((await call(list([], "p", "q", "r"))).isError, true);
});

test("a call that continues the stored list after a refused restart is recorded, and the next restart is refused again", async (t) => {
  await home(t);
  const { hook, subscribe, call } = setup(t);
  const { events } = await subscribe();
  const list = (...titles: string[]) => ({ goal: "Ziel", items: titles.map((title, i) => ({ n: i + 1, title, state: "open" })) });
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call(list("a", "b", "c"));
  assert.equal((await call(list("x", "y", "z"))).isError, true);
  assert.deepEqual(await call(list("a", "b", "c", "x")), { text: "Recorded." });
  assert.equal((await call(list("x", "y", "z"))).isError, true);
  assert.deepEqual(events.at(-1)!.list!.items.map((item) => item.title), ["a", "b", "c", "x"]);
});

const send = (...items: [number, string, string?][]) => ({
  goal: "Ziel",
  items: items.map(([n, state, title]) => ({ n, title: title ?? `item ${n}`, state })),
});

test("a call may leave out finished items, and its answer names the unfinished ones it leaves out", async (t) => {
  await home(t);
  const { hook, subscribe, call } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call(send([1, "done"], [2, "dropped"], [3, "running"], [4, "waiting"], [5, "open"]));
  assert.deepEqual(await call(send([3, "done"], [4, "running"], [5, "open"])), { text: "Recorded." });
  assert.deepEqual(await call(send([4, "done"], [5, "running"], [6, "open"])), { text: "Recorded." });
  const left = await call(send([7, "open"]));
  assert.equal(left.isError, undefined);
  assert.match(left.text!, /^Recorded\. .*unfinished items: 5 \(running\), 6 \(open\)\./);
  assert.deepEqual(
    events.at(-1)!.list!.items.map((item) => [item.n, item.state]),
    [[1, "done"], [2, "dropped"], [3, "done"], [4, "done"], [5, "running"], [6, "open"], [7, "open"]],
  );
});

test("a refused restart may be answered with the unfinished items only", async (t) => {
  await home(t);
  const { hook, subscribe, call } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call(send([1, "running"], [2, "done"], [3, "done"], [4, "open"], [5, "open"]));
  assert.equal((await call(send([1, "done", "x"], [2, "running", "y"], [3, "open", "z"]))).isError, true);
  // Also with other words for the open items: the finished ones are left out, not thrown away.
  assert.deepEqual(await call(send([1, "running", "one"], [4, "open", "four"], [5, "open", "five"])), { text: "Recorded." });
  assert.deepEqual(
    events.at(-1)!.list!.items.map((item) => [item.n, item.title, item.state]),
    [[1, "one", "running"], [2, "item 2", "done"], [3, "item 3", "done"], [4, "four", "open"], [5, "five", "open"]],
  );
});

test("a text block that restarts the list still replaces it at once", async (t) => {
  await home(t);
  const { hook, subscribe, call, refetch } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await call({ goal: "Ziel", items: ["a", "b", "c"].map((title, i) => ({ n: i + 1, title, state: "open" })) });
  await hook("agent.turn.after", completed);
  refetch.mock.mockImplementation(async () => turn("<!-- progress: Neu\n1. [x] x\n2. [ ] y\n3. [ ] z\n-->", "t2"));
  await hook("agent.turn.before", { agent, turnId: "t2" });
  await hook("agent.turn.after", { ...completed, turnId: "t2" });
  assert.deepEqual(events.at(-1)!.list!.items.map((item) => item.title), ["x", "y", "z"]);
});

test("a progress call waits for the restore its turn started", async (t) => {
  const dir = await home(t);
  const data = path.join(dir, "plugin-data", "session-progress");
  const { hook, subscribe, refetch, call } = setup(t);
  const { events } = await subscribe();
  refetch.mock.mockImplementation(async () => turn("<!-- progress: Ziel\n1. [x] a\n2. [ ] b\n-->"));
  await hook("agent.turn.after", completed);
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  await eventually(() => exists(path.join(data, "archived", "a1.json")));
  await hook("agent.turn.before", { agent, turnId: "t2" });
  await call({ goal: "Ziel", items: [{ n: 2, title: "b", state: "done" }] });
  assert.deepEqual(
    events.map((event) => event.list?.items.map((item) => [item.n, item.state])),
    [[[1, "done"], [2, "open"]], undefined, [[1, "done"], [2, "open"]], [[1, "done"], [2, "done"]]],
  );
});

test("a progress call without a workspace, from a background agent, or with bad input records nothing", async (t) => {
  await home(t);
  const { hook, subscribe, call } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  for (const who of [{ ...agent, workspaceId: null }, { ...agent, background: true }]) {
    assert.equal((await call(VALID, who)).isError, true);
  }
  const bad = await call({ goal: "Ziel", items: [{ n: 1, title: "a", state: "open" }, { n: 1, title: "b", state: "done" }] });
  assert.equal(bad.isError, true);
  assert.match(bad.text!, /Item number 1 is used twice/);
  await settle();
  assert.deepEqual(events, []);
});

test("turn.after publishes the parsed list and writes its file", async (t) => {
  const dir = await home(t);
  const { hook, subscribe, refetch, ref, error } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  assert.deepEqual(events.map(shape), [listed()]);
  assert.deepEqual(ref.mock.calls[0]!.arguments, ["a1"]);
  assert.deepEqual(refetch.mock.calls[0]!.arguments, [{ direction: "tail", limit: 1, wholeTurns: true }]);
  assert.equal(await eventually(() => exists(path.join(dir, "plugin-data", "session-progress", "a1.json"))), true);
  assert.equal(error.mock.callCount(), 0);
});

test("turn.after ignores background agents and agents without a workspace", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", { ...completed, agent: { ...agent, background: true } });
  await hook("agent.turn.after", { ...completed, agent: { ...agent, workspaceId: null } });
  assert.equal(refetch.mock.callCount(), 0);
  assert.deepEqual(events, []);
});

test("turn.after keeps a block from a failed turn", async (t) => {
  await home(t);
  const { hook, subscribe } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", { ...completed, outcome: { kind: "failed", error: { message: "boom" } } });
  await hook("agent.turn.after", { ...completed, outcome: { kind: "canceled", reason: "stop" } });
  assert.deepEqual(events.map(shape), [listed()]);
});

test("turn.after without a block keeps the list", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  refetch.mock.mockImplementation(async () => turn("nur Text", "t2"));
  await hook("agent.turn.after", { ...completed, turnId: "t2" });
  await hook("agent.turn.after", { ...completed, turnId: null });
  assert.deepEqual(events.map(shape), [listed()]);
  assert.equal(refetch.mock.callCount(), 2);
});

test("turn.after reads only its own turn", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  refetch.mock.mockImplementation(async () => turn(BLOCK, "t0"));
  await hook("agent.turn.after", completed);
  assert.deepEqual(events, []);
});

test("turn.after drops a read overtaken by a newer turn", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  const read = deferred();
  refetch.mock.mockImplementation(() => read.promise);
  const after = hook("agent.turn.after", completed);
  await settle();
  await hook("agent.turn.before", { agent, turnId: "t2" });
  read.resolve(turn(BLOCK));
  await after;
  assert.deepEqual(events, []);
});

test("turn.after logs and survives a failing refetch", async (t) => {
  await home(t);
  const { hook, subscribe, refetch, error } = setup(t);
  const { events } = await subscribe();
  refetch.mock.mockImplementation(async () => {
    throw new Error("offline");
  });
  assert.equal(await hook("agent.turn.after", completed), undefined);
  assert.deepEqual(events, []);
  assert.equal(error.mock.callCount(), 1);
});

test("archive publishes list null and moves the file aside", async (t) => {
  const dir = await home(t);
  const data = path.join(dir, "plugin-data", "session-progress");
  const { hook, subscribe } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  assert.equal(await eventually(() => exists(path.join(data, "a1.json"))), true);
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  assert.deepEqual(events.at(-1), { agentId: "a1", workspaceId: "w1", list: null });
  assert.equal(await eventually(() => exists(path.join(data, "archived", "a1.json"))), true);
  assert.equal(await exists(path.join(data, "a1.json")), false);
});

test("the next turn brings an archived list back before its first block", async (t) => {
  const dir = await home(t);
  const data = path.join(dir, "plugin-data", "session-progress");
  const { hook, subscribe, refetch, say } = setup(t);
  const { events } = await subscribe();
  refetch.mock.mockImplementation(async () => turn("<!-- progress: Ziel\n1. [x] a\n2. [ ] b\n-->"));
  await hook("agent.turn.after", completed);
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  await eventually(() => exists(path.join(data, "archived", "a1.json")));
  await hook("agent.turn.before", { agent, turnId: "t2" });
  say(0, "<!-- progress:\n2. [x]\n-->");
  assert.equal(await eventually(async () => events.length === 4), true);
  assert.deepEqual(
    events.map((event) => event.list?.items.map((item) => [item.n, item.state])),
    [[[1, "done"], [2, "open"]], undefined, [[1, "done"], [2, "open"]], [[1, "done"], [2, "done"]]],
  );
  assert.equal(await exists(path.join(data, "a1.json")), true);
});

test("an archive during the restore leaves the list archived", async (t) => {
  const dir = await home(t);
  const data = path.join(dir, "plugin-data", "session-progress");
  const { hook, subscribe } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  await eventually(() => exists(path.join(data, "archived", "a1.json")));
  const turnStart = hook("agent.turn.before", { agent, turnId: "t2" });
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T13:00:00Z" });
  await turnStart;
  assert.equal(await exists(path.join(data, "archived", "a1.json")), true);
  assert.equal(await exists(path.join(data, "a1.json")), false);
  assert.equal(events.length, 2);
});

test("an archive during the timeline read brings no list back", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  const read = deferred();
  refetch.mock.mockImplementation(() => read.promise);
  const after = hook("agent.turn.after", completed);
  await settle();
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  read.resolve(turn(BLOCK));
  await after;
  assert.deepEqual(events, []);
});

test("seen stores the current items", async (t) => {
  await home(t);
  const { hook, subscribe, seen } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  assert.deepEqual(await seen("a1"), { ok: true });
  const keys = [{ key: "a", state: "done" }, { key: "b", state: "open" }];
  assert.deepEqual(events.map(shape), [listed(), listed(ITEMS, { at: "T", items: keys })]);
});

test("seen of an unknown agent answers ok and changes nothing", async (t) => {
  await home(t);
  const { subscribe, seen } = setup(t);
  const { events } = await subscribe();
  assert.deepEqual(await seen("nobody"), { ok: true });
  assert.deepEqual(await seen("../x"), { ok: true });
  assert.deepEqual(events, []);
});

test("a second contribute serves the stored list", async (t) => {
  const dir = await home(t);
  const first = setup(t);
  await first.hook("agent.turn.after", completed);
  await eventually(() => exists(path.join(dir, "plugin-data", "session-progress", "a1.json")));
  const second = setup(t);
  const { events } = await second.subscribe();
  await eventually(async () => events.length > 0);
  assert.deepEqual(events.map(shape), [listed()]);
});

test("a subscription stays open until its signal aborts", async (t) => {
  await home(t);
  const { hook, subscribe } = setup(t);
  const { events, controller, returned } = await subscribe();
  // A returned promise would close the subscription when it settles.
  assert.equal(returned, undefined);
  controller.abort();
  await hook("agent.turn.after", completed);
  assert.deepEqual(events, []);
});

test("turn.before subscribes and a closed block publishes before turn.after", async (t) => {
  await home(t);
  const { hook, subscribe, live, say, ref } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  assert.deepEqual(ref.mock.calls[0]!.arguments, ["a1"]);
  say(0, "Los geht's\n<!-- progress: Ziel\n[x] a\n");
  await settle();
  assert.deepEqual(events, []);
  say(0, "[ ] b\n-->");
  // The live update waits for the lists on disk, which can take longer than one tick under load.
  await eventually(async () => events.length > 0);
  assert.deepEqual(events.map(shape), [listed()]);
  assert.equal(live[0]!.released, 0);
});

test("a failing live board update is logged, not thrown", async (t) => {
  await home(t);
  const { hook, say, error } = setup(t);
  t.mock.method(ProgressBoard.prototype, "apply", () => {
    throw new Error("boom");
  });
  await hook("agent.turn.before", { agent, turnId: "t1" });
  say(0, BLOCK);
  assert.equal(await eventually(async () => error.mock.callCount() > 0), true);
});

test("the live path ignores other events and other items", async (t) => {
  await home(t);
  const { hook, subscribe, live } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  const handler = live[0]!.handler;
  handler({ agentId: "a1", event: { type: "timeline", turnId: "t1", item: { type: "reasoning", text: BLOCK } } });
  handler({ agentId: "a1", event: { type: "replacement", epoch: "e" } });
  handler({ agentId: "a1", event: { type: "rewind", epoch: "e", seq: 2, retireFromSeq: 1 } });
  handler({ agentId: "a1", event: { type: "turn_completed", turnId: "t1" } });
  handler(undefined);
  await settle();
  assert.deepEqual(events, []);
});

test("turn.before leaves background agents and agents without a workspace unsubscribed", async (t) => {
  await home(t);
  const { hook, timelineSubscribe } = setup(t);
  await hook("agent.turn.before", { agent: { ...agent, background: true }, turnId: "t1" });
  await hook("agent.turn.before", { agent: { ...agent, workspaceId: null }, turnId: "t1" });
  assert.equal(timelineSubscribe.mock.callCount(), 0);
});

test("turn.after and archive unsubscribe", async (t) => {
  await home(t);
  const { hook, subscribe, live, say } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await hook("agent.turn.after", { ...completed, turnId: null });
  assert.equal(live[0]!.released, 1);
  await hook("agent.turn.before", { agent, turnId: "t2" });
  await hook("agent.archive.after", { agent, archivedAt: "2026-12-10T12:00:00Z" });
  assert.equal(live[1]!.released, 1);
  // A late event after the release changes nothing.
  say(1, BLOCK);
  await settle();
  assert.deepEqual(events, []);
});

test("a subscription released before it is ready logs nothing, a failing live one does", async (t) => {
  await home(t);
  const { hook, timelineSubscribe, error } = setup(t);
  const rejects: ((error: Error) => void)[] = [];
  timelineSubscribe.mock.mockImplementation((_handler: (update: unknown) => void) => {
    const ready = new Promise<void>((_resolve, reject) => void rejects.push(reject));
    const index = rejects.length - 1;
    return Object.assign(() => void rejects[index]!(new Error("Subscription released")), { ready, subscriptionId: "s" });
  });
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await hook("agent.turn.after", { ...completed, turnId: null });
  await settle();
  assert.equal(error.mock.callCount(), 0);
  await hook("agent.turn.before", { agent, turnId: "t2" });
  rejects[1]!(new Error("boom"));
  await settle();
  assert.equal(error.mock.callCount(), 1);
});

test("a new turn releases the previous live subscription", async (t) => {
  await home(t);
  const { hook, live } = setup(t);
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await hook("agent.turn.before", { agent, turnId: "t2" });
  assert.deepEqual(live.map((entry) => entry.released), [1, 0]);
});

test("the plugin's cleanup releases every live subscription", async (t) => {
  await home(t);
  const { hook, live, cleanup } = setup(t);
  await hook("agent.turn.before", { agent, turnId: "t1" });
  await hook("agent.turn.before", { agent: { ...agent, id: "a2" }, turnId: "t1" });
  cleanup();
  assert.deepEqual(live.map((entry) => entry.released), [1, 1]);
});

test("a failing live subscribe is logged and the turn still ends with its list", async (t) => {
  await home(t);
  const { hook, subscribe, timelineSubscribe, error } = setup(t);
  const { events } = await subscribe();
  timelineSubscribe.mock.mockImplementation(() => {
    throw new Error("offline");
  });
  assert.equal(await hook("agent.turn.before", { agent, turnId: "t1" }), undefined);
  await hook("agent.turn.after", completed);
  assert.deepEqual(events.map(shape), [listed()]);
  assert.equal(error.mock.callCount(), 1);
});

test("a hook logs its own failure and returns nothing", async (t) => {
  await home(t);
  const { hook, error } = setup(t);
  const names = ["agent.open.before", "agent.turn.before", "agent.turn.after", "agent.archive.after"];
  for (const name of names) {
    assert.equal(await hook(name, {}), undefined);
    assert.equal(await hook(name, undefined), undefined);
  }
  assert.equal(error.mock.callCount(), names.length * 2);
});

const FIRST = "Los\n<!-- progress: Ziel\n1. [ ] a\n2. [ ] b\n-->";
// The done time is the plugin's clock; the tests check it separately.
const undated = <T,>(value: T): T => JSON.parse(JSON.stringify(value, (key, v) => (key === "doneAt" ? undefined : v)));
const SECOND = "Weiter\n<!-- progress:\n1. [x] a\n-->";
const NUMBERED_RESULT = [
  { n: 1, title: "a", state: "done", you: false },
  { n: 2, title: "b", state: "open", you: false },
];

test("turn.after applies every block of the turn in order", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  refetch.mock.mockImplementation(async () => turn(`${FIRST}\n${SECOND}`));
  await hook("agent.turn.after", completed);
  assert.deepEqual(events.map(shape).map(undated), [listed(NUMBERED_RESULT)]);
  // Created and finished in one turn: item 1 got done in this list, so it has its time.
  assert.equal(typeof events[0]!.list!.items[0]!.doneAt, "string");
});

test("live then turn end emits once", async (t) => {
  await home(t);
  const { hook, subscribe, refetch, say } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.before", { agent, turnId: "t1" });
  say(0, FIRST);
  await eventually(async () => events.length === 1);
  say(0, SECOND);
  await eventually(async () => events.length === 2);
  refetch.mock.mockImplementation(async () => ({
    entries: [
      { turnId: "t1", item: { type: "assistant_message", text: FIRST } },
      { turnId: "t1", item: { type: "assistant_message", text: SECOND } },
    ],
  }));
  await hook("agent.turn.after", completed);
  await settle();
  assert.equal(events.length, 2);
  assert.deepEqual(undated(shape(events[1]!)), listed(NUMBERED_RESULT));
  assert.equal(typeof events[1]!.list!.items[0]!.doneAt, "string");
});

test("a legacy agent's full list still replaces", async (t) => {
  await home(t);
  const { hook, subscribe, refetch } = setup(t);
  const { events } = await subscribe();
  await hook("agent.turn.after", completed);
  refetch.mock.mockImplementation(async () => turn("<!-- progress: Ziel\n[x] c\n-->", "t2"));
  await hook("agent.turn.after", { ...completed, turnId: "t2" });
  assert.deepEqual(events.map(shape), [listed(), listed([{ title: "c", state: "done", you: false }])]);
});

// Agents forget to close an item they moved past; a block that may leave out lines hid that as "unchanged". A call may
// leave out finished items only, and its answer names the others.
test("every block is the whole list, a call may leave out finished items", () => {
  assert.match(BLOCK_INSTRUCTION, /Every block holds the whole list: every item with its state now, done and dropped ones/);
  assert.match(TOOL_INSTRUCTION, /A call may leave out items you already sent as done or dropped; every other item is in it/);
  assert.doesNotMatch(BLOCK_INSTRUCTION, /leave out items/);
  assert.doesNotMatch(TOOL_INSTRUCTION, /holds the whole list/);
});

// The tool sees a restart by the finished items' numbers, so a call from memory must not leave them out.
test("an agent that lost its list sends the whole one again", () => {
  assert.match(TOOL_INSTRUCTION, /can no longer see your earlier list[^.]*whole list again, done and dropped items included/);
  assert.match(TOOL_INSTRUCTION, /If the tool answers with the list it has stored, continue that one/);
  assert.match(BLOCK_INSTRUCTION, /can no longer see your earlier list[^.]*whole list again and keep every number/);
});

test("both instructions name paseo's agent-message marker and hold no German", () => {
  for (const text of [TOOL_INSTRUCTION, BLOCK_INSTRUCTION]) {
    assert.match(text, /<paseo-message kind="agent-message" \.\.\.\/>/);
    assert.doesNotMatch(text, /paseo-system|wartet/);
  }
});

test("both instructions keep the list for autonomous tasks from other agents", () => {
  for (const text of [TOOL_INSTRUCTION, BLOCK_INSTRUCTION]) {
    assert.match(text, /task came from another agent[^\n]*not a check-in/);
  }
});

// Agents write text almost only at a turn's end, so a block came too late (242 of 255 blocks); tool calls happen
// all through a turn. Agents that knew both wrote blocks next to a working tool.
test("an agent with the tool reads nothing about the block, one without it nothing about the tool", () => {
  assert.match(TOOL_INSTRUCTION, /`progress` tool/);
  assert.match(TOOL_INSTRUCTION, /mcp__paseo__progress/);
  assert.match(TOOL_INSTRUCTION, /tool search/i);
  // Some hosts prefix the name, so the name in the deferred list is not the one to call.
  assert.match(TOOL_INSTRUCTION, /call it by the name the loaded tool shows/);
  assert.match(TOOL_INSTRUCTION, /whenever an item changes state, also in the middle of a turn/);
  assert.match(TOOL_INSTRUCTION, /While nothing changes, do not call it/);
  assert.doesNotMatch(TOOL_INSTRUCTION, /block\b|<!--|-->|@you/);
  assert.doesNotMatch(BLOCK_INSTRUCTION, /`progress`|mcp__|tool search/);
});

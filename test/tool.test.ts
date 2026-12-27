import { test } from "node:test";
import assert from "node:assert/strict";
import { applyBlock } from "../server/merge.ts";
import { TOOL_DESCRIPTION, toBlock, toolInput } from "../server/tool.ts";
import { parseBlocks } from "../shared/parse.ts";

const input = {
  goal: "Ziel",
  items: [
    { n: 1, title: "a", state: "done" },
    { n: 2, title: "b", state: "open", you: true },
    { n: 3, title: "c", state: "running", detail: "läuft", you: true },
  ],
};

test("toBlock keeps numbers, states and details, and `you` only on open items", () => {
  assert.deepEqual(toBlock(toolInput.parse(input)), {
    goal: "Ziel",
    numbered: true,
    partial: true,
    items: [
      { n: 1, title: "a", state: "done", you: false },
      { n: 2, title: "b", state: "open", you: true },
      { n: 3, title: "c", state: "running", detail: "läuft", you: false },
    ],
  });
});

test("a tool call applies like the same text block, also when it restarts the list", () => {
  const text = "<!-- progress: Ziel\n1. [x] a\n2. [ ] b @you\n3. [>] c | läuft\n-->";
  assert.deepEqual(applyBlock(null, toBlock(toolInput.parse(input))), applyBlock(null, parseBlocks(text)[0]!));
  const stored = applyBlock(null, parseBlocks("<!-- progress: Alt\n1. [x] p\n2. [x] q\n3. [ ] r\n4. [ ] s\n-->")[0]!);
  const restart = { goal: "Neu", items: [1, 2, 3].map((n) => ({ n, title: `neu ${n}`, state: "open" })) };
  assert.deepEqual(
    applyBlock(stored, toBlock(toolInput.parse(restart))).items.map((item) => item.n),
    [1, 2, 3],
  );
});

test("toolInput rejects what the agent must fix", () => {
  const bad = [
    { goal: "Ziel", items: [] },
    { goal: "Ziel", items: [{ n: 1, title: "   ", state: "open" }] },
    { goal: "Ziel", items: [{ n: 1, title: "a", state: "open" }, { n: 1, title: "b", state: "done" }] },
    { goal: "Ziel", items: [{ n: 1, title: "x".repeat(121), state: "open" }] },
    { goal: "Ziel", items: [{ n: 1, title: "a", state: "open", detail: "x".repeat(161) }] },
    { goal: "Ziel", items: [{ n: 1000, title: "a", state: "open" }] },
    { goal: "Ziel", items: [{ n: 1, title: "a", state: "blocked" }] },
    { goal: "Ziel", items: Array.from({ length: 101 }, (_, i) => ({ n: i + 1, title: "a", state: "open" })) },
  ];
  for (const value of bad) assert.equal(toolInput.safeParse(value).success, false, JSON.stringify(value).slice(0, 80));
  const dup = toolInput.safeParse(bad[2]);
  assert.match(dup.error!.issues[0]!.message, /number 1 .*twice/i);
});

test("the description limits who calls the tool", () => {
  assert.match(TOOL_DESCRIPTION, /only when your own instructions ask/i);
  // An agent another agent started has its own session and list; only a subagent inside a session shares it.
  assert.match(TOOL_DESCRIPTION, /Never call it as a subagent started inside another agent's session: your call would/);
  assert.doesNotMatch(TOOL_DESCRIPTION, /helper|working for another agent/);
});

test("the description says which items a call may leave out", () => {
  assert.match(TOOL_DESCRIPTION, /every item with its number.* sent as done or dropped may be left out/);
});

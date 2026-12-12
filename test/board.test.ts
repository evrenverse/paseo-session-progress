import { test } from "node:test";
import assert from "node:assert/strict";
import { ProgressBoard } from "../server/board.ts";
import type { Entry } from "../server/store.ts";
import type { BoardEvent } from "../shared/contracts.ts";
import type { Block } from "../shared/parse.ts";

const PARSED: Block = {
  goal: "G",
  numbered: false,
  items: [
    { title: "Plan  A", state: "done", you: false },
    { title: "b", detail: "d", state: "open", you: true },
  ],
};
const T1 = new Date("2026-12-10T10:00:00.000Z");
const T2 = new Date("2026-12-10T11:00:00.000Z");
const T3 = new Date("2026-12-10T12:00:00.000Z");

function setup() {
  const persisted: [string, Entry | null][] = [];
  const events: BoardEvent[] = [];
  const board = new ProgressBoard((agentId, entry) => persisted.push([agentId, entry]));
  board.onChange((event) => events.push(event));
  return { board, persisted, events };
}

const listAt = (at: Date, seen: Entry["list"]["seen"] = null) => ({
  goal: PARSED.goal,
  items: PARSED.items,
  updatedAt: at.toISOString(),
  seen,
});
const NUMBERED: Block = {
  goal: "G",
  numbered: true,
  items: [
    { n: 1, title: "a", state: "open", you: false },
    { n: 2, title: "b", state: "open", you: false },
  ],
};
const A_DONE: Block = { goal: "", numbered: true, items: [{ n: 1, title: "a", state: "done", you: false }] };

test("apply emits once and persists", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  const list = listAt(T1);
  assert.deepEqual(events, [{ agentId: "a1", workspaceId: "w1", list }]);
  assert.deepEqual(persisted, [["a1", { workspaceId: "w1", list }]]);
  assert.deepEqual(board.snapshot(), events);
});

test("the same list again changes nothing", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  // Same items with keys in another order, as a list read back from disk has them.
  const items = PARSED.items.map(({ title, detail, state, you }) => ({ you, state, title, ...(detail ? { detail } : {}) }));
  board.apply("a1", "w1", [{ goal: "G", numbered: false, items }], T2);
  assert.equal(events.length, 1);
  assert.equal(persisted.length, 1);
  assert.equal(board.snapshot()[0]!.list!.updatedAt, T1.toISOString());
});

test("a changed list or workspace is set again", () => {
  const { board, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  board.apply("a1", "w1", [{ ...PARSED, goal: "H" }], T2);
  board.apply("a1", "w2", [{ ...PARSED, goal: "H" }], T2);
  assert.deepEqual(events.map((e) => [e.workspaceId, e.list?.goal]), [["w1", "G"], ["w1", "H"], ["w2", "H"]]);
});

test("apply keeps seen", () => {
  const { board, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  board.markSeen("a1", T1);
  board.apply("a1", "w1", [{ ...PARSED, goal: "H" }], T2);
  assert.equal(events.at(-1)!.list!.seen?.at, T1.toISOString());
});

test("markSeen stores keys and states and emits", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  board.markSeen("a1", T2);
  const seen = { at: T2.toISOString(), items: [{ key: "plan a", state: "done" as const }, { key: "b", state: "open" as const }] };
  assert.deepEqual(events.at(-1), { agentId: "a1", workspaceId: "w1", list: listAt(T1, seen) });
  assert.deepEqual(persisted.at(-1), ["a1", { workspaceId: "w1", list: listAt(T1, seen) }]);
});

test("markSeen of an unknown agent does nothing", () => {
  const { board, persisted, events } = setup();
  board.markSeen("nobody", T1);
  assert.deepEqual([events, persisted, board.snapshot()], [[], [], []]);
});

test("remove emits list null and persists null", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  board.remove("a1");
  assert.deepEqual(events.at(-1), { agentId: "a1", workspaceId: "w1", list: null });
  assert.deepEqual(persisted.at(-1), ["a1", null]);
  assert.deepEqual(board.snapshot(), []);
});

test("load fills the snapshot without events", () => {
  const { board, persisted, events } = setup();
  board.load(new Map([["a1", { workspaceId: "w1", list: listAt(T1) }]]));
  assert.deepEqual(board.snapshot(), [{ agentId: "a1", workspaceId: "w1", list: listAt(T1) }]);
  assert.deepEqual([events, persisted], [[], []]);
});

test("an unsubscribed listener hears nothing", () => {
  const board = new ProgressBoard(() => {});
  const events: BoardEvent[] = [];
  board.onChange((event) => events.push(event))();
  board.apply("a1", "w1", [PARSED], T1);
  assert.deepEqual(events, []);
});

test("apply folds several blocks in order", () => {
  const { board, events } = setup();
  board.apply("a1", "w1", [NUMBERED, A_DONE], T1);
  assert.equal(events.length, 1);
  // Item 1 got done in this list, so it has the apply's time.
  assert.deepEqual(events[0]!.list!.items, [
    { n: 1, title: "a", state: "done", you: false, doneAt: T1.toISOString() },
    { n: 2, title: "b", state: "open", you: false },
  ]);
  assert.equal(events[0]!.list!.goal, "G");
});

test("apply with an unchanged result emits nothing", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [NUMBERED, A_DONE], T1);
  board.apply("a1", "w1", [NUMBERED, A_DONE], T2);
  assert.equal(events.length, 1);
  assert.equal(persisted.length, 1);
});

test("apply without blocks does nothing", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [], T1);
  assert.deepEqual([events, persisted, board.snapshot()], [[], [], []]);
});

test("markSeen stores number keys", () => {
  const { board } = setup();
  board.apply("a1", "w1", [NUMBERED], T1);
  board.markSeen("a1", T2);
  assert.deepEqual(board.snapshot()[0]!.list!.seen?.items, [
    { key: "#1", state: "open" },
    { key: "#2", state: "open" },
  ]);
});

const TITLELESS: Block = { goal: "", numbered: true, items: [{ n: 3, title: "", detail: "gelandet", state: "done", you: false }] };

test("a numbered block without a usable line keeps a legacy list", () => {
  const { board, persisted, events } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  board.apply("a1", "w1", [TITLELESS], T2);
  assert.equal(events.length, 1);
  assert.equal(persisted.length, 1);
  assert.deepEqual(board.snapshot()[0]!.list, listAt(T1));
});

test("a numbered block without a usable line writes nothing for a new agent", () => {
  const { board, persisted, events } = setup();
  assert.equal(board.apply("a1", "w1", [TITLELESS], T1), undefined);
  assert.deepEqual([events, persisted, board.snapshot()], [[], [], []]);
});

test("the turn end replaying its blocks keeps the done time of the live update", () => {
  const { board } = setup();
  const running: Block = { goal: "", numbered: true, items: [{ n: 1, title: "a", state: "running", you: false }] };
  const done: Block = { goal: "", numbered: true, items: [{ n: 1, title: "a", state: "done", you: false }] };
  board.apply("a1", "w1", [NUMBERED], T1);
  board.apply("a1", "w1", [running], T1);
  board.apply("a1", "w1", [done], T2);
  const list = board.apply("a1", "w1", [running, done], T3);
  assert.equal(list?.items[0]?.doneAt, T2.toISOString());
});

const line = (n: number, title: string, state: "done" | "open" = "open") => ({ n, title, state, you: false }) as const;
const OLD: Block = { goal: "G", numbered: true, items: [line(1, "a", "done"), line(2, "b", "done"), line(3, "c"), line(4, "d")] };
const RESTART: Block = { goal: "", numbered: true, items: [line(1, "x", "done"), line(2, "y"), line(3, "z")] };

test("a restart's done items get no done time from the old items", () => {
  const { board } = setup();
  board.apply("a1", "w1", [OLD], T1);
  const list = board.apply("a1", "w1", [RESTART], T2);
  assert.deepEqual(list?.items.map((item) => [item.n, item.title, item.doneAt]), [
    [1, "x", undefined],
    [2, "y", undefined],
    [3, "z", undefined],
  ]);
});

test("replaying a restart block at turn end changes nothing", () => {
  const { board, events } = setup();
  board.apply("a1", "w1", [OLD], T1);
  board.apply("a1", "w1", [RESTART], T2);
  board.apply("a1", "w1", [RESTART], T3);
  assert.equal(events.length, 2);
});

test("replaying a legacy block keeps its done times", () => {
  const { board } = setup();
  board.apply("a1", "w1", [PARSED], T1);
  const list = board.apply("a1", "w1", [PARSED], T2);
  assert.equal(list?.items[0]?.doneAt, undefined);
  const later: Block = { ...PARSED, items: [{ title: "c", state: "open", you: false }, ...PARSED.items] };
  board.apply("a1", "w1", [later], T2);
  const done: Block = { ...later, items: later.items.map((item) => ({ ...item, state: "done" as const })) };
  board.apply("a1", "w1", [done], T3);
  assert.equal(board.apply("a1", "w1", [done], T3)?.items[0]?.doneAt, T3.toISOString());
  assert.equal(board.apply("a1", "w1", [done], new Date("2026-12-11T00:00:00.000Z"))?.items[0]?.doneAt, T3.toISOString());
});

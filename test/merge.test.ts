import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProgressItem, ProgressState } from "../shared/contracts.ts";
import type { Block } from "../shared/parse.ts";
import { applyBlock, replaces, stampDone, type Core } from "../server/merge.ts";

const it = (n: number | undefined, title: string, state: ProgressState = "open", detail?: string): ProgressItem => ({
  ...(n === undefined ? {} : { n }),
  title,
  ...(detail === undefined ? {} : { detail }),
  state,
  you: false,
});
const numbered = (items: ProgressItem[], goal = ""): Block => ({ goal, numbered: true, items });
const core = (items: ProgressItem[], goal = "G"): Core => ({ goal, items });
const summary = (list: Core) => list.items.map((item) => [item.n, item.title, item.state, item.detail]);

test("a legacy block replaces a legacy list", () => {
  const items = [it(undefined, "x"), it(undefined, "y", "done")];
  assert.deepEqual(applyBlock(core([it(undefined, "a")]), { goal: "B", numbered: false, items }), {
    goal: "B",
    items,
  });
});

test("a legacy block leaves a numbered list unchanged", () => {
  const stored = core([it(1, "a"), it(2, "b")]);
  const block: Block = { goal: "B", numbered: false, items: [it(undefined, "x", "done")] };
  assert.equal(replaces(stored, block), false);
  assert.deepEqual(applyBlock(stored, block), stored);
});

const FIVE = core([it(1, "Schema"), it(2, "Backfill"), it(3, "Switch reads"), it(4, "Keep old table?", "waiting"), it(5, "Docs")]);

test("a numbered block that restarts at 1 with mostly new titles replaces the list", () => {
  const block = numbered([it(1, "Review", "done"), it(2, "Fix  tests", "running"), it(3, "Release")]);
  assert.equal(replaces(FIVE, block), true);
  assert.deepEqual(summary(applyBlock(FIVE, block)), [
    [1, "Review", "done", undefined],
    [2, "Fix  tests", "running", undefined],
    [3, "Release", "open", undefined],
  ]);
});

test("a restart needs item 1 and three titled lines the list has", () => {
  const without1 = numbered([it(2, "x"), it(3, "y"), it(4, "z")]);
  const two = numbered([it(1, "x"), it(2, "y"), it(6, "z")]);
  const titleless = numbered([it(1, "x"), it(2, "y"), it(3, "", "done")]);
  for (const block of [without1, two, titleless]) assert.equal(replaces(FIVE, block), false);
});

test("a whole list with mostly the same titles merges", () => {
  const block = numbered([it(1, " schema", "done"), it(2, "BACKFILL", "done"), it(3, "Switch the reads")]);
  assert.equal(replaces(FIVE, block), false);
  assert.equal(applyBlock(FIVE, block).items.length, 5);
});

test("a numbered block replaces a legacy list", () => {
  const stored = core([it(undefined, "x"), it(undefined, "y")]);
  assert.deepEqual(summary(applyBlock(stored, numbered([it(1, "a"), it(2, "b")]))), [
    [1, "a", "open", undefined],
    [2, "b", "open", undefined],
  ]);
});

test("a partial update changes only its lines", () => {
  const stored = core([it(1, "a", "done"), it(2, "b", "running"), it(3, "c")]);
  const next = applyBlock(stored, numbered([it(2, "b", "done", "ok"), it(4, "d")]));
  assert.deepEqual(summary(next), [
    [1, "a", "done", undefined],
    [2, "b", "done", "ok"],
    [3, "c", "open", undefined],
    [4, "d", "open", undefined],
  ]);
});

test("a line without a detail clears the detail", () => {
  const next = applyBlock(core([it(1, "a", "running", "läuft")]), numbered([it(1, "a", "done")]));
  assert.deepEqual(next.items, [it(1, "a", "done")]);
});

test("an empty title keeps the stored title", () => {
  const next = applyBlock(core([it(3, "Plan 3")]), numbered([it(3, "", "done", "gelandet")]));
  assert.deepEqual(next.items, [it(3, "Plan 3", "done", "gelandet")]);
});

test("an empty title for an unknown number is ignored", () => {
  const next = applyBlock(core([it(1, "a")]), numbered([it(9, "", "done")]));
  assert.deepEqual(next.items, [it(1, "a")]);
});

test("items are sorted by number", () => {
  const next = applyBlock(core([it(1, "a"), it(3, "c")]), numbered([it(5, "e"), it(2, "b")]));
  assert.deepEqual(
    next.items.map((item) => item.n),
    [1, 2, 3, 5],
  );
});

test("a later line for the same number wins", () => {
  const next = applyBlock(null, numbered([it(1, "a", "running"), it(1, "a", "done")]));
  assert.deepEqual(next.items, [it(1, "a", "done")]);
});

test("an empty goal keeps the stored goal", () => {
  assert.equal(applyBlock(core([it(1, "a")], "Ziel"), numbered([it(2, "b")])).goal, "Ziel");
  assert.equal(applyBlock(core([it(1, "a")], "Ziel"), numbered([it(2, "b")], "Neu")).goal, "Neu");
  assert.equal(applyBlock(null, numbered([it(1, "a")])).goal, "");
});

test("applying a block twice gives the same list", () => {
  const stored = core([it(1, "a", "done"), it(2, "b", "running", "x")]);
  const block = numbered([it(2, "", "done", "ok"), it(3, "c"), it(3, "c", "running")], "H");
  const once = applyBlock(stored, block);
  assert.deepEqual(applyBlock(once, block), once);
});

test("the stored list is not changed", () => {
  const stored = core([it(1, "a", "running", "x")]);
  const copy = structuredClone(stored);
  applyBlock(stored, numbered([it(1, "", "done"), it(2, "b")], "H"));
  assert.deepEqual(stored, copy);
});

test("the 100 cap drops low-numbered done items first, then dropped, never open", () => {
  const done = Array.from({ length: 90 }, (_, i) => it(i + 1, `d${i + 1}`, "done"));
  const open = Array.from({ length: 15 }, (_, i) => it(i + 91, `o${i + 91}`));
  const capped = applyBlock(null, numbered([...done, ...open]));
  assert.equal(capped.items.length, 100);
  assert.equal(capped.items[0]!.n, 6);
  assert.equal(capped.items.filter((item) => item.state === "open").length, 15);

  const many = Array.from({ length: 98 }, (_, i) => it(i + 1, `o${i + 1}`));
  const dropped = Array.from({ length: 5 }, (_, i) => it(i + 99, `x${i + 99}`, "dropped"));
  const kept = applyBlock(null, numbered([...many, ...dropped]));
  assert.equal(kept.items.length, 100);
  assert.deepEqual(
    kept.items.filter((item) => item.state === "dropped").map((item) => item.n),
    [102, 103],
  );
});

const NOW = new Date("2026-12-10T19:47:00.000Z");
const EARLIER = "2026-12-09T08:00:00.000Z";
const stamped = (items: ProgressItem[]) => items.map((item) => [item.n, item.state, item.doneAt]);

test("an item that gets done gets the time", () => {
  assert.deepEqual(stamped(stampDone([it(1, "a", "running")], [it(1, "a", "done")], false, NOW)), [
    [1, "done", NOW.toISOString()],
  ]);
});

test("a done item keeps its time when its title or detail changes", () => {
  const before = [{ ...it(1, "a", "done"), doneAt: EARLIER }];
  assert.deepEqual(stamped(stampDone(before, [it(1, "a neu", "done", "korrigiert")], false, NOW)), [[1, "done", EARLIER]]);
});

test("a reopened item loses its time and gets a new one when it is done again", () => {
  const before = [{ ...it(1, "a", "done"), doneAt: EARLIER }];
  const reopened = stampDone(before, [it(1, "a", "running")], false, NOW);
  assert.deepEqual(stamped(reopened), [[1, "running", undefined]]);
  assert.deepEqual(stamped(stampDone(reopened, [it(1, "a", "done")], false, NOW)), [[1, "done", NOW.toISOString()]]);
});

test("a new done item gets the time in an existing list, none in a starting or replacing one", () => {
  assert.deepEqual(stamped(stampDone([it(1, "a")], [it(1, "a"), it(2, "b", "done")], false, NOW)), [
    [1, "open", undefined],
    [2, "done", NOW.toISOString()],
  ]);
  assert.deepEqual(stamped(stampDone(null, [it(1, "a", "done")], true, NOW)), [[1, "done", undefined]]);
});

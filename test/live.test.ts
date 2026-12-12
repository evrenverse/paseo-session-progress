import { test } from "node:test";
import assert from "node:assert/strict";
import { TurnReader } from "../server/live.ts";

const A = { title: "a", state: "open", you: false };
const B = { title: "b", state: "running", you: false };
const legacy = (goal: string, ...items: object[]) => ({ goal, numbered: false, items });

test("feed returns nothing until a block closes, then the block", () => {
  const reader = new TurnReader();
  assert.deepEqual(reader.feed("Text davor <!-- progress: G\n[ ] a\n"), []);
  assert.deepEqual(reader.feed("[>] b\n-->"), [legacy("G", A, B)]);
});

test("cumulative messages give their blocks again, in order", () => {
  const reader = new TurnReader();
  const first = "Hallo\n<!-- progress: G\n[ ] a\n-->";
  assert.deepEqual(reader.feed(first), [legacy("G", A)]);
  assert.deepEqual(reader.feed(`${first}\nweiter`), [legacy("G", A)]);
  const grown = `${first}\nweiter\n<!-- progress: H\n[>] b\n-->`;
  assert.deepEqual(reader.feed(grown), [legacy("G", A), legacy("H", B)]);
});

test("whole messages one after another give each its own block", () => {
  const reader = new TurnReader();
  assert.deepEqual(reader.feed("Schritt 1\n<!-- progress: G\n[ ] a\n-->"), [legacy("G", A)]);
  assert.deepEqual(reader.feed("Zwischenmeldung ohne Block"), []);
  assert.deepEqual(reader.feed("Schritt 2\n<!-- progress: G\n[>] b\n-->"), [legacy("G", B)]);
});

test("one message with two blocks returns both in order", () => {
  const reader = new TurnReader();
  const text = "<!-- progress: G\n1. [ ] a\n2. [ ] b\n-->\nArbeit\n<!-- progress:\n1. [x] a\n-->\nweiter";
  assert.deepEqual(reader.feed(text), [
    {
      goal: "G",
      numbered: true,
      items: [
        { n: 1, title: "a", state: "open", you: false },
        { n: 2, title: "b", state: "open", you: false },
      ],
    },
    { goal: "", numbered: true, items: [{ n: 1, title: "a", state: "done", you: false }] },
  ]);
  // Only what follows the last block stays.
  assert.ok(reader.buffered <= "\nweiter".length);
});

test("an opener split across two feeds is still found", () => {
  const reader = new TurnReader();
  assert.deepEqual(reader.feed(`${"x".repeat(500)}<!-- pro`), []);
  assert.deepEqual(reader.feed("gress: G\n[ ] a\n-->"), [legacy("G", A)]);
});

test("the buffer stays small without a block", () => {
  const reader = new TurnReader();
  assert.deepEqual(reader.feed("x".repeat(100_000)), []);
  assert.ok(reader.buffered < 64);
  assert.deepEqual(reader.feed("<!-- progress: G\n[ ] a\n-->"), [legacy("G", A)]);
  assert.ok(reader.buffered < 64);
});

test("an opener that never closes does not grow the buffer forever", () => {
  const reader = new TurnReader();
  reader.feed("<!-- progress: G\n");
  for (let i = 0; i < 100; i++) reader.feed("y".repeat(1_000));
  assert.ok(reader.buffered < 40_000);
  assert.deepEqual(reader.feed("<!-- progress: G\n[ ] a\n-->"), [legacy("G", A)]);
});

test("an opener without a colon is buffered too", () => {
  const reader = new TurnReader();
  assert.deepEqual(reader.feed(`${"x".repeat(500)}<!-- Progress\n1. [ ] a\n`), []);
  assert.deepEqual(reader.feed("-->").map((block) => block.items.map((item) => item.n)), [[1]]);
});

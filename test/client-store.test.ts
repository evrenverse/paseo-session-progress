import { test } from "node:test";
import assert from "node:assert/strict";
import { ClientBoard } from "../client/store.ts";
import type { ProgressList } from "../shared/contracts.ts";

const list = (goal: string): ProgressList => ({
  goal,
  items: [{ title: "a", state: "open", you: false }],
  updatedAt: "2026-12-10T10:00:00.000Z",
  seen: null,
});

test("apply stores and get returns", () => {
  const board = new ClientBoard();
  assert.equal(board.get("a1"), null);
  board.apply({ agentId: "a1", workspaceId: "w1", list: list("G") });
  assert.deepEqual(board.get("a1"), list("G"));
});

test("list null removes", () => {
  const board = new ClientBoard();
  board.apply({ agentId: "a1", workspaceId: "w1", list: list("G") });
  board.apply({ agentId: "a1", workspaceId: "w1", list: null });
  assert.equal(board.get("a1"), null);
});

test("each change bumps version and calls listeners once", () => {
  const board = new ClientBoard();
  let calls = 0;
  const unsubscribe = board.subscribe(() => calls++);
  const before = board.version;
  board.apply({ agentId: "a1", workspaceId: "w1", list: list("G") });
  assert.equal(board.version, before + 1);
  assert.equal(calls, 1);
  board.apply({ agentId: "a1", workspaceId: "w1", list: null });
  assert.equal(board.version, before + 2);
  assert.equal(calls, 2);
  unsubscribe();
  board.apply({ agentId: "a1", workspaceId: "w1", list: list("H") });
  assert.equal(calls, 2);
});

test("apply works detached, as a subscription callback", () => {
  const board = new ClientBoard();
  const { apply } = board;
  apply({ agentId: "a1", workspaceId: "w1", list: list("G") });
  assert.deepEqual(board.get("a1"), list("G"));
});

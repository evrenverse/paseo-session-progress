import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProgressItem, ProgressState } from "../shared/contracts.ts";
import { clock, doneLabel, countParts, counts, delta, deltaLine, look, pillTitle, recentFirst, visibleDone, type Counts } from "../shared/summary.ts";

const ITEMS: ProgressItem[] = [
  { title: "Schema designed", detail: "3 drafts", state: "done", you: false },
  { title: "Backfill · step 3", detail: "check around 19:30", state: "running", you: false },
  { title: "Keep the old table?", detail: "else at 18:05", state: "waiting", you: false },
  { title: "Update main", state: "open", you: false },
  { title: "Approve release notes", state: "open", you: true },
  { title: "Load test", detail: "not needed", state: "dropped", you: false },
];

const item = (title: string, state: ProgressState): ProgressItem => ({ title, state, you: false });
const tally = (over: Partial<Counts>): Counts => ({ done: 0, running: 0, waiting: 0, open: 0, dropped: 0, total: 0, ...over });

test("counts", () => {
  assert.deepEqual(counts(ITEMS), { done: 1, running: 1, waiting: 1, open: 2, dropped: 1, total: 5 });
});

test("look", () => {
  assert.deepEqual(look(counts(ITEMS)), { icon: "MessageCircleQuestion", tone: "warning" });
  assert.deepEqual(look(tally({ done: 3, total: 3 })), { icon: "CircleCheckBig", tone: "success" });
  assert.deepEqual(look(tally({ done: 1, open: 2, total: 3 })), { icon: "ListChecks", tone: "muted" });
  assert.deepEqual(look(tally({ dropped: 1 })), { icon: "ListChecks", tone: "muted" });
});

test("pillTitle", () => {
  assert.equal(pillTitle(tally({ done: 4, total: 13, waiting: 1, open: 8 })), "4 von 13 erledigt · 1 wartet auf dich");
  assert.equal(pillTitle(tally({ done: 4, total: 13, open: 9 })), "4 von 13 erledigt");
  assert.equal(pillTitle(tally({ done: 0, total: 2, waiting: 2 })), "0 von 2 erledigt · 2 warten auf dich");
});

test("delta without seen is null", () => {
  assert.equal(delta(ITEMS, null), null);
});

test("delta", () => {
  const seen = { at: "T", items: [{ key: "a", state: "open" as const }, { key: "d", state: "open" as const }, { key: "e", state: "open" as const }] };
  const current = [item("A", "done"), item("b", "open"), item("c", "done"), item("d", "dropped"), item("e", "open")];
  // A new done item is the agent merging done items: neither added nor counted.
  assert.deepEqual(delta(current, seen), { at: "T", done: ["a"], added: ["b"], dropped: ["d"] });
});

test("delta counts a new item that is already dropped as dropped, not new", () => {
  const seen = { at: "T", items: [{ key: "a", state: "open" as const }] };
  assert.deepEqual(delta([item("a", "open"), item("x", "dropped")], seen), { at: "T", done: [], added: [], dropped: ["x"] });
});

test("delta with no change is null", () => {
  const seen = { at: "T", items: [{ key: "a", state: "open" as const }, { key: "b", state: "done" as const }] };
  assert.equal(delta([item("a", "open"), item("b", "done")], seen), null);
  // Done items merged away vanish without counting as dropped.
  assert.equal(delta([item("a", "open")], seen), null);
});

test("deltaLine", () => {
  const d = { at: "T", done: ["x", "y"], added: ["z"], dropped: ["w"] };
  assert.equal(deltaLine(d, "14:26"), "Seit du zuletzt geschaut hast (14:26): 2 erledigt, 1 neu, 1 gestrichen");
  assert.equal(deltaLine({ ...d, done: [], dropped: [] }, "09:05"), "Seit du zuletzt geschaut hast (09:05): 1 neu");
});

test("countParts leaves out zeros and uses singular and plural", () => {
  assert.deepEqual(countParts(tally({ done: 4, running: 2, waiting: 1, open: 6, total: 13 })), [
    { state: "done", text: "4 erledigt" },
    { state: "running", text: "2 laufen" },
    { state: "waiting", text: "1 wartet auf dich" },
    { state: "open", text: "6 offen" },
  ]);
  assert.deepEqual(countParts(tally({ running: 1, waiting: 2, dropped: 3, total: 3 })), [
    { state: "running", text: "1 läuft" },
    { state: "waiting", text: "2 warten auf dich" },
  ]);
});

test("clock shows local hours and minutes", () => {
  assert.equal(clock(new Date(2026, 11, 10, 9, 5).toISOString()), "09:05");
  assert.equal(clock(new Date(2026, 11, 10, 17, 35).toISOString()), "17:35");
});

test("delta treats a renamed numbered item as the same item", () => {
  const seen = { at: "2026-12-10T09:00:00.000Z", items: [{ key: "#2", state: "open" as const }] };
  assert.equal(delta([{ n: 2, title: "Neuer Titel", state: "open", you: false }], seen), null);
});

const doneItems = (count: number): ProgressItem[] =>
  Array.from({ length: count }, (_, i) => ({ n: i + 1, title: `d${i + 1}`, state: "done", you: false }));
const numbers = (items: ProgressItem[]) => items.map((item) => item.n);

test("recentFirst puts the last done item on top, same or unknown times by number from the highest, unknown last", () => {
  const at = (n: number, doneAt?: string): ProgressItem => ({ ...doneItems(n)[n - 1]!, ...(doneAt ? { doneAt } : {}) });
  const done = [at(1), at(2, "2026-12-15T09:00:00.000Z"), at(3, "2026-12-15T11:00:00.000Z"), at(4), at(5, "2026-12-15T09:00:00.000Z")];
  assert.deepEqual(numbers(recentFirst(done)), [3, 5, 2, 4, 1]);
});

test("visibleDone shows up to five done items in full", () => {
  assert.deepEqual(numbers(visibleDone(doneItems(5), new Set(), false)), [1, 2, 3, 4, 5]);
});

test("visibleDone over five shows only the ones done since, at most five, in list order", () => {
  const since = new Set(["#7", "#2", "#3", "#4", "#5", "#6"]);
  assert.deepEqual(numbers(visibleDone(doneItems(8), since, false)), [2, 3, 4, 5, 6]);
  assert.deepEqual(numbers(visibleDone(doneItems(8), new Set(), false)), []);
});

test("visibleDone on compact layouts shows three, done since first", () => {
  assert.deepEqual(numbers(visibleDone(doneItems(4), new Set(["#4"]), true)), [4, 1, 2]);
  assert.deepEqual(numbers(visibleDone(doneItems(2), new Set(), true)), [1, 2]);
});

test("doneLabel shows the clock on the same day, the date before it on another day or year", () => {
  const now = new Date(2026, 11, 10, 23, 0);
  assert.equal(doneLabel(new Date(2026, 11, 10, 9, 5).toISOString(), now), "09:05");
  assert.equal(doneLabel(new Date(2026, 11, 9, 20, 47).toISOString(), now), "09.12. 20:47");
  assert.equal(doneLabel(new Date(2025, 11, 31, 8, 0).toISOString(), now), "31.12.2025 08:00");
});

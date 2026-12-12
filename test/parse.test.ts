import { test } from "node:test";
import assert from "node:assert/strict";
import { itemKey, parseBlocks } from "../shared/parse.ts";

const BLOCK = `Text davor
<!-- progress: Move orders to the new schema
[x] Schema designed | 3 drafts
[>] Backfill · step 3 | check around 19:30
[?] Keep the old table? | else at 18:05
[ ] Update main
[ ] Approve release notes @you
[-] Load test | not needed
kein Punkt
-->`;

const block = (goal: string, lines: string[]) => `<!-- progress: ${goal}\n${lines.join("\n")}\n-->`;
const last = (text: string) => parseBlocks(text).at(-1);
const titles = (text: string) => last(text)?.items.map((item) => item.title);
const range = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

test("parses every marker, detail and @you", () => {
  assert.deepEqual(last(BLOCK), {
    goal: "Move orders to the new schema",
    numbered: false,
    items: [
      { title: "Schema designed", detail: "3 drafts", state: "done", you: false },
      { title: "Backfill · step 3", detail: "check around 19:30", state: "running", you: false },
      { title: "Keep the old table?", detail: "else at 18:05", state: "waiting", you: false },
      { title: "Update main", state: "open", you: false },
      { title: "Approve release notes", state: "open", you: true },
      { title: "Load test", detail: "not needed", state: "dropped", you: false },
    ],
  });
});

test("uppercase X counts as done", () => {
  assert.deepEqual(last("<!-- progress: G\n[X] a\n-->")?.items, [{ title: "a", state: "done", you: false }]);
});

test("a markdown list bullet before the marker is accepted", () => {
  assert.deepEqual(last("<!-- progress: G\n- [x] a\n* [-] b | weg\n-->")?.items, [
    { title: "a", state: "done", you: false },
    { title: "b", detail: "weg", state: "dropped", you: false },
  ]);
});

test("every block is returned in order", () => {
  const blocks = parseBlocks(`${block("A", ["[ ] a"])}\nmehr\n${block("B", ["[ ] b"])}`);
  assert.deepEqual(
    blocks.map((b) => b.goal),
    ["A", "B"],
  );
});

test("unterminated block is ignored", () => {
  assert.deepEqual(parseBlocks("<!-- progress: G\n[ ] a\n"), []);
});

test("a block without items is ignored", () => {
  assert.deepEqual(parseBlocks("<!-- progress: G\nnur Text\n-->"), []);
  assert.deepEqual(parseBlocks("nur Text ohne Block"), []);
});

test("empty goal", () => {
  assert.equal(last("<!-- progress:\n[ ] a\n-->")?.goal, "");
});

test("@you only on open items", () => {
  assert.deepEqual(last(block("G", ["[x] a @you"]))?.items, [{ title: "a", state: "done", you: false }]);
});

test("caps title and detail", () => {
  const item = last(block("G", [`[ ] ${"t".repeat(121)} | ${"d".repeat(161)}`]))!.items[0]!;
  assert.equal(item.title.length, 120);
  assert.equal(item.detail?.length, 160);
});

test("legacy blocks keep the 30 cap: done first, oldest first", () => {
  const lines = [...range("d", 10).map((t) => `[x] ${t}`), ...range("o", 22).map((t) => `[ ] ${t}`)];
  const kept = titles(block("G", lines))!;
  assert.equal(kept.length, 30);
  assert.equal(kept[0], "d3");
  assert.deepEqual(kept.slice(8), range("o", 22));
});

test("legacy blocks keep the 30 cap: then dropped items", () => {
  const lines = [
    ...range("d", 2).map((t) => `[x] ${t}`),
    ...range("x", 3).map((t) => `[-] ${t}`),
    ...range("o", 30).map((t) => `[ ] ${t}`),
  ];
  assert.deepEqual(titles(block("G", lines)), range("o", 30));
});

test("legacy blocks keep the 30 cap: never cuts open, running or waiting", () => {
  assert.equal(titles(block("G", range("o", 31).map((t) => `[ ] ${t}`)))?.length, 31);
});

test("a --> inside a line ends the block", () => {
  assert.deepEqual(titles("<!-- progress: G\n[ ] a --> danach\n[ ] b\n-->"), ["a"]);
});

test("numbered lines carry their number", () => {
  assert.deepEqual(last("<!-- progress: G\n1. [x] a | d\n2) [ ] b @you\n-->"), {
    goal: "G",
    numbered: true,
    items: [
      { n: 1, title: "a", detail: "d", state: "done", you: false },
      { n: 2, title: "b", state: "open", you: true },
    ],
  });
});

test("unnumbered lines in a numbered block are ignored", () => {
  assert.deepEqual(last(block("G", ["1. [x] a", "[ ] b"]))?.items, [{ n: 1, title: "a", state: "done", you: false }]);
});

test("a numbered line may leave out its title", () => {
  assert.deepEqual(last(block("", ["3. [x] | gelandet"]))?.items, [
    { n: 3, title: "", detail: "gelandet", state: "done", you: false },
  ]);
  assert.deepEqual(last(block("", ["3. [x]"]))?.items, [{ n: 3, title: "", state: "done", you: false }]);
});

test("an unnumbered line needs a title", () => {
  assert.deepEqual(parseBlocks(block("G", ["[x]"])), []);
});

test("a bullet and a number together", () => {
  assert.deepEqual(last(block("G", ["- 4. [>] c"]))?.items, [{ n: 4, title: "c", state: "running", you: false }]);
});

test("numbers outside 1 to 999 are no numbers", () => {
  assert.deepEqual(parseBlocks(block("G", ["0. [x] a"])), []);
  assert.deepEqual(parseBlocks(block("G", ["1000. [x] a"])), []);
});

test("a numbered block is not capped by the parser", () => {
  const lines = range("o", 40).map((t, i) => `${i + 1}. [ ] ${t}`);
  assert.equal(last(block("G", lines))?.items.length, 40);
});

test("itemKey uses the number", () => {
  assert.equal(itemKey({ n: 7, title: "X" }), "#7");
  assert.equal(itemKey({ title: "  Plan  3 " }), "plan 3");
});

test("a title-less line keeps its @you", () => {
  assert.deepEqual(last("<!-- progress:\n5. [ ] @you | Termin steht\n-->")?.items, [
    { n: 5, title: "", detail: "Termin steht", state: "open", you: true },
  ]);
});

test("the opener may leave out the colon and use any case", () => {
  assert.deepEqual(
    parseBlocks("<!-- progress\n3. [x]\n-->\n<!-- Progress: G\n1. [ ] a\n-->").map((b) => [b.goal, b.items.map((i) => i.n)]),
    [["", [3]], ["G", [1]]],
  );
  assert.deepEqual(parseBlocks("<!-- progressive\n1. [ ] a\n-->"), []);
});

test("a lone trailing pipe is no title and no detail", () => {
  const [block] = parseBlocks("<!-- progress: G\n3. [x] |\n4. [ ] Ship |\n5. [ ] Ask | @you\n-->");
  assert.deepEqual(
    block!.items.map((i) => [i.n, i.title, i.detail, i.you]),
    [[3, "", undefined, false], [4, "Ship", undefined, false], [5, "Ask", undefined, true]],
  );
});

test("caps the goal like a title", () => {
  assert.equal(parseBlocks(`<!-- progress: ${"g".repeat(500)}\n[ ] a\n-->`)[0]!.goal.length, 120);
});

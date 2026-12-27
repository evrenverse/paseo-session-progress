import type { ProgressItem, ProgressState } from "./contracts.ts";

// In a numbered block every item has `n`, and an empty title keeps the stored one. A partial block is a tool call, which
// may leave out finished items.
export type Block = { goal: string; numbered: boolean; partial?: true; items: ProgressItem[] };

const MAX_LEGACY_ITEMS = 30;
const MAX_TITLE = 120;
const MAX_DETAIL = 160;

// Goal on the opener's line, body lazily up to the first `-->`; neither may hold `<!--` or `-->`. Agents sometimes
// drop the colon or capitalize the word.
const BLOCK = /<!--\s*progress\b:?((?:(?!-->)[^\n])*)((?:(?!<!--)[\s\S])*?)-->/gi;
// Agents sometimes write the lines as a markdown task list (`- [x] …`); the bullet and the number are optional.
const ITEM = /^\s*(?:[-*]\s+)?(?:([1-9]\d{0,2})[.)]\s+)?\[([ xX>?-])\](?:\s+(.*?))?\s*$/;
// Also matches a bare `@you`, the whole title of a line that leaves its title out.
const YOU = /(?:^|\s)@you$/;

const STATES: Record<string, ProgressState> = {
  x: "done",
  X: "done",
  ">": "running",
  "?": "waiting",
  " ": "open",
  "-": "dropped",
};

export const normTitle = (title: string): string => title.trim().toLowerCase().replace(/\s+/g, " ");

// Legacy items have no number and match by normalized title, so a reworded legacy item shows as new.
export const itemKey = (item: { n?: number; title: string }): string =>
  item.n === undefined ? normTitle(item.title) : `#${item.n}`;

function parseItem(line: string): ProgressItem | null {
  const match = ITEM.exec(line);
  if (!match) return null;
  const state = STATES[match[2]!]!;
  // The leading space lets ` | ` and ` @you` match when the title is empty.
  let rest = ` ${match[3] ?? ""}`;
  let you = YOU.test(rest);
  // A trailing ` |` is an empty detail; alone it would become the title `|`.
  rest = rest.replace(YOU, "").replace(/\s\|$/, "");
  const split = rest.indexOf(" | ");
  let title = (split < 0 ? rest : rest.slice(0, split)).trim();
  const detail = split < 0 ? "" : rest.slice(split + 3).trim();
  // `@you` may also close the title of an item that has a detail.
  if (YOU.test(title)) {
    you = true;
    title = title.replace(YOU, "").trim();
  }
  if (!title && !match[1]) return null;
  const item: ProgressItem = { title: title.slice(0, MAX_TITLE), state, you: you && state === "open" };
  if (match[1]) item.n = Number(match[1]);
  if (detail) item.detail = detail.slice(0, MAX_DETAIL);
  return item;
}

// Over the cap, done items go first, then dropped ones, oldest first; open, running and waiting items stay.
export function cap(items: ProgressItem[], max: number): ProgressItem[] {
  let excess = items.length - max;
  for (const state of ["done", "dropped"] as const) {
    if (excess <= 0) break;
    const cut = new Set(items.filter((item) => item.state === state).slice(0, excess));
    items = items.filter((item) => !cut.has(item));
    excess -= cut.size;
  }
  return items;
}

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const match of text.matchAll(BLOCK)) {
    const items = match[2]!
      .split("\n")
      .map(parseItem)
      .filter((item) => item !== null);
    const numbered = items.some((item) => item.n !== undefined);
    const kept = numbered ? items.filter((item) => item.n !== undefined) : cap(items, MAX_LEGACY_ITEMS);
    if (kept.length) blocks.push({ goal: match[1]!.trim().slice(0, MAX_TITLE), numbered, items: kept });
  }
  return blocks;
}

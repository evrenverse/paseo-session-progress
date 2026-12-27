import type { ProgressItem } from "../shared/contracts.ts";
import { cap, itemKey, normTitle, type Block } from "../shared/parse.ts";

export type Core = { goal: string; items: ProgressItem[] };

const MAX_ITEMS = 100;

const numbered = (list: Core): boolean => list.items.every((item) => item.n !== undefined);

export const finished = ({ state }: ProgressItem): boolean => state === "done" || state === "dropped";

// A numbered block that starts again at 1 with mostly other titles is a new list: agents write one after a context
// compaction took their old list (on real sessions this rule fired 18 times, each right after a compaction).
export function restarts(list: Core | null, block: Block): boolean {
  if (!list || !block.numbered || !numbered(list)) return false;
  const titles = new Map(list.items.map((item) => [item.n, normTitle(item.title)]));
  const shared = block.items.filter((item) => item.title && titles.has(item.n));
  if (!block.items.some((item) => item.n === 1) || shared.length < 3) return false;
  const retitled = shared.filter((item) => titles.get(item.n) !== normTitle(item.title)).map((item) => item.n);
  if (block.partial) {
    // Without the finished items, a few retitled open ones are soon most of the call. So a call that leaves finished
    // items out and retitles none goes on with the list.
    const sent = new Set(block.items.map((item) => item.n));
    const closed = list.items.filter(finished).map((item) => item.n);
    if (closed.some((n) => !sent.has(n)) && !closed.some((n) => retitled.includes(n))) return false;
  }
  return retitled.length > shared.length / 2;
}

// A legacy block replaces a legacy list and is ignored on a numbered one. A numbered block sets its lines by number;
// it replaces a legacy list, whose items have no numbers to merge into, and a list it restarts. Applying a block
// twice changes nothing.
export const replaces = (list: Core | null, block: Block): boolean => !list || !numbered(list) || restarts(list, block);

export function applyBlock(list: Core | null, block: Block): Core {
  const replaced = replaces(list, block);
  if (!block.numbered) return replaced ? { goal: block.goal, items: block.items } : list!;
  const stored = replaced ? [] : list!.items;
  const byNumber = new Map(stored.map((item) => [item.n!, item]));
  for (const line of block.items) {
    const title = line.title || byNumber.get(line.n!)?.title;
    if (!title) continue;
    byNumber.set(line.n!, { ...line, title });
  }
  const items = [...byNumber.values()].sort((a, b) => a.n! - b.n!);
  return { goal: block.goal || list?.goal || "", items: cap(items, MAX_ITEMS) };
}

// Compares the list before and after one block. A done item keeps its time while it stays done, also when the agent
// edits its title or detail; a reopened item loses it. An item that arrives done in a list that starts or replaces
// the stored one is earlier work listed late, so its time is unknown.
export function stampDone(
  before: readonly ProgressItem[] | null,
  items: readonly ProgressItem[],
  replaced: boolean,
  now: Date,
): ProgressItem[] {
  const was = new Map((before ?? []).map((item) => [itemKey(item), item]));
  return items.map(({ doneAt: _, ...item }) => {
    if (item.state !== "done") return item;
    const prev = was.get(itemKey(item));
    const doneAt = prev?.state === "done" ? prev.doneAt : prev || !replaced ? now.toISOString() : undefined;
    return doneAt ? { ...item, doneAt } : item;
  });
}

// A turn end replays blocks the live updates applied already, so an item done before and after an apply keeps the
// time it had before.
export function keepDoneTimes(before: readonly ProgressItem[], items: readonly ProgressItem[]): ProgressItem[] {
  const was = new Map(before.filter((item) => item.state === "done").map((item) => [itemKey(item), item.doneAt]));
  return items.map((item) => {
    if (item.state !== "done" || !was.has(itemKey(item))) return item;
    const { doneAt: _, ...rest } = item;
    const kept = was.get(itemKey(item));
    return kept ? { ...rest, doneAt: kept } : rest;
  });
}

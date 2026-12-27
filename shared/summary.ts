import type { ProgressItem, ProgressState, Seen } from "./contracts.ts";
import { itemKey } from "./parse.ts";
import type { Texts } from "./text.ts";

export type Counts = { done: number; running: number; waiting: number; open: number; dropped: number; total: number };
export type Look = { icon: "ListChecks" | "MessageCircleQuestion" | "CircleCheckBig"; tone: "muted" | "warning" | "success" };
export type Delta = { at: string; done: string[]; added: string[]; dropped: string[] };

// On compact layouts the open and done groups show this many items before a "more" row.
export const COMPACT_LIMIT = 3;

export function counts(items: readonly ProgressItem[]): Counts {
  const c: Counts = { done: 0, running: 0, waiting: 0, open: 0, dropped: 0, total: 0 };
  for (const item of items) c[item.state]++;
  c.total = items.length - c.dropped;
  return c;
}

export function look(c: Counts): Look {
  if (c.waiting > 0) return { icon: "MessageCircleQuestion", tone: "warning" };
  if (c.total > 0 && c.done === c.total) return { icon: "CircleCheckBig", tone: "success" };
  return { icon: "ListChecks", tone: "muted" };
}

export function pillTitle(t: Texts, c: Counts): string {
  const title = t.doneOf(c.done, c.total);
  return c.waiting ? `${title} · ${t.counts.waiting(c.waiting)}` : title;
}

// A new item that is already done is earlier work the agent lists late (or, on a legacy list, a merge of done
// items), so it is neither new nor done since; done items that vanished are not dropped. Only `[-]` items count as
// dropped.
export function delta(items: readonly ProgressItem[], seen: Seen | null): Delta | null {
  if (!seen) return null;
  const before = new Map<string, ProgressState>(seen.items.map(({ key, state }) => [key, state]));
  const d: Delta = { at: seen.at, done: [], added: [], dropped: [] };
  for (const item of items) {
    const key = itemKey(item);
    const was = before.get(key);
    if (item.state === "dropped") {
      if (was !== "dropped") d.dropped.push(key);
    } else if (item.state === "done") {
      if (was !== undefined && was !== "done") d.done.push(key);
    } else if (was === undefined) {
      d.added.push(key);
    }
  }
  return d.done.length || d.added.length || d.dropped.length ? d : null;
}

// The done group lists the last done item first. Items done at the same time, or at an unknown time (earlier work listed
// late), follow by number from the highest; unknown times go last.
export function recentFirst(done: readonly ProgressItem[]): ProgressItem[] {
  const time = (item: ProgressItem) => (item.doneAt ? Date.parse(item.doneAt) : 0);
  return [...done].reverse().sort((a, b) => time(b) - time(a));
}

// The done group: wide layouts show every done item; compact layouts show three, done-since items first.
export function visibleDone(done: readonly ProgressItem[], since: ReadonlySet<string>, compact: boolean): ProgressItem[] {
  const isSince = (item: ProgressItem) => since.has(itemKey(item));
  if (compact) return [...done.filter(isSince), ...done.filter((item) => !isSince(item))].slice(0, COMPACT_LIMIT);
  return [...done];
}

export function deltaLine(t: Texts, d: Delta, time: string): string {
  const parts = [
    d.done.length && t.sinceCounts.done(d.done.length),
    d.added.length && t.sinceCounts.added(d.added.length),
    d.dropped.length && t.sinceCounts.dropped(d.dropped.length),
  ].filter(Boolean);
  return `${t.since(time)} ${parts.join(", ")}`;
}

// The overview's counts row; zero counts are left out.
export function countParts(t: Texts, c: Counts): { state: "done" | "running" | "waiting" | "open"; text: string }[] {
  return (["done", "running", "waiting", "open"] as const)
    .filter((state) => c[state] > 0)
    .map((state) => ({ state, text: t.counts[state](c[state]) }));
}

// Local HH:MM, without Intl, which not every client runtime carries in full.
export function clock(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// A time in the overview: the clock alone on the viewer's day, the date before it on another day.
export function doneLabel(t: Texts, iso: string, now: Date): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return clock(iso);
  return `${t.date(date, date.getFullYear() !== now.getFullYear())} ${clock(iso)}`;
}

import type { ProgressItem, ProgressState, Seen } from "./contracts.ts";
import { itemKey } from "./parse.ts";

export type Counts = { done: number; running: number; waiting: number; open: number; dropped: number; total: number };
export type Look = { icon: "ListChecks" | "MessageCircleQuestion" | "CircleCheckBig"; tone: "muted" | "warning" | "success" };
export type Delta = { at: string; done: string[]; added: string[]; dropped: string[] };

// On compact layouts "Offen" and "Erledigt" show this many items before a "more" row.
export const COMPACT_LIMIT = 3;
const DONE_LIMIT = 5;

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

export function pillTitle(c: Counts): string {
  const title = `${c.done} von ${c.total} erledigt`;
  if (!c.waiting) return title;
  return `${title} · ${c.waiting} ${c.waiting === 1 ? "wartet" : "warten"} auf dich`;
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

// "Erledigt" lists the last done item first. Items done at the same time, or at an unknown time (earlier work listed
// late), follow by number from the highest; unknown times go last.
export function recentFirst(done: readonly ProgressItem[]): ProgressItem[] {
  const time = (item: ProgressItem) => (item.doneAt ? Date.parse(item.doneAt) : 0);
  return [...done].reverse().sort((a, b) => time(b) - time(a));
}

// The collapsed "Erledigt" group: up to five done items show in full; with more, only the ones done since `seen`
// (at most five). Compact layouts show three, done-since items first.
export function visibleDone(done: readonly ProgressItem[], since: ReadonlySet<string>, compact: boolean): ProgressItem[] {
  const isSince = (item: ProgressItem) => since.has(itemKey(item));
  if (compact) return [...done.filter(isSince), ...done.filter((item) => !isSince(item))].slice(0, COMPACT_LIMIT);
  return done.length <= DONE_LIMIT ? [...done] : done.filter(isSince).slice(0, DONE_LIMIT);
}

export function deltaLine(d: Delta, time: string): string {
  const parts = [
    d.done.length && `${d.done.length} erledigt`,
    d.added.length && `${d.added.length} neu`,
    d.dropped.length && `${d.dropped.length} gestrichen`,
  ].filter(Boolean);
  return `Seit du zuletzt geschaut hast (${time}): ${parts.join(", ")}`;
}

// The overview's counts row; zero counts are left out.
export function countParts(c: Counts): { state: "done" | "running" | "waiting" | "open"; text: string }[] {
  const parts = [
    { state: "done" as const, n: c.done, text: `${c.done} erledigt` },
    { state: "running" as const, n: c.running, text: `${c.running} ${c.running === 1 ? "läuft" : "laufen"}` },
    { state: "waiting" as const, n: c.waiting, text: `${c.waiting} ${c.waiting === 1 ? "wartet" : "warten"} auf dich` },
    { state: "open" as const, n: c.open, text: `${c.open} offen` },
  ];
  return parts.filter((part) => part.n > 0).map(({ state, text }) => ({ state, text }));
}

// Local HH:MM, without Intl, which not every client runtime carries in full.
export function clock(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// A time in the overview: the clock alone on the viewer's day, the date before it on another day.
export function doneLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return clock(iso);
  const day = `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.`;
  return `${day}${date.getFullYear() === now.getFullYear() ? "" : date.getFullYear()} ${clock(iso)}`;
}

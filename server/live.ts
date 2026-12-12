import { parseBlocks, type Block } from "../shared/parse.ts";

export type TimelineEntry = { turnId?: string; item: { type: string; text?: string } };

export function turnText(entries: readonly TimelineEntry[], turnId: string): string {
  return entries
    .filter((entry) => entry.turnId === turnId && entry.item.type === "assistant_message")
    .map((entry) => entry.item.text)
    .join("");
}

// The opener as parse.ts accepts it.
const OPENER = /<!--\s*progress\b/gi;
// Enough for an opener split across two feeds.
const TAIL = 32;
// Above a full block (100 items of 120 + 160 characters); an opener that never closes is dropped past it.
const MAX_OPEN = 32_000;

// Reads a turn's assistant text as it streams. Works for deltas and whole messages alike: returns every complete
// block in what it holds, in order, possibly again when a message comes again (applying a block twice changes
// nothing). Holds only an open block, or else a short tail after the last `-->`.
export class TurnReader {
  private text = "";

  get buffered(): number {
    return this.text.length;
  }

  feed(text: string): Block[] {
    this.text += text;
    const close = this.text.lastIndexOf("-->");
    const blocks = close >= 0 ? parseBlocks(this.text) : [];
    const start = [...this.text.matchAll(OPENER)].at(-1)?.index ?? -1;
    if (start > close && this.text.length - start <= MAX_OPEN) {
      this.text = this.text.slice(start);
    } else {
      this.text = this.text.slice(Math.max(close < 0 ? 0 : close + 3, this.text.length - TAIL));
    }
    return blocks;
  }
}

import type { BoardEvent, ProgressItem, ProgressList } from "../shared/contracts.ts";
import { itemKey, type Block } from "../shared/parse.ts";
import { applyBlock, keepDoneTimes, replaces, restarts, stampDone, type Core } from "./merge.ts";
import type { Entry } from "./store.ts";

// Key order differs between parsed and loaded items, so compare the values.
const values = (items: readonly ProgressItem[]) =>
  JSON.stringify(items.map((item) => [item.n ?? null, item.title, item.detail ?? null, item.state, item.you]));

export class ProgressBoard {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<(event: BoardEvent) => void>();
  private readonly persist: (agentId: string, entry: Entry | null) => void;

  constructor(persist: (agentId: string, entry: Entry | null) => void) {
    this.persist = persist;
  }

  // Lists set since start are newer than the disk, so they stay.
  load(entries: Map<string, Entry>): void {
    for (const [agentId, entry] of entries) if (!this.entries.has(agentId)) this.entries.set(agentId, entry);
  }

  // Folds the blocks into the stored list and returns the list afterwards; an unchanged result emits nothing.
  apply(agentId: string, workspaceId: string, blocks: readonly Block[], now: Date): ProgressList | undefined {
    const old = this.entries.get(agentId);
    let core: Core | null = old?.list ?? null;
    let restarted = false;
    for (const block of blocks) {
      // A block whose every line falls away (title-less lines for numbers the list lacks) has no valid item.
      const next = applyBlock(core, block);
      if (!next.items.length) continue;
      // A restarted list's numbers meant other items, so their done times do not carry over.
      const restart = restarts(core, block);
      restarted ||= restart;
      core = { ...next, items: stampDone(restart ? null : (core?.items ?? null), next.items, replaces(core, block), now) };
    }
    if (!core) return undefined;
    if (!restarted) core = { ...core, items: keepDoneTimes(old?.list.items ?? [], core.items) };
    if (old?.workspaceId === workspaceId && old.list.goal === core.goal && values(old.list.items) === values(core.items)) {
      return old.list;
    }
    const list = { goal: core.goal, items: core.items, updatedAt: now.toISOString(), seen: old?.list.seen ?? null };
    this.put(agentId, { workspaceId, list });
    return list;
  }

  markSeen(agentId: string, now: Date): void {
    const old = this.entries.get(agentId);
    if (!old) return;
    const items = old.list.items.map((item) => ({ key: itemKey(item), state: item.state }));
    this.put(agentId, { ...old, list: { ...old.list, seen: { at: now.toISOString(), items } } });
  }

  has(agentId: string): boolean {
    return this.entries.has(agentId);
  }

  get(agentId: string): ProgressList | undefined {
    return this.entries.get(agentId)?.list;
  }

  // A list back from the archive is on disk already, so it is only published.
  restore(agentId: string, entry: Entry): void {
    if (this.entries.has(agentId)) return;
    this.entries.set(agentId, entry);
    this.emit({ agentId, workspaceId: entry.workspaceId, list: entry.list });
  }

  remove(agentId: string): void {
    const old = this.entries.get(agentId);
    if (!old) return;
    this.entries.delete(agentId);
    this.persist(agentId, null);
    this.emit({ agentId, workspaceId: old.workspaceId, list: null });
  }

  snapshot(): BoardEvent[] {
    return [...this.entries].map(([agentId, { workspaceId, list }]) => ({ agentId, workspaceId, list }));
  }

  onChange(listener: (event: BoardEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private put(agentId: string, entry: Entry): void {
    this.entries.set(agentId, entry);
    this.persist(agentId, entry);
    this.emit({ agentId, workspaceId: entry.workspaceId, list: entry.list });
  }

  private emit(event: BoardEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

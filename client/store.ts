import { useSyncExternalStore } from "react";
import type { BoardEvent, ProgressList } from "../shared/contracts.ts";

// Every list this client knows, fed by the board subscription; components read it through useBoard.
export class ClientBoard {
  private readonly lists = new Map<string, ProgressList>();
  private readonly listeners = new Set<() => void>();
  private changes = 0;

  get version(): number {
    return this.changes;
  }

  // An arrow, so it can be handed to client.subscribe as is.
  apply = (event: BoardEvent): void => {
    if (event.list) this.lists.set(event.agentId, event.list);
    else this.lists.delete(event.agentId);
    this.changes++;
    for (const listener of this.listeners) listener();
  };

  get(agentId: string): ProgressList | null {
    return this.lists.get(agentId) ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export function useBoard(board: ClientBoard): number {
  return useSyncExternalStore(board.subscribe, () => board.version);
}

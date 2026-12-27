import type { PluginClientContext } from "@getpaseo/plugin/client";
import { t } from "./client/language.ts";
import { createPill } from "./client/pill.tsx";
import { ClientBoard } from "./client/store.ts";
import { boardSub } from "./shared/contracts.ts";

export default function contribute(client: PluginClientContext): () => void {
  const board = new ClientBoard();
  const subscription = client.subscribe(boardSub, {}, board.apply);
  subscription.ready.catch((error) => console.error("session progress subscription failed", error));
  const cleanups = [
    client.addComposerPillItem({ id: "progress", title: t.title, Component: createPill(board) }),
    client.addAction({ id: "open", context: "agent", title: t.show, icon: "ListChecks" }),
    // Free among paseo's own 85 built-in combos on 0.20.3 (checked in its web bundle).
    client.addKeybinding({ action: "open", combo: "Mod+Shift+O" }),
  ];
  return () => {
    subscription();
    for (const cleanup of cleanups) cleanup();
  };
}

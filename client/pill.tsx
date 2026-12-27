import { useActionHandler, type PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState, type ComponentType } from "react";
import { counts, look, pillTitle } from "../shared/summary.ts";
import { tinted } from "./icons.tsx";
import { t } from "./language.ts";
import { createOverview } from "./overview.tsx";
import { useBoard, type ClientBoard } from "./store.ts";

export function createPill(board: ClientBoard): ComponentType<PluginComposerPillItemProps> {
  const Overview = createOverview(board);
  return function ProgressPill({ agentId, theme, layout }: PluginComposerPillItemProps) {
    useBoard(board);
    const [shown, setShown] = useState(false);
    const list = board.get(agentId);
    const c = counts(list?.items ?? []);
    const open = () => setShown(true);
    // Without a pill the shortcut is left to whoever else takes it.
    useActionHandler("open", open, { enabled: c.total > 0 });
    if (c.total === 0) {
      // Closed with its list, so a list that comes back does not reopen the dialog.
      if (shown) setShown(false);
      return null;
    }
    const { icon, tone } = look(c);
    const pillIcon =
      tone === "warning"
        ? tinted(icon, theme.colors.statusWarning)
        : tone === "success"
          ? tinted(icon, theme.colors.statusSuccess)
          : icon;
    // A dialog, not openPopover: the host caps a popover at 440 px, a dialog grows with its content up to 85 % of
    // the window (a bottom sheet on compact layouts).
    return (
      <>
        <ComposerPill icon={pillIcon} label={`${c.done}/${c.total}`} title={pillTitle(t, c)} onPress={open} />
        <Modal
          title={list?.goal || t.title}
          icon={<Icon name="ListChecks" size={16} color={theme.colors.foregroundMuted} />}
          open={shown}
          onOpenChange={setShown}
        >
          <Modal.Content contentContainerStyle={{ padding: 0, gap: 0 }}>
            {/* Mounted per open: the overview marks the list seen when it mounts. */}
            {shown ? <Overview agentId={agentId} theme={theme} layout={layout} /> : null}
          </Modal.Content>
        </Modal>
      </>
    );
  };
}

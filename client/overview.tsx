import { useRpc, type PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { Icon, Shortcut } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { seenRpc, type ProgressItem, type ProgressState, type Seen } from "../shared/contracts.ts";
import { itemKey } from "../shared/parse.ts";
import { COMPACT_LIMIT, countParts, counts, delta, deltaLine, doneLabel, recentFirst, visibleDone } from "../shared/summary.ts";
import { Spinner } from "./icons.tsx";
import { useBoard, type ClientBoard } from "./store.ts";
import { faint } from "./tint.ts";

type Colors = PluginComposerPillItemProps["theme"]["colors"];
type OverviewProps = Pick<PluginComposerPillItemProps, "agentId" | "theme" | "layout">;

const WORDS: Record<ProgressState, string> = {
  done: "erledigt",
  running: "läuft",
  waiting: "wartet auf dich",
  open: "offen",
  dropped: "gestrichen",
};

function StateIcon({ item, colors }: { item: ProgressItem; colors: Colors }) {
  const size = 16;
  if (item.state === "done") return <Icon name="CircleCheck" size={size} color={colors.statusSuccess} />;
  if (item.state === "running") return <Spinner size={size} color={colors.accent} />;
  if (item.state === "waiting") return <Icon name="MessageCircleQuestion" size={size} color={colors.statusWarning} />;
  if (item.state === "dropped") return <Icon name="Ban" size={size} color={colors.foregroundMuted} />;
  return <Icon name={item.you ? "User" : "CircleDashed"} size={size} color={colors.foregroundMuted} />;
}

function Tag({ text, color }: { text: string; color: string }) {
  return (
    <Text style={{ fontSize: 10.5, color, borderColor: color, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, marginLeft: 6 }}>
      {text}
    </Text>
  );
}

type RowProps = { item: ProgressItem; colors: Colors; isNew: boolean; fresh: boolean; when?: string };

function Row({ item, colors, isNew, fresh, when }: RowProps) {
  const dropped = item.state === "dropped";
  const label = `${WORDS[item.state]}${when ? ` ${when}` : ""}: ${item.title}${item.detail ? `, ${item.detail}` : ""}`;
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        gap: 10,
        paddingVertical: 5,
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: fresh ? (faint(colors.statusSuccess, 0.1) ?? colors.surface2) : undefined,
      }}
    >
      <View style={{ marginTop: 2 }}>
        <StateIcon item={item} colors={colors} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
          <Text
            style={{
              flexShrink: 1,
              fontSize: 13.5,
              color: dropped ? colors.foregroundMuted : colors.foreground,
              textDecorationLine: dropped ? "line-through" : "none",
            }}
          >
            {item.title}
          </Text>
          {isNew ? <Tag text="neu" color={colors.statusSuccess} /> : null}
          {item.you ? <Tag text="du" color={colors.statusWarning} /> : null}
        </View>
        {item.detail ? <Text style={{ fontSize: 12, color: colors.foregroundMuted, marginTop: 1 }}>{item.detail}</Text> : null}
      </View>
      {when ? (
        <Text style={{ marginTop: 2, fontSize: 11.5, color: colors.foregroundMuted, fontVariant: ["tabular-nums"] }}>{when}</Text>
      ) : null}
    </View>
  );
}

function Section({ title, count, colors, children }: { title: string; count: number; colors: Colors; children: ReactNode }) {
  return (
    <View>
      <View accessibilityRole="header" style={{ flexDirection: "row", paddingTop: 10, paddingBottom: 4, paddingHorizontal: 8 }}>
        <Text style={{ flex: 1, fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", color: colors.foregroundMuted }}>
          {title}
        </Text>
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>{count}</Text>
      </View>
      {children}
    </View>
  );
}

function More({ text, open, onPress, colors }: { text: string; open: boolean; onPress: () => void; colors: Colors }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: 10 }}
    >
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={13} color={colors.foregroundMuted} />
      <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{text}</Text>
    </Pressable>
  );
}

const COUNT_ICONS = {
  done: ["CircleCheck", "statusSuccess"],
  running: ["LoaderCircle", "accent"],
  waiting: ["MessageCircleQuestion", "statusWarning"],
  open: ["CircleDashed", "foregroundMuted"],
} as const;

export function createOverview(board: ClientBoard): ComponentType<OverviewProps> {
  return function Overview({ agentId, theme, layout }: OverviewProps) {
    useBoard(board);
    const markSeen = useRpc(seenRpc);
    const [showDropped, setShowDropped] = useState(!layout.compact);
    const [allOpen, setAllOpen] = useState(false);
    const [allDone, setAllDone] = useState(false);
    const list = board.get(agentId);
    // What was seen before this open, kept while the overview stays open, so the delta does not vanish on the
    // seen call below.
    const seenBefore = useRef<Seen | null | undefined>(undefined);
    if (seenBefore.current === undefined && list) seenBefore.current = list.seen;
    // Once per open: the seen call changes the list, and useRpc's function is only as stable as the host's context.
    useEffect(() => {
      markSeen({ agentId }).catch((error: unknown) => console.error("marking seen failed", error));
    }, [agentId]);

    const { colors } = theme;
    if (!list) {
      return <Text style={{ padding: 16, color: colors.foregroundMuted }}>Keine Fortschrittsliste</Text>;
    }
    const c = counts(list.items);
    const d = delta(list.items, seenBefore.current ?? null);
    const added = new Set(d?.added);
    const doneSince = new Set(d?.done);
    const of = (state: ProgressState) => list.items.filter((item) => item.state === state);
    const now = new Date();
    const row = (item: ProgressItem, index: number) => {
      const key = itemKey(item);
      return (
        <Row
          key={`${key}-${index}`}
          item={item}
          colors={colors}
          isNew={added.has(key)}
          fresh={item.state === "done" && doneSince.has(key)}
          when={item.state === "done" && item.doneAt ? doneLabel(item.doneAt, now) : undefined}
        />
      );
    };
    const cut = (items: ProgressItem[], all: boolean) => (layout.compact && !all ? items.slice(0, COMPACT_LIMIT) : items);
    const waiting = of("waiting");
    const running = of("running");
    const open = of("open");
    const done = recentFirst(of("done"));
    const dropped = of("dropped");
    const restOpen = open.length - cut(open, allOpen).length;
    const shownDone = allDone ? done : visibleDone(done, doneSince, layout.compact);
    const restDone = done.length - shownDone.length;

    return (
      // The dialog's header carries the goal and the close button, and the dialog scrolls and sizes the body.
      <View>
        <View style={{ paddingTop: 4, paddingBottom: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View
            style={{
              flexDirection: "row",
              height: 6,
              borderRadius: 99,
              overflow: "hidden",
              gap: 2,
              backgroundColor: colors.border,
              marginBottom: 8,
            }}
          >
            {c.done > 0 ? <View style={{ flex: c.done, backgroundColor: colors.statusSuccess }} /> : null}
            {c.running > 0 ? <View style={{ flex: c.running, backgroundColor: colors.accent }} /> : null}
            {c.waiting > 0 ? <View style={{ flex: c.waiting, backgroundColor: colors.statusWarning }} /> : null}
            {c.open > 0 ? <View style={{ flex: c.open }} /> : null}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {countParts(c).map(({ state, text }) => (
              <View key={state} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Icon name={COUNT_ICONS[state][0]} size={12} color={colors[COUNT_ICONS[state][1]]} />
                <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{text}</Text>
              </View>
            ))}
          </View>
          {d ? (
            <View
              style={{
                marginTop: 9,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                paddingVertical: 6,
                paddingHorizontal: 9,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: faint(colors.statusSuccess, 0.35) ?? colors.border,
                backgroundColor: faint(colors.statusSuccess, 0.1) ?? colors.surface2,
              }}
            >
              <Icon name="History" size={13} color={colors.statusSuccess} />
              <Text style={{ flex: 1, fontSize: 12, color: colors.foregroundMuted }}>{deltaLine(d, doneLabel(d.at, new Date()))}</Text>
            </View>
          ) : null}
        </View>

        <View style={{ paddingTop: 6, paddingBottom: 10, paddingHorizontal: 8 }}>
          {waiting.length ? (
            <Section title="Wartet auf dich" count={waiting.length} colors={colors}>
              <View
                style={{
                  margin: 4,
                  padding: 4,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: faint(colors.statusWarning, 0.4) ?? colors.statusWarning,
                  backgroundColor: faint(colors.statusWarning, 0.1) ?? colors.surface2,
                }}
              >
                {waiting.map(row)}
              </View>
            </Section>
          ) : null}
          {running.length ? (
            <Section title="Läuft gerade" count={running.length} colors={colors}>
              {running.map(row)}
            </Section>
          ) : null}
          {open.length ? (
            <Section title="Offen" count={open.length} colors={colors}>
              {cut(open, allOpen).map(row)}
              {restOpen > 0 ? <More text={`${restOpen} weitere offen`} open={false} onPress={() => setAllOpen(true)} colors={colors} /> : null}
            </Section>
          ) : null}
          {done.length ? (
            <Section title="Erledigt" count={done.length} colors={colors}>
              {shownDone.map(row)}
              {restDone > 0 ? <More text={`${restDone} weitere erledigt`} open={false} onPress={() => setAllDone(true)} colors={colors} /> : null}
            </Section>
          ) : null}
          {dropped.length ? (
            <View>
              <More text={`Gestrichen (${dropped.length})`} open={showDropped} onPress={() => setShowDropped(!showDropped)} colors={colors} />
              {showDropped ? <View style={{ paddingLeft: 20 }}>{dropped.map(row)}</View> : null}
            </View>
          ) : null}
        </View>

        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingVertical: 9,
            paddingHorizontal: 16,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Text style={{ fontSize: 11.5, color: colors.foregroundMuted }}>Stand {doneLabel(list.updatedAt, new Date())}</Text>
          <Shortcut action="open" />
        </View>
      </View>
    );
  };
}

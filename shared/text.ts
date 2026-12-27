import type { ProgressState } from "./contracts.ts";

export type Language = "en" | "de";

/** The app itself has no German, so the device's language decides. */
export const pickLanguage = (device: string | undefined): Language => (device?.toLowerCase().startsWith("de") ? "de" : "en");

const two = (n: number): string => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const en = {
  title: "Progress",
  show: "Show progress",
  none: "No progress list",
  // What a row's label for screen readers says.
  states: { done: "done", running: "running", waiting: "waiting for you", open: "open", dropped: "dropped" } as Record<ProgressState, string>,
  // The groups' titles.
  groups: { waiting: "Waiting for you", running: "Running now", open: "Open", done: "Done" },
  dropped: (n: number) => `Dropped (${n})`,
  isNew: "new",
  you: "you",
  doneOf: (done: number, total: number) => `${done} of ${total} done`,
  counts: {
    done: (n: number) => `${n} done`,
    running: (n: number) => `${n} running`,
    waiting: (n: number) => `${n} waiting for you`,
    open: (n: number) => `${n} open`,
  },
  moreOpen: (n: number) => `${n} more open`,
  moreDone: (n: number) => `${n} more done`,
  since: (time: string) => `Since you last looked (${time}):`,
  sinceCounts: { done: (n: number) => `${n} done`, added: (n: number) => `${n} new`, dropped: (n: number) => `${n} dropped` },
  asOf: (time: string) => `As of ${time}`,
  date: (d: Date, withYear: boolean) => `${MONTHS[d.getMonth()]} ${d.getDate()}${withYear ? `, ${d.getFullYear()}` : ""}`,
};

export type Texts = typeof en;

const de: Texts = {
  title: "Fortschritt",
  show: "Fortschritt anzeigen",
  none: "Keine Fortschrittsliste",
  states: { done: "erledigt", running: "läuft", waiting: "wartet auf dich", open: "offen", dropped: "gestrichen" },
  groups: { waiting: "Wartet auf dich", running: "Läuft gerade", open: "Offen", done: "Erledigt" },
  dropped: (n) => `Gestrichen (${n})`,
  isNew: "neu",
  you: "du",
  doneOf: (done, total) => `${done} von ${total} erledigt`,
  counts: {
    done: (n) => `${n} erledigt`,
    running: (n) => `${n} ${n === 1 ? "läuft" : "laufen"}`,
    waiting: (n) => `${n} ${n === 1 ? "wartet" : "warten"} auf dich`,
    open: (n) => `${n} offen`,
  },
  moreOpen: (n) => `${n} weitere offen`,
  moreDone: (n) => `${n} weitere erledigt`,
  since: (time) => `Seit du zuletzt geschaut hast (${time}):`,
  sinceCounts: { done: (n) => `${n} erledigt`, added: (n) => `${n} neu`, dropped: (n) => `${n} gestrichen` },
  asOf: (time) => `Stand ${time}`,
  date: (d, withYear) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${withYear ? d.getFullYear() : ""}`,
};

export const texts: Record<Language, Texts> = { en, de };

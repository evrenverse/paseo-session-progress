import { pickLanguage, texts, type Texts } from "../shared/text.ts";

// The device's own; React Native has no `navigator.language`, and not every client a full `Intl`.
function deviceLanguage(): string | undefined {
  try {
    const { navigator } = globalThis as { navigator?: { language?: string } };
    return navigator?.language ?? Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** The plugin's texts in this device's language, read once: a changed device language shows after a reload. */
export const t: Texts = texts[pickLanguage(deviceLanguage())];

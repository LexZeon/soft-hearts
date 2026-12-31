import { applyAssistantNames, writtenAssistantNameForms } from './assistant-name';
import { SOURCE_UI_LANGUAGE, builtInCopy, isUiLanguagePreference, matchSystemLocale, type UiLanguage, type UiLanguagePreference } from './ui-languages';

// The language list lives in ui-languages.ts (the registry); see its header for how to add one.
export type { UiLanguage, UiLanguagePreference };
export interface UiLanguageView {
  preference: UiLanguagePreference;
  language: UiLanguage;
  notice?: 'preference-unavailable';
}
let activeUiLanguage: UiLanguage = 'zh-CN';
export function setUiLanguage(language: UiLanguage): void { activeUiLanguage = language; }
export function currentUiLanguage(): UiLanguage { return activeUiLanguage; }
export type UiCopyParams = Readonly<Record<string, string | number>>;
const additionalCopy: Record<string, Record<string, string>> = {};
/** Maintainer-imported dictionaries only; never accept renderer/provider supplied catalogs. A language may be left out. */
export function registerUiMessages(messages: Readonly<Partial<Record<UiLanguage, Readonly<Record<string, string>>>>>): void {
  for (const [language, dictionary] of Object.entries(messages))
    if (dictionary) Object.assign(additionalCopy[language] ??= {}, dictionary);
}
/**
 * I-272 (Mac step 1): her global shortcuts and their names in fixed copy. Windows (and Linux) register CommandOrControl+Alt+<key>,
 * which is Ctrl+Alt there, exactly as before. On macOS that string would be Command+Option, and a global shortcut wins over every
 * app: ⌘⌥P and ⌘⌥T are Finder's path bar and toolbar, ⌘⌥U is Safari's page source. So macOS registers Control+Option+<key> and the
 * copy says ⌃⌥ instead of Ctrl+Alt+ (the PC session's review decision, 2026-12-03; the user can overrule). The copy's platform is
 * set once per process: the ready chain from process.platform, the control window from navigator.platform. Never set (Windows, and
 * the tests), the copy is unchanged.
 */
export function globalAccelerator(key: string, platform: string = process.platform): string {
  return `${platform === 'darwin' ? 'Control' : 'CommandOrControl'}+Alt+${key}`;
}
let macShortcuts = false;
export function setShortcutPlatform(platform: string): void { macShortcuts = platform === 'darwin'; }
export function shortcutKeys(text: string, mac: boolean = macShortcuts): string { return mac ? text.replace(/Ctrl\+Alt\+/g, '⌃⌥') : text; }

/** Fixed UI keys/source copy only. User text bypasses this function. */
export function t(key: string, params: UiCopyParams = {}): string {
  const registered = additionalCopy[activeUiLanguage] ?? {};
  const builtIn = builtInCopy(activeUiLanguage) ?? {};
  const source = additionalCopy[SOURCE_UI_LANGUAGE] ?? {};
  const find = (wanted: string) => Object.hasOwn(registered, wanted) ? registered[wanted]
    : Object.hasOwn(builtIn, wanted) ? builtIn[wanted]
    : Object.hasOwn(source, wanted) ? source[wanted] : undefined;
  // I-246 shared pieces (item 3, found by gem): a key the host built with this edition's agent names is looked up by its written form
  // too, so another edition's English screen does not fall back to Chinese. On the Claude edition both forms are the same key.
  // Fourth batch: every written form the key may have come from (open's agent and program share one name), the single guess first.
  const template = find(key) ?? writtenAssistantNameForms(key).map(find).find(found => found !== undefined) ?? key;
  // I-217: the assistant's name is swapped here, on the fixed copy only (params, which may hold user text, are filled in after).
  return shortcutKeys(applyAssistantNames(template)).replace(/\{([A-Za-z0-9_]+)\}/g, (marker, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : marker);
}

/** Authored copy with {0}, {1}… filled in: how the functions that write a dialog's text take the language they write in. */
export type CopyText = (source: string, ...values: readonly unknown[]) => string;
/** The source line itself (Chinese), only filled in: what an agent reads, whatever the interface language. */
export const sourceCopy: CopyText = (source, ...values) => source.replace(/\{(\d+)\}/g, (marker, index: string) => Number(index) < values.length ? String(values[Number(index)]) : marker);
/** The line in the interface language (t's lookup): what the user reads. */
export const uiCopy: CopyText = (source, ...values) => t(source, Object.fromEntries(values.map((value, index) => [String(index), String(value)])));

/**
 * The same for a word that means different things in different places (关闭: “Close” on a button, “Off” as a setting's value): the dictionary may hold it
 * as `word〔where〕`; without such an entry it is the word's ordinary translation. In Chinese it is always the word itself.
 */
export const uiCopyIn = (where: string, source: string): string => {
  const mark = `〔${where}〕`, found = t(`${source}${mark}`);
  return found.endsWith(mark) ? t(source) : found;
};

/** Whole sentences of one paragraph, one after the other: Chinese puts nothing between them, English a space. Empty ones are left out. */
export const joinSentences = (parts: readonly string[]): string => parts.filter(Boolean).join(activeUiLanguage === SOURCE_UI_LANGUAGE ? '' : ' ');

/** UI presentation only. Never changes ASR, character persona, chat or protocol language. */
export function resolveUiLanguage(preference: UiLanguagePreference, systemLocale: string): UiLanguage {
  if (preference !== 'system') return preference;
  return matchSystemLocale(systemLocale);
}

export function parseUiLanguagePreference(input: unknown): UiLanguagePreference {
  if (!isUiLanguagePreference(input))
    throw new Error('Unsupported interface language.');
  return input;
}

/** Pure lookup with bounded, caller-owned placeholders; unknown copy retains its source. */
export function translateUiCopy(
  language: UiLanguage,
  source: string,
  english: Readonly<Record<string, string>>,
  values: readonly unknown[] = [],
): string {
  const template = language !== SOURCE_UI_LANGUAGE && Object.hasOwn(english, source) ? english[source] : source;
  return template.replace(/\{(\d+)\}/g, (marker, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : marker);
}

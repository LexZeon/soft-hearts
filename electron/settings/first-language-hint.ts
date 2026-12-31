import path from 'node:path';
import { lstat, readFile, rm } from 'node:fs/promises';
import type { SettingsStore } from './settings';
import type { UiLanguageStore } from './ui-language';
import { UI_LANGUAGES, type UiLanguage } from '../../shared/foundation/ui-languages';

/**
 * I-219: the first-install language hint.
 *
 * The installing Claude (START-HERE.md) asks "中文还是 English?" once and writes the answer into a one-line file in the app's own
 * folder (`.local/first-language.txt`: `zh-CN`, `en`, `en:chosen`). A file is the carrier because it reaches the app however it is started
 * (the cmd file, the setup script, a double click, explorer) without any argument having to survive the launchers.
 *
 * Read once, on the very first start: the file is deleted as soon as it is read. It is used only when the profile is fresh, meaning
 * neither the interface-language file nor settings.json exists; then it becomes the saved preference, so every later start just
 * follows the setting (which the user can still change). It never overrides a saved choice, and a value that is not a language this
 * app has is ignored (the interface then follows the system as it always did). Nothing leaves the app folder and the profile.
 */
export const FIRST_LANGUAGE_HINT_FILE = 'first-language.txt';

// A plain en may be inferred from the conversation. Only the installer can distinguish an explicit answer.
const explicitEnglish = (s: string) => /^\uFEFF?en:chosen(?:\r?\n)?$/.test(s);

/** `en`, `zh-CN`, `zh`, `en-US` ...: a language the registry has. Anything else (a word, a sentence, an empty file) is null. */
export function parseFirstLanguageHint(text: string): UiLanguage | null {
  if (explicitEnglish(text)) return 'en';
  const value = text.replace(/^﻿/, '').trim();
  if (!/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/.test(value)) return null;
  return (UI_LANGUAGES.find(entry => entry.matchLocale.test(value))?.id ?? null) as UiLanguage | null;
}

// A failed probe or a dangling link does not establish absence.
const absent = (file: string) => lstat(file).then(() => false, (e: NodeJS.ErrnoException) => e.code === 'ENOENT');

export interface FirstLanguageHintPlace {
  /** The hint file in the app folder. */
  hintFile: string;
  /** The interface-language file in the profile (its existence means a language was saved once). */
  uiLanguageFile: string;
  /** settings.json in the profile (its existence means this is not a first start). */
  settingsFile: string;
}

/**
 * Reads and removes the hint. Returns the language to save when the hint applies, otherwise null. The caller saves it (`UiLanguageStore.persist`),
 * before the interface language loads. A missing hint changes nothing and is the normal case.
 */
export async function takeFirstLanguageHint(place: FirstLanguageHintPlace): Promise<UiLanguage | null> {
  return (await takeChoice(place))?.language ?? null;
}

async function takeChoice(place: FirstLanguageHintPlace) {
  let text: string;
  try { text = await readFile(place.hintFile, 'utf8'); } catch { return null; }
  const consumed = await rm(place.hintFile, { force: true }).then(() => true, () => false);
  const fresh = await absent(place.uiLanguageFile) && await absent(place.settingsFile);
  const language = fresh && text.length <= 64 ? parseFirstLanguageHint(text) : null;
  return language ? { language, chosen: consumed && explicitEnglish(text) } : null;
}

/**
 * Where the hint file is. Normally the app folder's `.local/first-language.txt`. The isolated smoke (scripts/smoke/first-language-smoke.mjs)
 * must not write into this checkout's real `.local` (a dev app may read it), so a source run that already carries the smoke's
 * profile switch (MMD_DESK_USER_DATA, honoured only when not packaged) may name another folder with MMD_FIRST_LANGUAGE_HINT_DIR.
 */
export function firstLanguageHintFile(appFolder: string, env: NodeJS.ProcessEnv): string {
  const override = env.MMD_DESK_USER_DATA && env.MMD_FIRST_LANGUAGE_HINT_DIR;
  return override ? path.join(override, FIRST_LANGUAGE_HINT_FILE) : path.join(appFolder, '.local', FIRST_LANGUAGE_HINT_FILE);
}

/**
 * The start-up step: take the hint (the app folder's `.local/first-language.txt`) and, when it applies, save it as the interface-language
 * preference. Run before the store loads. A failed save only means this start follows the system, as before.
 */
export async function applyFirstLanguageHint(
  appFolder: string, profileFolder: string, store: Pick<UiLanguageStore, 'persist'>, env: NodeJS.ProcessEnv = process.env,
  first?: { settings: SettingsStore; freshProfile: boolean },
): Promise<void> {
  const choice = await takeChoice({ hintFile: firstLanguageHintFile(appFolder, env),
    uiLanguageFile: path.join(profileFolder, 'ui-language-settings.json'), settingsFile: path.join(profileFolder, 'settings.json') }).catch(() => null);
  if (!choice) return;
  const saved = await store.persist(choice.language).catch(() => null);
  if (!first?.freshProfile || !choice.chosen || saved?.preference !== 'en') return;
  await listenInEnglish(profileFolder, first.settings, 'en', true);
}

/**
 * 2026-12-30 (docs/claude/2026-12-30-first-day.md): a brand-new profile whose interface is English starts on automatic recognition, not on
 * Mandarin. Automatic rather than English only: it hears English and still hears someone whose computer is in English and who speaks
 * something else; the same choice an explicit first English had (I-219). Nothing saved is ever changed.
 */
export async function listenInEnglish(profileFolder: string, settings: SettingsStore, language: UiLanguage, freshProfile: boolean): Promise<void> {
  if (!freshProfile || language !== 'en' || settings.unreadable) return;
  if (!(await absent(path.join(profileFolder, 'settings.json')))) return; // saved, or an import arrived during the UI save
  // Let the ordinary first save carry this. Creating settings.json before the cards would turn an interrupted start into an upgrade.
  await settings.hold(current => {
    const input = current.voiceInput;
    if (input?.engine !== 'local' || input.language !== 'zh') return current;
    return { ...current, voiceInput: { ...input, language: '' } };
  });
}

/**
 * L-02 #2 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): a settings.json that is there but
 * cannot be read is never treated as "no settings". It holds the model path, the persona, where her memory is filed and the
 * encrypted keys; the defaults written over it by the next save would lose all of that for good. SettingsStore either sets the
 * file aside under a new name (the defaults are used and later saves write a fresh file) or, when even that is impossible, leaves
 * it where it is and refuses every save this run. Either way the user is told once at start (electron/wiring/settings-wiring.ts).
 * No Electron import: the wording is a plain function of the problem and the translator.
 * Follow-up (docs/claude/2026-11-27-l04-save-settings.md): the defaults have no stage model, so she was gone from the desktop while her
 * card said she was with you. restoreModelAfterUnreadable brings back the model her active card goes with (the card store lives outside
 * settings.json); what cannot be restored stays at the defaults.
 */
import { readdir } from 'node:fs/promises';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { AppSettings, AssetRef } from '../../shared/foundation/settings';
import type { SettingsStore } from './settings';

export type UnreadableSettings =
  /** The bytes were read but are not settings this version can use; renamed to `keptAs` in the profile folder. */
  | { kind: 'set-aside'; keptAs: string }
  /** The file could not be opened, or could not be renamed: it stays as settings.json and nothing is saved this run. */
  | { kind: 'kept-in-place' };

/**
 * What this run uses instead of a file it cannot read: the defaults, except what looks at the user by itself (「她自己看一眼」, on by default). The user
 * may have turned that off, so it is off until chosen again (docs/claude/2026-12-25-privacy-promises.md).
 */
export function unreadableSettingsDefaults(): AppSettings { return { ...structuredClone(DEFAULT_SETTINGS), selfLook: false }; }
/** No settings.json, but one was set aside: the last run saved nothing after it, so this is not a new profile. */
export async function settingsWereSetAside(directory: string): Promise<boolean> {
  try { return (await readdir(directory)).some(name => name.startsWith('settings.json.unreadable-')); } catch { return false; }
}

/** The name a set-aside settings.json gets: never one an existing file has, never one a store reads (`settings.json.unreadable-…`). */
export function unreadableSettingsName(at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`
    + `-${String(at.getMilliseconds()).padStart(3, '0')}`;
  return `settings.json.unreadable-${stamp}`;
}

/** What restoreModelAfterUnreadable did: wrote her model into a new settings.json, held it for this run only, or nothing. */
export type ModelRestore = 'written' | 'held' | 'none';
/**
 * At start, after the cards are loaded (the ready chain, electron/main.ts): when load() met an unreadable settings.json, the stage gets the
 * model her active card goes with, by the character switch's own lookup (`cardModel`: electron/cards/card-model-asset.ts activeCardModel).
 * Set aside: written like a character switch writes it (model, no motion), so the next start finds her too. Kept in place: held in memory for
 * this run only; nothing is written over the unreadable file. Nothing happens for a readable file (a model the user cleared stays cleared),
 * when the card goes with no model, or when that model is not available: the defaults stay, as before.
 */
export async function restoreModelAfterUnreadable(
  store: Pick<SettingsStore, 'unreadable' | 'current' | 'update' | 'hold'>,
  cardModel: () => Promise<AssetRef | null>, log?: (line: string) => void,
): Promise<ModelRestore> {
  const problem = store.unreadable;
  if (!problem || store.current.model) return 'none';
  let model: AssetRef | null;
  try { model = await cardModel(); }
  catch { log?.('settings.json was unreadable; her card\'s model is not available either, the stage stays empty'); return 'none'; }
  if (!model) return 'none';
  const withHerModel = (current: AppSettings): AppSettings => ({ ...current, model, motion: null, motionLayers: undefined });
  if (problem.kind === 'set-aside') {
    try { await store.update(withHerModel); return 'written'; }
    catch { log?.('settings.json was unreadable; her card\'s model could not be written, held for this run'); }
  }
  await store.hold(withHerModel); // kept in place (or the write failed): this run only
  return 'held';
}

/** Why a save is refused while the unreadable file stays in place (shown where the save failed). */
export const UNREADABLE_SETTINGS_SAVE_REFUSED = '设置文件现在读不出来，原文件已保留；这次不保存设置，以免覆盖它。请重新启动 soft hearts 后再试。';

type Translate = (source: string, params?: Readonly<Record<string, string>>) => string;

/** At start (settings-wiring.ts startUiLanguage): shows the notice once when load() met an unreadable file. True when shown. */
export function tellUnreadableSettings(store: { readonly unreadable: UnreadableSettings | null; readonly directory: string }, tr: Translate,
  show: (notice: { title: string; detail: string }) => void): boolean {
  const problem = store.unreadable;
  if (!problem) return false;
  show(unreadableSettingsNotice(problem, tr, store.directory));
  return true;
}

/** The one message at start: what happened, that nothing was deleted, where the profile folder is, what comes back and what to set again. */
export function unreadableSettingsNotice(problem: UnreadableSettings, tr: Translate, folder: string): { title: string; detail: string } {
  const title = tr('设置文件读不出来');
  if (problem.kind === 'set-aside') return { title, detail: tr(
    'settings.json 可能在上次断电或强制关机时没写完，这次读不出来。原文件没有删，已改名为 {file} 留在配置文件夹里（{folder}）；这次先用默认设置启动，之后保存会写一份新的设置。\n\n'
    + '她会照当前的角色卡带着她关联的模型出现（模型文件还在的话）；聊天记忆、日记和角色卡都还在原处。回到默认的是镜头、大小、朗读这些设置；已存的 API Key（语音输入、百炼、Drama 3）要重新填。'
    + '「她自己看一眼」先关着，要用再打开。如果她好像想不起以前的聊天，多半是设置里记忆所在的连接回到了默认；那份旧文件留着，原来的设置可以从里面找回来。',
    { file: problem.keptAs, folder }) };
  return { title, detail: tr('settings.json 现在打不开（可能正被别的程序占用）。原文件没有动，在配置文件夹里（{folder}）；这次先用默认设置启动，她照当前的角色卡带着她关联的模型出现，但这次不保存设置，以免覆盖它。「她自己看一眼」这次先关着。关掉占用它的程序后重新启动 soft hearts 就好。', { folder }) };
}

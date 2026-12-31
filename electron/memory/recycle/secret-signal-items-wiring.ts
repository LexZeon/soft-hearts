// 关掉不等于删掉 (handbook/how-we-work.md; docs/claude/2026-12-26-trial-fixes.md): one of 你们的暗号 you forget goes into the recycle bin with what it means,
// her line and how often it was used, and comes back into her list from there (what was agreed on the same knock since goes into a new entry
// first). Named -wiring like sticker-items-wiring.ts: it takes its types from the bin's wiring. No Electron import.
import { readSignal, type SecretSignal } from '../../../shared/mood';
import type { RecycleStores } from '../recycle-wiring';
import type { ItemRestore, ItemTake } from './items-wiring';

const signalTake = (characterId: string, signal: SecretSignal, label: string): ItemTake =>
  ({ kind: 'secret-signal', characterId, count: 1, label, itemAt: signal.at, data: { kind: 'secret-signal', signal } });

export function takeSecretSignal(s: RecycleStores, characterId: string, signalId: string): ItemTake | null {
  const signal = s.secretSignals?.list(characterId).find(one => one.id === signalId);
  return signal ? signalTake(characterId, signal, '你们的一个暗号') : null;
}

export const SECRET_SIGNAL_ITEM_RESTORERS: { readonly 'secret-signal': ItemRestore } = {
  'secret-signal': async (summary, data, context) => {
    const store = (context.stores as RecycleStores).secretSignals;
    await store?.load(); // with the switch off nothing has read the file yet
    if (!store?.known || store.broken) throw new Error('暗号还没准备好，回收站里还留着，稍后再试。');
    const signal = readSignal(data.signal);
    if (!signal) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    const current = store.list(summary.characterId).find(one => one.input === signal.input);
    const replaced = current && current.id !== signal.id ? await context.keep(signalTake(summary.characterId, current, '找回时换下来的暗号')) : null;
    await store.put(summary.characterId, signal);
    return replaced;
  },
};

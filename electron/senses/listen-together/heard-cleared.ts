// 「清空原文」 for whoever took the heard words along (docs/claude/2026-12-27-promises.md): the sense router's requests that wait to be sent are stopped with it
// (electron/wiring/initiative-look-wiring.ts). Only that it happened goes round. No Electron import.
const listeners = new Set<() => void>();
export function onHeardCleared(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function tellHeardCleared(): void { for (const listener of listeners) { try { listener(); } catch { /* the listener's own business: the words are gone */ } } }
// The same for lines taken back (somebody was just talking, known only later): the recycle bin looks through what it keeps (electron/wiring/memory-recycle-wiring.ts).
const taken = new Set<() => void>();
export function onHeardTaken(listener: () => void): () => void { taken.add(listener); return () => { taken.delete(listener); }; }
export function tellHeardTaken(): void { for (const listener of taken) { try { listener(); } catch { /* the listener's own business: what comes back is looked at again anyway */ } } }

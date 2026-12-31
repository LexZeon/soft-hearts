// The ready chain's run of the parts' small stores (overhaul step 7, docs/claude/2026-11-17-isolation-step7.md): the nine lines electron/main.ts
// had between the card responses and the personalize stores, in their old order, each store its own unit through the part runner (one
// failing to load is switched off alone; electron/wiring/parts-wiring.ts). The wiring golden reads this body in place of the call, and each
// startUnit call as the line it wraps, so the ready chain's order list is the old one.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { app } from 'electron';
import { withoutHandsPromises } from '../initiative';
import { finishRecordingClears } from '../memory/recording-clears';
import { startUnit } from './parts-wiring';
import { chatOutage } from './brain-wiring';
import { feeding, herFolder, keepsake, ownTime, rps, specialDay } from './initiative-wiring';
import { moodJudge, reactions } from './mood-wiring';
import { startUserActivity } from './senses-wiring';
import { sweepLeftoverTemps } from '../foundation/leftover-temps';
import { clearLeftScreenshots } from '../senses/watch-notes/screenshots';

/** The first thing of a run (only the one that holds the profile): what a crash or a power cut left goes now, before any store saves: half-written temporaries, and screenshots of watching together (without any watching). */
export function clearLeftovers(directory: string): void { sweepLeftoverTemps(directory); void clearLeftScreenshots(directory); }

/** Ready-chain step: 大脑's lines for when Claude cannot answer, G1 猜拳, I-019 喂食, I-027, I-037, I-006, I-050 her folder and keepsakes, I-059. */
export async function startPartStores(): Promise<void> {
  await finishRecordingClears(app.getPath('userData'), withoutHandsPromises); // a deletion cut short (recording-clears.ts): the rest goes before any store below (or 记忆, later) reads its file
  await startUnit('brain', 'chat-outage', () => chatOutage.load());
  await startUnit('initiative', 'rps', () => rps.load());
  await startUnit('initiative', 'feeding', () => feeding.load());
  await startUnit('mood', 'mood-judge', () => moodJudge.load());
  await startUnit('mood', 'reactions', () => reactions.load()); // I-037
  await startUserActivity(); // I-006 (感知: electron/wiring/senses-wiring.ts; its own unit there)
  await startUnit('initiative', 'her-folder', () => herFolder.load()); // I-050
  await startUnit('initiative', 'keepsake', async () => { await keepsake.load(); keepsake.start(); }); // I-050 第 2 步
  await startUnit('initiative', 'own-time', async () => { await ownTime.load(); ownTime.start(); }); // I-247 step 2: her own time (quota off by default: the look is local and spends nothing)
  await startUnit('initiative', 'special-day', async () => { await specialDay.load(); specialDay.start(); }); // I-059
}

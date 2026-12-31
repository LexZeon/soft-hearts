// 她自己的时间 (I-247 step 2) wiring: turns what the app can read into the OwnTimeHost's options, so the wiring file only passes lazy
// readers. Nothing here starts anything by itself (the ready chain loads and starts it).
import path from 'node:path';
import type { MoodTendency } from '../../../shared/foundation/mood';
import { proactiveTalk, type ProactiveTalk } from '../../../shared/behaviors/inner-rhythm/knobs';
import { innerRhythmTalkScale } from '../../../shared/behaviors/inner-rhythm/choose';
import type { OwnTimeQuota, OwnTimeSkip } from '../../../shared/initiative/own-time';
import { subscriptionWindow } from '../../brain';
import type { HerFolderHost } from '../her-folder/host';
import type { KeepsakeHost } from '../her-folder/keepsake';
import { OwnTimeHost } from './host';

export interface OwnTimeWiring {
  folder: HerFolderHost;
  keepsake: KeepsakeHost;
  directory(): string | null;
  characterId(): string | null;
  /** Her clock (electron/mood/mood-clock.ts). */
  now(): number;
  language(): 'zh-CN' | 'en';
  personality(): Partial<Record<MoodTendency, number>>;
  talk(): ProactiveTalk | undefined;
  /** The live gates, each read when called. */
  live: {
    exiting(): boolean; asleep(): boolean; chatting(): boolean; userBusy(): boolean; limitHit(): boolean; callsInFlight(): number; speechBusy(): boolean;
  };
  confirmRaise(from: OwnTimeQuota, to: OwnTimeQuota): Promise<boolean>;
  /** The page and the tray (her folder's page carries her own time's view). */
  changed(): void;
}

/** The live gates in the order the page shows their reason: her sleep, a chat, the user busy, a limit just hit, another call or line going. */
export function ownTimeLiveReason(live: OwnTimeWiring['live']): OwnTimeSkip | null {
  if (live.exiting()) return 'busy';
  if (live.asleep()) return 'asleep';
  if (live.chatting()) return 'chatting';
  if (live.userBusy()) return 'you-busy';
  if (live.limitHit()) return 'limit-hit';
  if (live.callsInFlight() > 0 || live.speechBusy()) return 'busy';
  return null;
}

export function createOwnTime(wiring: OwnTimeWiring): OwnTimeHost {
  const host = new OwnTimeHost({
    file: () => { const dir = wiring.directory(); return dir ? path.join(dir, 'her-own-time.json') : null; },
    characterId: wiring.characterId, language: wiring.language, now: wiring.now,
    folderReady: () => wiring.folder.beginKeepsake() !== null,
    why: () => ownTimeLiveReason(wiring.live),
    make: (characterId, guard) => wiring.keepsake.writeOwn(characterId, guard),
    subscription: () => subscriptionWindow(),
    personality: wiring.personality,
    talkScale: () => innerRhythmTalkScale(proactiveTalk(wiring.talk())),
    confirmRaise: wiring.confirmRaise,
    withdraw: name => wiring.folder.withdrawFile(name),
    changed: wiring.changed,
  });
  // The page rides her folder's page; a special day is listed in the same ledger; her rows go with a deleted character (the keepsakes' row).
  wiring.folder.attachOwnTime({ view: () => host.view(), control: request => host.control(request), requested: (characterId, name) => host.recordRequested(characterId, name) });
  wiring.keepsake.attachOwnTime(host);
  return host;
}

// What Drama 3's monthly limit means outside the reading itself (2026-12-26, docs/claude/2026-12-26-read2-paidtruth.md): who reads a
// call's short sounds once the month is used up, and where the one line about the limit is said. No request is made here and no limit
// or default is changed.
import { fishBudgetExhausted, type FishBudgetView } from '../../shared/voice/fish-voice';
import type { TtsConfig } from '../../shared/foundation/tts-config';
import { FISH_BUDGET_NOTICE, FISH_UNREADABLE_NOTICE } from '../../shared/voice/fish-voice';
import { t } from '../../shared/foundation/ui-language';
import type { FishBudget } from './fish-voice-host';

/** How often a line nobody has been shown yet is offered again (a fallback: nothing tells this that a window came back). */
export const FISH_NOTICE_LOOK_MS = 5_000;

/** Who reads her now: the same answer as the windows' own (src/voice/fish-voice-fallback.ts speaking): her instrument voice while the month is used up. */
export function voiceUnderLimit(config: TtsConfig, view: () => FishBudgetView, at: Date = new Date()): TtsConfig {
  return config.provider === 'fish' && fishBudgetExhausted(view(), config.fishMonthlyCapUsd, at) ? { ...config, provider: 'instrument' } : config;
}

interface Screen {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  webContents: { id: number; isDestroyed(): boolean; isLoading(): boolean; send(channel: string, value: unknown): void };
}
export interface FishNoticePorts {
  broadcast(channel: string, value: unknown, exclude?: number): void;
  companion(): Screen | null;
  controls(): Screen | null;
  unbound(): { state: string; windowRect?(): unknown; notice?(text: string): void } | null;
}

const onScreen = (win: Screen | null): win is Screen =>
  !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !win.webContents.isDestroyed() && !win.webContents.isLoading();

/**
 * The budget's `publish`. The windows always get the numbers; the line about the limit goes to one place the user can see: beside her
 * while she is out on the full screen, else her window or the control window. False: nobody could be told, so it is not counted as told.
 */
export function fishBudgetPublisher(ports: FishNoticePorts): (view: FishBudgetView) => boolean {
  return view => {
    const { notice, ...numbers } = view;
    if (!notice) { ports.broadcast('desk:tts-budget', view); return true; }
    const unbound = ports.unbound();
    if (unbound && unbound.state !== 'normal') {
      ports.broadcast('desk:tts-budget', numbers);
      if (unbound.state !== 'unbound' || !unbound.notice || !unbound.windowRect?.()) return false;
      unbound.notice(t(view.unreadable ? FISH_UNREADABLE_NOTICE : FISH_BUDGET_NOTICE));
      return true;
    }
    const win = [ports.companion(), ports.controls()].find(onScreen);
    ports.broadcast('desk:tts-budget', numbers, win?.webContents.id);
    win?.webContents.send('desk:tts-budget', view);
    return !!win;
  };
}

/**
 * Says what is still owed once there is somewhere to say it: a limit reached while nothing of hers was on screen, a record that cannot
 * be read with a limit set. `cap`: the limit while Drama 3 is her voice for reading now, else null (nothing is then said).
 */
export function watchFishNotice(budget: Pick<FishBudget, 'sayOwed'>, cap: () => unknown): void {
  const timer = setInterval(() => {
    let limit: unknown = null;
    try { limit = cap(); } catch { /* not ready yet */ }
    if (limit !== null) budget.sayOwed(limit);
  }, FISH_NOTICE_LOOK_MS);
  (timer as { unref?: () => void }).unref?.();
}

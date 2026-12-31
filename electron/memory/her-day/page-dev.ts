// 她的一天 (I-287 step 1, the page): what turns the master switch (knobs.live.writing) on for a run, and how a DEVELOPMENT run may see the page. The product
// ships with it off: then the page is not shown at all (no sidebar chip, no search hit) and nothing of her day is recorded. In the edition the user lives with
// the row `her-day` of the early features turns it on (I-307; held back there until the user ticks it). To look at the page while the switch is still off, a run started from the source tree (not a packaged build) may set one environment variable:
//   SOFT_HEARTS_HER_DAY_PAGE=1      show the page (reading only: with the switch off nothing is recorded, every change is refused by the host)
//   SOFT_HEARTS_HER_DAY_PAGE=live   show the page and turn the master switch on for this run, so every button works for real (she writes: temporary profiles only)
// A packaged build never reads the variable (`packaged` is Electron's app.isPackaged, handed in).
// 'live' also needs a profile folder that is neither the stable profile nor the development profile (both hold the user's real data: she would start writing into
// them); on either one it is read as 'show' (look, do not record) and the developer log says why.
import type { HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { earlyOn } from '../../../shared/foundation/early-features';
import { isRealProfileFolder } from '../../profile';

export const HER_DAY_PAGE_ENV = 'SOFT_HEARTS_HER_DAY_PAGE';
export type HerDayPageDev = 'off' | 'show' | 'live';

/** What the environment asks for; always 'off' in a packaged build. */
export function herDayPageDev(env: Readonly<Record<string, string | undefined>>, packaged: boolean, profileDir: string): HerDayPageDev {
  if (packaged) return 'off';
  const value = env[HER_DAY_PAGE_ENV]?.trim().toLowerCase();
  if (value === 'live') return isRealProfile(profileDir) ? 'show' : 'live';
  return value === '1' || value === 'show' ? 'show' : 'off';
}

/** The folder is one of the two that hold the user's real data (the stable profile, the development profile). An empty or unreadable path counts as real. */
export const isRealProfile = (profileDir: string): boolean => !profileDir || isRealProfileFolder(profileDir);

/** One line for the developer log when 'live' was asked for and not given (null when nothing was held back). */
export function herDayDevNote(env: Readonly<Record<string, string | undefined>>, packaged: boolean, profileDir: string): string | null {
  if (packaged || env[HER_DAY_PAGE_ENV]?.trim().toLowerCase() !== 'live' || !isRealProfile(profileDir)) return null;
  return `她的一天：${HER_DAY_PAGE_ENV}=live 只在临时配置里生效；这个配置文件夹放着真实的数据，所以按 show 处理（只看，不记）。`;
}

/** The knobs this run uses: the shipped ones, except that 'live' or the early-features row turns the master switch on. Read when her day's unit starts. */
export function herDayRunKnobs(base: HerDayKnobs, dev: HerDayPageDev): HerDayKnobs {
  return dev === 'live' || earlyOn('her-day') ? { ...base, live: { ...base.live, writing: true } } : base;
}

/** The page is for this run: the master switch is on (as shipped or by 'live'), or a development run asked to see it. */
export const herDayPageShown = (knobs: HerDayKnobs, dev: HerDayPageDev): boolean => knobs.live.writing || dev !== 'off';

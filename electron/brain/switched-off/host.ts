/**
 * What is off now and she would else not know (./words.ts): read at each message of the user's, never kept. Three things are told of the past and live in her
 * relationship file (electron/memory/relationship/name-news.ts), so they go and come back with her memories: that a name was changed by hand (told once, when
 * her reply to it is done), that she has been heard (once reading aloud was on while she answered),
 * and when a picture of the screen last really reached her (into the file only while 「允许记录」 is on; else for as long as the app runs).
 *
 * Nothing is said to a guest at the computer, nor while the user may be in danger. A port that throws counts as "not off": rather a fact too few than one that
 * is not true.
 */
import type { NameNews } from '../../memory';
import { offLine, type OffLanguage } from './words';

export interface SwitchedOffPorts {
  /** 「让她自己决定做什么」 (AppSettings.innerLoop). */
  ownSpeech(): boolean;
  /** 「暂停自动表现」 is not on (MoodView.expressions). */
  expressions(): boolean;
  /** This card's own speech counts allow a line at all; null: not the one in front, whose counts are not asked. */
  cardAllows(id: string): boolean | null;
  /** She may speak of what she sees though not of herself: 「根据画面主动聊天」 with a picture shared. */
  sees(): boolean;
  /** The same of what she hears. */
  hears(): boolean;
  /** They watch together now. */
  together(): boolean;
  /** 「允许记录」; null: not known. */
  recording(): boolean | null;
  readAloud(): boolean;
  /** In a call she is heard whatever that switch says. */
  call(): boolean;
  grave(): boolean;
  /** The screen is shared now. */
  sharing(): boolean;
  news(): NameNews | null;
  now(): number;
}
/** After this many days she is not told any more that she saw the screen: her talk about it is long out of sight. */
export const SCREEN_DAYS = 7;
export interface OffTurn { readonly line: string; done(): void }
const NOTHING: OffTurn = Object.freeze({ line: '', done: () => undefined });
const ask = <T>(read: () => T, otherwise: T): T => { try { return read(); } catch { return otherwise; } };

export class SwitchedOffHost {
  constructor(private readonly ports: SwitchedOffPorts) {}

  /** `silentSaid`: this turn already says that reading aloud is off. `done`: her reply to this turn came whole. */
  turn(id: string | null | undefined, visitor: boolean, language: OffLanguage, silentSaid = false): OffTurn {
    const { ports } = this;
    if (!id || visitor || ask(() => ports.grave(), true)) return NOTHING;
    const news = ask(() => ports.news(), null), told = ask(() => news?.untold(id) ?? null, null), recording = ask(() => ports.recording(), null);
    const expressions = ask(() => ports.expressions(), true), own = ask(() => ports.ownSpeech(), true), counts = ask<boolean | null | undefined>(() => ports.cardAllows(id), undefined), card = counts !== false;
    const aloud = ask(() => ports.readAloud(), true), call = ask(() => ports.call(), true);
    const seen = ask(() => ports.sharing(), true) ? null : ask(() => news?.lastScreen(id, recording === true) ?? null, null), since = seen === null ? 0 : ask(() => ports.now(), 0) - seen;
    const front = counts !== null; // of the picture, the sound and a lost share only the one in front speaks up
    const cues = front && expressions && card; // a line about the picture or the sound takes one of her speech chances: none is given then
    const line = offLine({
      speaksFirst: !expressions ? 'nothing' : own && card ? 'yes' : 'no',
      sees: cues && ask(() => ports.sees(), false), hears: cues && ask(() => ports.hears(), true), together: front && ask(() => ports.together(), false), recording,
      readAloud: { on: aloud || call, before: ask(() => news?.heardOnce(id) === true, false), said: silentSaid },
      screenSeen: since > 0 && since < SCREEN_DAYS * 86_400_000 ? seen : null, forUser: told?.forUser, forHer: told?.forHer,
    }, language);
    return { line, done: () => { if (told) news?.told(id, told); if (aloud) news?.heard(id); } };
  }
  /** A picture of the user's screen was in what she answered, or in what she spoke up about, and her line came whole. */
  sawScreen(id: string | null | undefined): void { if (id) ask(() => this.ports.news()?.sawScreen(id, this.ports.now(), ask(() => this.ports.recording(), null) === true), undefined); }
}

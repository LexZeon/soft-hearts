// I-316: 「改回原来的」「还是之前那样」 (2026-12-29). The small call only says "back"; what that is, is known here: the value a setting had before it was
// changed since this start of the app, by a card, by the user's own Claude or on the settings page. Nothing reports its changes to this: the values are
// looked at when the app is ready, at each line of the user's and when the small call has answered (`look`), and one that differs from the last look has been changed.
//  - Several changes one after another go back to what stood before the first of them, not to the step before.
//  - Once it is back there, the next change begins anew; and "back" once more leads to where it was before going back.
//  - Not changed since the start: there is no "before", so it is what the app came with; where it is that already, no card, and she is told so.
// A setting of one character is kept for that character, her pace for the voice and the place it is read from as well (shared/voice/own-pace.ts).
// What the value may open is not judged here: it goes through the same checks as any other (pick.ts settlePick, chat-settings.ts offerRead).
import { DEFAULT_SETTINGS } from '../../../shared/foundation/defaults';
import type { AppSettings } from '../../../shared/foundation/settings';
import { uiCopy } from '../../../shared/foundation/ui-language';
import { CARD_SETTING_IDS, type AgentSettingId, type AgentSettingSpec, type AgentSettingValue } from '../../../shared/safety';
import { DEFAULT_MUSIC_SETTINGS } from '../../../shared/senses';
import { DEFAULT_MODEL_PHYSICS, defaultDeformSettings } from '../../../shared/stage';
import { ownPace, type VoiceSubject } from '../../../shared/voice';
import { settingValue, type SettingCards, type SettingExtras } from '../../safety';
import { settingValueLabel } from '../chat-setting-words';

/** `home`: where "back" leads; none: not changed yet. `there`: it was put back, and `home` is where it was before that. */
interface Known { now: AgentSettingValue; home?: AgentSettingValue; there?: boolean }
export interface Back { value: AgentSettingValue; /** What the app came with, as there is no "before". */ factory: boolean }
export interface SetBackPorts { settings(): AppSettings; /** The desktop companion as `activeId`. */ all(): SettingCards | undefined; /** Whoever the turn is said to. */ cards(): SettingCards | undefined; extras(): SettingExtras | undefined }

/** The switches that are kept outside AppSettings, as a fresh profile has them. Components are left out: what is downloaded has no factory value to go back to. */
const freshExtras = (): SettingExtras => ({ voiceInput: false, host: { uiLanguage: 'system', developerMode: null, music: DEFAULT_MUSIC_SETTINGS,
  physics: { ...structuredClone(DEFAULT_MODEL_PHYSICS), deform: defaultDeformSettings() }, proactiveVision: false, feedRecognition: true, pose: null, moodJudge: true, userActivity: true, windowPlaces: false } });
/** What the app came with; null: not known. */
export function factoryValue(spec: AgentSettingSpec): AgentSettingValue | null {
  return spec.id === 'character_voice_rate' ? 100 : settingValue(spec.id, DEFAULT_SETTINGS, { activeId: '-', cards: [{ id: '-' }] } as unknown as SettingCards, freshExtras());
}

/** One look: a value that is not the one of the last look was changed since. */
export function seen(known: Known | undefined, value: AgentSettingValue): Known {
  if (!known) return { now: value };
  if (value === known.now) return known;
  if (known.home === undefined || known.there && value !== known.home) return { now: value, home: known.now };
  return value === known.home ? { now: value, home: known.now, there: true } : { now: value, home: known.home };
}

export class SetBack {
  private readonly known = new Map<string, Known>();
  constructor(private readonly specs: readonly AgentSettingSpec[], private readonly ports: SetBackPorts) {}

  /** Everything as it is now, for each character. Never throws: what cannot be read is looked at another time. */
  look(): void {
    try {
      const settings = this.ports.settings(), all = this.ports.all(), extras = this.ports.extras();
      // Each character as the desktop companion, and beside her: a pace nobody chose may read differently there.
      const each: SettingCards[] = all?.cards.flatMap(card => [{ cards: all.cards, activeId: card.id }, { cards: all.cards, activeId: card.id, beside: true as const }]) ?? [];
      for (const spec of this.specs) for (const whose of CARD_SETTING_IDS.has(spec.id) ? each : [all]) {
        const value = settingValue(spec.id, settings, whose, extras);
        // A state it passes through (downloading) is nothing one goes back to.
        if (value === null || spec.kind !== 'number' && !spec.choices.some(choice => choice.value === value)) continue;
        const key = this.key(spec.id, settings, whose);
        this.known.set(key, seen(this.known.get(key), value));
      }
    } catch { /* another time */ }
  }

  private key(id: AgentSettingId, settings: AppSettings, cards: SettingCards | undefined): string {
    if (!CARD_SETTING_IDS.has(id) || !cards) return id;
    if (id !== 'character_voice_rate') return `${id} ${cards.activeId}`;
    const pace = ownPace(settings, cards.cards.find(card => card.id === cards.activeId) as unknown as VoiceSubject, cards.beside ? '' : undefined);
    return [id, cards.activeId, cards.beside === true, pace?.provider, pace && pace.at !== 'card' ? pace.at.model : 'card'].join(' ');
  }
  private about(id: AgentSettingId): Known | undefined { try { return this.known.get(this.key(id, this.ports.settings(), this.ports.cards())); } catch { return undefined; } }

  /** Where "back" leads for whoever is spoken to. Null: not changed, and what it came with is not known. */
  of(spec: AgentSettingSpec): Back | null {
    const home = this.about(spec.id)?.home;
    if (home !== undefined) return { value: home, factory: false };
    const value = factoryValue(spec);
    return value === null ? null : { value, factory: true };
  }

  /** Changed since the start, for the small call: which one may be meant, without its values. */
  changed(): AgentSettingSpec[] { return this.specs.filter(spec => this.about(spec.id)?.home !== undefined); }

  /** For her, where "back" brought no card: it is so already. Null: by now there is something to go back to. */
  nothing(spec: AgentSettingSpec, now: AgentSettingValue | null): string | null {
    const back = this.of(spec);
    return back && (!back.factory || back.value !== now) ? null : `「${spec.label}」这次打开应用以来没有改过，现在就是${back ? `出厂的样子（${settingValueLabel(spec, now)}）` : '原来的样子'}`;
  }
}

/** The card's own line: where the value comes from. */
export const backWords = ({ factory }: Back): string => factory ? uiCopy('这次打开应用以来没有改过，这是出厂的值。') : uiCopy('这是这次打开应用以来，改动之前的值。');

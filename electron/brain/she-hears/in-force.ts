// I-316 (2026-12-29): does a change of this setting show or sound at all as things are now? 「说慢一点」 brought a card for the speed of the system voice while
// she spoke in her instrument voice: the tap changed a number and nothing else. So a card is offered only where the tap changes something. Three answers:
//  - null: it works now;
//  - `gates`: it works once these switches beside it are on too (the soft layer's own, reading aloud). A card that wants more of it switches them on with
//    the same tap and says so; one that wants less of what does not show anyway is not offered;
//  - only `fact`: nothing in the user's reach on this card makes it work now. No card; she is told the fact and says it in her own words (I-309: facts only).
// What is not known (an older host, a stage that has not looked at the model) counts as working: a card too many is better than a wish she cannot take.
// The senses are not judged here (their own rules: sense-cards.ts, closing.ts): a switch that needs one says so on its card.
import type { AppSettings } from '../../../shared/foundation/settings';
import { uiCopy, uiCopyIn } from '../../../shared/foundation/ui-language';
import { SOFT_REASON_TEXT, isSoftSettingId, type SoftReport } from '../../../shared/stage';
import { fishBudgetExhausted, isPaidProvider, ownPace, type FishBudgetView, type TtsConfig } from '../../../shared/voice';
import { speaksNow, type SettingCards } from '../../safety';
import type { SenseFacts } from '../../senses';
import { CARD_SETTING_IDS, type AgentSettingId, type AgentSettingSpec, type AgentSettingValue } from '../../../shared/safety';
import { COMPANY, costNotes, type ClipsLeft, type ReadingNow, type SomeCard } from './cost';

/** What the host knows of where she stands (electron/safety/agent-channel/tools/setting-values.ts SettingExtras.stage). */
export interface StageNow { /** Out in full screen. */ out: boolean; /** What the stage says of this model for the soft layer; null: it has not looked. */ soft: SoftReport | null; /** Who is on stage with her; absent: not known. */ ids?: readonly string[] }
interface InForceWorld {
  settings: AppSettings;
  /** The voice that really reads her now, the month's limit counted. */
  used: string;
  /** The turn is said to someone else on stage, not to the desktop companion. */
  beside: boolean;
  value(id: AgentSettingId): AgentSettingValue | null;
  stage(): StageNow | null;
  /** She listens to the computer's sound; null: not known. */
  listening(): boolean | null;
}
/** Reading aloud is off. Told on every turn while it is so: she would else say she is speaking, or take a wish to hear her for something to read out. */
export const SILENT = '朗读现在关着，你说话没有声音';
interface Standing { /** For her, about herself. */ fact: string; /** Switches to turn on with it, outermost first. */ gates?: readonly AgentSettingId[] }

const VOICE: Readonly<Record<string, string>> = { instrument: '自己的乐器声', system: '系统声音', bailian: '百炼的声音', fish: 'Drama 3 的声音' };
/** Two settings, one wish (「说慢一点」): the system voice's pace, for everyone, and the pace of one character's own voice. One of them is offered at a time (InForce.elsewhere). */
const PACE = { all: 'voice_rate', own: 'character_voice_rate' } as const;
/** Which reading voices each of these is for. */
const VOICES_OF: Readonly<Record<string, readonly string[]>> = { voice_rate: ['system'], voice_mood_influence: ['system'], voice_instrument_style: ['instrument'] };
/** Heard only while she reads aloud. A wish for how it sounds switches the reading on with it; the ones about her pace do not. */
const HEARD = new Set<string>(['readout_volume', PACE.all, PACE.own, 'voice_mood_influence', 'voice_instrument_style']), WITH_READING = new Set<string>(['readout_volume', 'voice_instrument_style']);
const SMALL_WINDOW_ONLY = new Set<string>(['smile_eyes_on_return', 'easy_stand']);
const MUSIC = new Set<string>(['music_strength', 'music_always_dance']);
/** Seen on her or on her window, so not while she is hidden. */
const SEEN = new Set<string>(['always_on_top', 'click_through', 'follow_mouse', 'breath', 'fps', 'smile_eyes_on_return', 'easy_stand', 'ground_shadow', 'head_rhythm', 'physics_hair', 'music_strength', 'music_always_dance']);

function voiceStanding(spec: AgentSettingSpec, world: InForceWorld): Standing | null {
  if (!HEARD.has(spec.id)) return null;
  const used = world.used, meant = VOICES_OF[spec.id];
  if (meant && !meant.includes(used)) return { fact: `「${spec.label}」只管${meant.map(voice => VOICE[voice]).join('和')}，你现在用的是${VOICE[used]}，改了听不出变化` };
  if (world.beside && spec.id === PACE.all) return { fact: `「${spec.label}」是大家共用的，改了别的角色也会跟着变；只想改你一个人的，要先在角色页「她的声音」里给你单独选一种有自己语速的声音` };
  if (world.settings.voice.enabled) return null;
  return { fact: `${SILENT}，「${spec.label}」改了听不出变化`, ...(WITH_READING.has(spec.id) ? { gates: ['read_aloud'] as const } : {}) };
}

function softStanding(spec: AgentSettingSpec, world: InForceWorld): Standing | null {
  if (!isSoftSettingId(spec.id) || spec.id === 'soft_layer') return null;
  const tool = /^soft_(?!feel$)([a-z]+)/u.exec(spec.id)?.[1], stage = world.stage();
  if (tool === 'press' && stage && !stage.out) return { fact: `「${spec.label}」只在全屏里亲亲时起作用，你现在在小窗里` };
  const said = stage?.soft?.looked ? stage.soft.status.find(entry => entry.tool === tool) : undefined;
  if (said?.reason) return { fact: `「${spec.label}」在你现在的模型上用不了：${SOFT_REASON_TEXT[said.reason]}` };
  const gates = (['soft_layer', ...(tool ? [`soft_${tool}`] : [])] as AgentSettingId[]).filter(id => id !== spec.id && world.value(id) === false);
  return gates.length ? { fact: `「${spec.label}」现在看不出来，因为管它的开关关着`, gates } : null;
}

function standingOf(spec: AgentSettingSpec, world: InForceWorld): Standing | null {
  if (MUSIC.has(spec.id) && world.listening() === false) return { fact: `「${spec.label}」要你听得到电脑里的音乐才起作用，你现在没有在听电脑的声音` };
  if (SMALL_WINDOW_ONLY.has(spec.id) && world.stage()?.out) return { fact: `「${spec.label}」只在小窗里起作用，你现在在全屏里` };
  return voiceStanding(spec, world) ?? softStanding(spec, world);
}

/** The value asks for more of it (on, a larger number, another way of doing it), not for less. */
export const wantsMore = (spec: AgentSettingSpec, value: AgentSettingValue, now: AgentSettingValue | null): boolean =>
  spec.kind === 'boolean' ? value === true : spec.kind === 'number' ? typeof now !== 'number' || (value as number) > now || value === spec.max && now === spec.max : true;

/** Works, but not at once: the card says when. */
function laterNote(spec: AgentSettingSpec, her: { shown: boolean; out(): boolean }): string {
  if (spec.id === 'ui_language') return uiCopy('下次打开应用时才换。');
  if ((SEEN.has(spec.id) || isSoftSettingId(spec.id)) && !her.shown && !her.out()) return uiCopy('她现在藏着，等她出来才看得到。');
  return '';
}

/** What the card says of the switches it turns on with its own. */
const gatesNote = (labels: readonly string[]): string => labels.length === 1 ? uiCopy('会一起打开「{0}」，它关着时这一项看不出、也听不出变化。', labels[0])
  : labels.length ? uiCopy('会一起打开「{0}」和「{1}」，它们关着时这一项看不出变化。', labels[0], labels[1]) : '';

/** Her line of these facts for one turn. `missed`: what the user wanted on the turn before, where no card came. `silent`: reading aloud is off. */
export function factLine(now: readonly string[], missed: string | null, silent = false): string | undefined {
  const facts = [...(missed ? [`这个人上一句想改的没有递卡，什么都没变：${missed}`] : []), ...now.filter(fact => fact !== missed)];
  if (silent && !facts.some(fact => fact.includes(SILENT))) facts.push(`${SILENT}，这个人只看得到字`);
  return facts.length ? `【设置的事实】${facts.join('。')}。` : undefined;
}

export interface InForcePorts {
  settings(): AppSettings;
  cards(): SettingCards | undefined;
  stage(): StageNow | undefined;
  value(id: AgentSettingId): AgentSettingValue | null;
  senses(): SenseFacts | null;
  clips?(characterId: string, voice: TtsConfig): ClipsLeft | null;
  /** This month's use of Drama 3: at the user's limit her instrument voice reads. Absent or null: not known, so not reached. */
  budget?(): FishBudgetView | null;
  /** The voice the reply being read now was started in, and whose it is; null: nothing is read. */
  reading?(): { characterId: string | null; voice: TtsConfig } | null;
}

/** What a card says of its tap, and is held to: read again at the tap and at each write (./agreed.ts stillSaid). */
export interface CardTerms {
  label: string;
  /** Of the values asked about, the ones that change something she shows or sounds like. */
  options: AgentSettingValue[];
  /** Why the others do not. */
  fact: string | null;
  gates: readonly AgentSettingId[];
  /** What it turns on beside it, and what it costs. */
  notes: readonly string[];
  /** Each payment the lines above are about: for which value, who, with which company (./cost.ts). */
  pays: readonly string[];
}

/** The rules above over what is true now. `other`: whom the turn is said to, when that is someone else on stage. Never throws: what cannot be read counts as working. */
export class InForce {
  constructor(private readonly specs: readonly AgentSettingSpec[], private readonly ports: InForcePorts, private readonly other: () => string | undefined) {}

  of(spec: AgentSettingSpec): Standing | null {
    try {
      const { settings, value, senses } = this.ports;
      return standingOf(spec, { settings: settings(), used: this.voiceOf(this.card()), beside: this.other() !== undefined, value, stage: () => this.stage(),
        listening: () => { const sound = senses()?.perception?.systemAudio, all = senses()?.perception; return sound ? sound.music || sound.movie || all?.systemAudioRhythmOnly === true : null; } });
    } catch { return null; }
  }
  /** It is theirs, whoever this turn is said to: a setting on the desktop companion's card is not offered to someone else, except the pace of their own voice, which is written on theirs. */
  theirs(spec: AgentSettingSpec): boolean { return !this.left() && !this.elsewhere(spec.id) && (this.other() === undefined || !CARD_SETTING_IDS.has(spec.id) || spec.id === PACE.own); }
  /** Whom the turn was said to has left the stage since: nothing of theirs is changed any more. */
  private left(): boolean { const other = this.other(), ids = other === undefined ? undefined : this.stage()?.ids; return !!ids && !ids.includes(other!); }
  /** The one of the two paces that is not hers now, so not offered: her own voice's where the voice that reads her has one, and beside someone else always theirs. */
  private elsewhere(id: string): boolean {
    if (id !== PACE.all && id !== PACE.own) return false;
    let own = false;
    try { const pace = this.pace(), card = this.card(); own = !!pace && this.voiceOf(card) === pace.provider && (this.other() === undefined ? isPaidProvider(pace.provider) : !!card?.voice); } catch { /* the one for everyone */ }
    return (id === PACE.own) !== own;
  }
  /** Whose voice, and which: the pace of one character is named so on her card. */
  label(spec: AgentSettingSpec): string {
    const pace = spec.id === PACE.own ? this.pace() : null;
    return pace ? uiCopy('{0}的声音（{1}）语速', this.card()?.name || uiCopyIn('角色', '她'), uiCopy(COMPANY[pace.provider]!)) : uiCopy(spec.label);
  }
  /** What a card for these values says and does as things are now. No `options` left: the tap would change nothing they see or hear. */
  terms(spec: AgentSettingSpec, values: readonly AgentSettingValue[]): CardTerms {
    const standing = this.of(spec), now = this.ports.value(spec.id), gates = standing?.gates ?? [], label = this.label(spec);
    const options = !this.theirs(spec) ? [] : !standing ? [...values] : standing.gates ? values.filter(value => wantsMore(spec, value, now)) : [];
    const costs = this.costs(spec, options, gates), notes = [gatesNote(gates.map(gate => uiCopy(this.specs.find(item => item.id === gate)?.label ?? gate))), ...costs.notes].filter(Boolean);
    return { label, options, fact: standing?.fact ?? null, gates, notes, pays: costs.pays };
  }
  private costs(spec: AgentSettingSpec, options: readonly AgentSettingValue[], gates: readonly AgentSettingId[]): ReturnType<typeof costNotes> {
    try {
      const all = this.ports.cards(), to = this.card(), ids = new Set([to?.id, all?.activeId, ...this.stage()?.ids ?? []]);
      const readers = all?.cards.filter(card => ids.has(card.id)) as SomeCard[] | undefined;
      return costNotes(spec, options, gates, this.modelPath(), { settings: this.ports.settings(), to, readers: readers?.length ? readers : [null], voiceOf: card => this.voiceOf(card), reading: this.reading(), clips: this.ports.clips });
    } catch { return { notes: [], pays: [] }; }
  }
  private voiceOf(card: SomeCard | null): string { return speaksNow(this.ports.settings(), { activeId: this.ports.cards()?.activeId ?? '' }, card, this.ports.budget?.()); }
  /** The reply being read now, in the voice it was started in, up to the limit set then (electron/voice/fish-voice-host.ts). */
  private reading(): ReadingNow | null {
    const now = this.ports.reading?.(), budget = this.ports.budget?.(), used = now && (now.voice.voicePlan?.used ?? now.voice.provider);
    return now && used ? { characterId: now.characterId ?? this.ports.cards()?.activeId ?? '', used: used === 'fish' && !!budget && !budget.finishing && fishBudgetExhausted(budget, now.voice.fishMonthlyCapUsd, new Date()) ? 'instrument' : used } : null;
  }
  /** Someone beside her is read with what is kept for them, whatever model the desktop companion wears (electron/voice/stage-voices.ts readingVoice). */
  private modelPath(): string { return this.other() === undefined ? this.ports.settings().model?.path ?? '' : ''; }
  private pace() { return ownPace(this.ports.settings(), this.card(), this.modelPath()); }
  private card(): SomeCard | null {
    const now = this.ports.cards(), id = this.other() ?? now?.activeId;
    return (now?.cards.find(card => card.id === id) ?? null) as SomeCard | null;
  }
  /** Why what they wanted a moment ago still would not show; null: it would now, or it is another setting's by now. */
  still(id: AgentSettingId | null): string | null {
    const spec = id === null ? undefined : this.specs.find(item => item.id === id);
    return spec && this.theirs(spec) ? this.of(spec)?.fact ?? null : null;
  }
  /** Which of these nothing on a card can make work now, with the fact. */
  idle(specs: readonly AgentSettingSpec[]): Map<string, string> {
    return new Map(specs.flatMap(spec => { const standing = this.of(spec); return standing && !standing.gates ? [[spec.id, standing.fact] as const] : []; }));
  }
  /** The switch that keeps a thing from showing which they want and which is on by itself. */
  shut(id: string | undefined): AgentSettingId | null {
    const spec = this.specs.find(item => item.id === id), now = spec && this.ports.value(spec.id);
    return spec && (now === true || spec.kind === 'number' && now === spec.max) ? this.of(spec)?.gates?.[0] ?? null : null;
  }
  /** The card's explaining line, with what the tap turns on beside it, what it costs and when the change shows. */
  explain(detail: string | undefined, spec: AgentSettingSpec, { notes }: CardTerms): string | undefined {
    const later = laterNote(spec, { shown: this.ports.settings().pet.visible, out: () => this.stage()?.out === true }); // no-pet-ok: the settings' own name
    return [detail, ...notes, later].filter(Boolean).reduce((all, note) => all ? uiCopy('{0}{1}', all, note!) : note, '') || undefined;
  }
  private stage(): StageNow | null { try { return this.ports.stage() ?? null; } catch { return null; } }
}

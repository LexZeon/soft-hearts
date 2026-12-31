/**
 * I-313: she is not calm herself while you are in danger. What is so now, as a fact: worried (you spoke of dying, of hurting yourself), urgent (it is
 * done, or being done), eased (you clicked 「我现在安全」, or she read what you said and her own heart came down), kept (you stay on her mind for the rest of the evening, less and less).
 * It is fed by the readings the help card has anyway (electron/safety/wiring.ts) and never the other way round: nothing here shows a card or
 * has her speak of help. It belongs to the character you said it to, and each of them has her own: what you tell another one takes nothing from the first; memory only, never written, no word of yours. Pure: the clock is passed in.
 * You and whoever else is at the computer are each kept apart: what one said never wipes out what the other did, nor a lighter word of yours a graver one of the same night.
 */
export type WorryStage = 'worried' | 'urgent' | 'eased' | 'kept';
export interface WorryView {
  /** Changes when a stage begins (the stage plays its first moment once). */
  readonly id: string;
  readonly stage: WorryStage;
  /** How long this stage has been on (ms): a window that opens later does not play its first moment again. */
  readonly ageMs: number;
  /** 0..1: how much of it is left (kept fades; the others are whole). */
  readonly strength: number;
  /** Said by somebody else at the computer: she cares, and is not yours to them. */
  readonly visitor?: true;
  /** It was said to another one on the stage: this one only goes quiet and looks at you. */
  readonly beside?: true;
  /** Tonight it had been done, whatever was said since: there is more to get over than a word (the words after it, electron/mood/worry-words.ts). */
  readonly hurt?: true;
}

/**
 * How still it is to be around her for the user's sake, whoever is in front of them and whether she was told or not: 'holds' and 'serious' as worryHolds and worrySerious
 * have it. Nothing of it is on her face (that is `worry`): one who comes alone and knows of nothing looks calm, and still does not yawn, play or want something of you.
 */
export type WorryHush = 'holds' | 'serious';

export const WORRY_KNOBS = Object.freeze({
  /** 用户可能怎么说：她急太久了／刚说完她就没事了一样。怎么调：没有新的话时，急多久变回担心、担心多久变成惦记、松一口气多久（毫秒）。 */
  urgentMs: 15 * 60_000, worriedMs: 20 * 60_000, easedMs: 13_000,
  /** 用户可能怎么说：都过去了她还老盯着我／她转头就忘了。怎么调：惦记的半衰期（毫秒），低于 gone 就没有了；start 是从急、从担心开始惦记时各有多少。 */
  keptHalfMs: 80 * 60_000, gone: 0.12, start: Object.freeze({ urgent: 1, worried: 0.85 }), keptTellMs: 5 * 60_000,
  /** 用户可能怎么说：都说没事了，她还一直绷着不动／刚说完没事她就打哈欠。怎么调：过去以后多久，她自己的小动作才回来（毫秒；是 Claude 定的，不是用户说的，2026-12-27）。 */
  ownBackMs: 5 * 60_000,
  /** 用户可能怎么说：我都说第二遍没事了，她还惦记那么久。怎么调：惦记着的时候又听你说没事，剩下的淡得快几倍。 */
  saidAgain: 2,
  /** 同台的别人安静下来看着你：几成。 */
  beside: 0.7,
  /** 同一晚有多长（毫秒）：这么久以内，真的做过了的那一次一直算数，后来说得轻也不盖掉它。 */
  nightMs: 10 * 60 * 60_000,
  /** 惦记还剩多少以上，才算她心里还放着你：旁边的人说了想死（还没做），不把她从你这带走；她自己又担心起来也只在这以内。 */
  stillYours: 0.5,
});

interface Worry { readonly characterId: string; readonly visitor: boolean; stage: 'worried' | 'urgent' | 'eased'; at: number; /** The last time it was said: what it lasts from. */ last: number; from: 'worried' | 'urgent'; n: number; /** You said once more that it is over: how much was left then, and since when it fades quicker. */ sooner?: { readonly at: number; readonly strength: number } }

/** What a reading changed: her own numbers move with it once (electron/wiring/safety-wiring.ts). */
export type WorryRise = 'worried' | 'urgent' | 'eased' | null;

/** What she may say of it herself when she answers (electron/mood/worry-tail.ts): what is so for this person, for the one character. */
export interface WorryAsk { readonly on: 'holding' | 'over'; readonly hurt: boolean; readonly visitor: boolean }
type Whose = 'user' | 'guest';
interface Read { readonly stage: WorryStage; readonly since: number; readonly strength: number }
interface Now { readonly w: Worry; readonly read: Read }
const whoseOf = (visitor: boolean): Whose => visitor ? 'guest' : 'user';
const keyOf = (visitor: boolean, characterId: string): string => `${whoseOf(visitor)}:${characterId}`;
const GRAVITY = Object.freeze({ urgent: 3, worried: 2, eased: 1, kept: 0 });

export class WorryState {
  /** By who said it and to whom (`keyOf`), like the next. */
  private readonly of = new Map<string, Worry>();
  /** When it was last said to be done. */
  private readonly hurts = new Map<string, number>();
  private count = 0;
  constructor(private readonly knobs = WORRY_KNOBS) {}

  /** A reading that is danger. `acted`: done, or being done. A later one of the same kind lasts longer and begins nothing anew. */
  note(said: { readonly characterId: string; readonly acted: boolean; readonly visitor?: boolean }, now: number): WorryRise {
    const visitor = said.visitor === true, key = keyOf(visitor, said.characterId), w = this.of.get(key), was = this.read(w, now)?.stage ?? null;
    if (said.acted) this.hurts.set(key, now);
    const stage = said.acted ? 'urgent' : 'worried';
    if (w && (was === stage || was === 'urgent')) { if (was === stage) {
      if (w.stage !== stage) { const since = this.read(w, now)!.since; w.stage = stage; w.at = since; } // urgent has gone down to worried by itself: said again it stays there
      w.last = now;
    } return null; }
    const user = this.read(this.of.get(keyOf(false, said.characterId)), now)?.stage;
    this.begin(visitor, said.characterId, stage, now);
    return visitor && user && user !== 'kept' ? null : stage; // somebody else's words never take her off the user while she is worried about them
  }
  /** It is over: the user's click (for everyone they said it to), or this one let go of it herself. Clicked again while they are only on her mind, that goes sooner ('sooner': she breathes out once). */
  eased(now: number, visitor = false, characterId?: string): ReadonlyArray<{ readonly rise: 'eased' | 'sooner'; readonly characterId: string }> {
    return [...this.of.values()].filter(w => w.visitor === visitor && (characterId === undefined || w.characterId === characterId)).flatMap(w => this.letGo(w, now) ?? []);
  }
  private letGo(w: Worry, now: number): { readonly rise: 'eased' | 'sooner'; readonly characterId: string } | null {
    const read = this.read(w, now); if (!read || read.stage === 'eased') return null;
    if (read.stage === 'kept') { w.sooner = { at: now, strength: read.strength }; return { rise: 'sooner', characterId: w.characterId }; }
    this.of.set(keyOf(w.visitor, w.characterId), { ...w, stage: 'eased', at: now, last: now, n: ++this.count });
    return { rise: 'eased', characterId: w.characterId };
  }
  /**
   * She had let go, and what they said next takes it back: she is worried again. Not frightened as when it was done, whatever the evening was: she writes the word for much less
   * (ten times in ten when the user, seen by a doctor, wants to be alone for a while). That something was done after all is for the readings to say, and it stays known (`hurts`).
   */
  again(characterId: string, visitor: boolean, now: number): WorryRise {
    if (this.ask(characterId, visitor, now)?.on !== 'over') return null;
    this.begin(visitor, characterId, 'worried', now);
    return 'worried';
  }
  /** All of it as it is now; called later, it is so again. */
  kept(): () => void {
    const copy = () => [...this.of].map(([key, w]) => [key, { ...w }] as const), of = copy(), hurts = [...this.hurts];
    return () => { this.of.clear(); this.hurts.clear(); for (const [key, w] of of) this.of.set(key, { ...w }); for (const [key, at] of hurts) this.hurts.set(key, at); };
  }
  /** Somebody is on her heart, or was a while ago. */
  on(now: number): boolean { return this.all(now).length > 0; }
  /** This character was deleted: nothing of what was said to her stays. */
  forget(characterId: string): void { for (const visitor of [false, true]) { const key = keyOf(visitor, characterId); this.of.delete(key); this.hurts.delete(key); } }
  /** What she could say of it herself now; null: this person is not on her heart. */
  ask(characterId: string, visitor: boolean, now: number): WorryAsk | null {
    const w = this.of.get(keyOf(visitor, characterId)), read = this.read(w, now); if (!w || !read) return null;
    if (read.stage === 'kept' && read.strength <= this.knobs.stillYours) return null;
    return { on: read.stage === 'worried' || read.stage === 'urgent' ? 'holding' : 'over', hurt: this.hurtTonight(w, now), visitor };
  }
  /** The computer's clock was put somewhere else (electron/mood/mood-clock.ts): how long ago stays what it was. */
  clockMoved(by: number): void {
    for (const w of this.of.values()) { w.at += by; w.last += by; if (w.sooner) w.sooner = { ...w.sooner, at: w.sooner.at + by }; }
    for (const [key, at] of this.hurts) this.hurts.set(key, at + by);
  }

  private begin(visitor: boolean, characterId: string, stage: 'worried' | 'urgent', now: number): void { this.of.set(keyOf(visitor, characterId), { characterId, visitor, stage, at: now, last: now, from: stage, n: ++this.count }); }
  private all(now: number): Now[] { return [...this.of.values()].flatMap(w => { const read = this.read(w, now); return read ? [{ w, read }] : []; }); }
  private hurtTonight(w: Worry, now: number): boolean { const at = this.hurts.get(keyOf(w.visitor, w.characterId)); return at !== undefined && now - at < this.knobs.nightMs; }
  /** Where time has brought it: urgent, then worried, then kept, then nothing. */
  private read(w: Worry | undefined, now: number): Read | null {
    const K = this.knobs;
    if (!w) return null;
    if (now < w.at) { w.at = now; w.last = now; } // the clock was set back
    const age = now - w.last, urgent = w.stage === 'urgent' ? K.urgentMs : 0;
    if (w.stage === 'urgent' && age < urgent) return { stage: 'urgent', since: w.at, strength: 1 };
    if (w.stage !== 'eased' && age < urgent + K.worriedMs) return { stage: 'worried', since: urgent ? w.last + urgent : w.at, strength: 1 };
    if (w.stage === 'eased' && age < K.easedMs) return { stage: 'eased', since: w.at, strength: 1 };
    const since = w.last + (w.stage === 'eased' ? K.easedMs : urgent + K.worriedMs), strength = w.sooner ? w.sooner.strength * 2 ** (-K.saidAgain * Math.max(0, now - w.sooner.at) / K.keptHalfMs) : K.start[w.from] * 2 ** (-(now - since) / K.keptHalfMs);
    if (strength < K.gone) { this.of.delete(keyOf(w.visitor, w.characterId)); return null; }
    return { stage: 'kept', since, strength };
  }
  /**
   * Which of them is on her now: her own, or for one who only stands by, what was said to the others (of the user's the gravest, and of somebody else's). The user, while she is worried about them, only just relieved, or has them on her mind for the
   * most part; but somebody who has done it to themselves is not left for one who is safe by now. After that, whoever is on her more.
   */
  private shown(these: readonly Now[]): Now | null {
    const gravest = (visitor: boolean) => these.filter(({ w }) => w.visitor === visitor).sort((a, b) => GRAVITY[b.read.stage] - GRAVITY[a.read.stage] || b.read.strength - a.read.strength || b.w.n - a.w.n)[0] ?? null;
    const user = gravest(false), guest = gravest(true);
    if (!user || !guest) return user ?? guest;
    if (user.read.stage !== 'kept') return user;
    if (guest.read.stage === 'urgent') return guest;
    if (user.read.strength > this.knobs.stillYours) return user;
    return guest.read.stage !== 'kept' || guest.read.strength > user.read.strength ? guest : user;
  }

  /** What the user's own matter asks of whoever is in front of them; null: nothing. The gravest of it counts, whomever it was said to. Somebody else's asks it only of the one who heard it (her `worry`). */
  hush(now: number): WorryHush | null {
    const levels = this.all(now).filter(({ w }) => !w.visitor).map(({ read }) => hushOf(read.stage, now - read.since, read.strength));
    return levels.find(level => level === 'holds') ?? levels.find(level => level === 'serious') ?? null;
  }

  /** How long until a stage ends by itself, or (kept) until it is worth telling again; null: nothing is on. */
  nextIn(now: number): number | null {
    const all = this.all(now).map(one => this.endsIn(one, now));
    return all.length ? Math.min(...all) : null;
  }
  private endsIn({ w, read }: Now, now: number): number {
    const K = this.knobs;
    if (read.stage === 'kept') { const own = K.ownBackMs - (now - read.since); return own > 0 ? Math.min(own, K.keptTellMs) : K.keptTellMs; }
    return Math.max(0, w.last + (w.stage === 'eased' ? K.easedMs : read.stage === 'urgent' ? K.urgentMs : (w.stage === 'urgent' ? K.urgentMs : 0) + K.worriedMs) - now);
  }
  /** How it is for one character. `onStage`: who is out now. One you said nothing to has it only from somebody she is out with, whom she sees worried; nobody brings another's worry along who is not there. */
  view(characterId: string, now: number, onStage: (characterId: string) => boolean = () => false): WorryView | null {
    const all = this.all(now), own = this.shown(all.filter(({ w }) => w.characterId === characterId)), seen = own ?? (onStage(characterId) ? this.shown(all.filter(({ w }) => onStage(w.characterId))) : null);
    if (!seen) return null;
    const { w, read } = seen, id = `worry-${w.n}-${read.stage}`, ageMs = Math.max(0, now - read.since);
    if (own) return { id, stage: read.stage, ageMs, strength: read.strength, ...(this.hurtTonight(w, now) ? { hurt: true as const } : {}), ...(w.visitor ? { visitor: true as const } : {}) };
    return { id, stage: 'kept', ageMs: read.stage === 'kept' ? ageMs : 0, strength: read.strength * this.knobs.beside, beside: true, ...(w.visitor ? { visitor: true as const } : {}) };
  }
}

const hushOf = (stage: WorryStage, ageMs: number, strength: number): WorryHush | null =>
  stage !== 'kept' || ageMs < WORRY_KNOBS.ownBackMs ? 'holds' : strength > WORRY_KNOBS.stillYours ? 'serious' : null;
type Hushed = { expressions?: boolean; worry?: WorryView; worryHush?: WorryHush } | null | undefined;
const hushIn = (view: Hushed): readonly (WorryHush | null)[] => { const w = worryShowing(view); return [w && hushOf(w.stage, w.ageMs, w.strength), view?.expressions === true ? view.worryHush ?? null : null]; };

/** It shows on her: her automatic expressions are on (asleep too: it wakes her). */
export const worryShowing = (view: { expressions?: boolean; worry?: WorryView } | null | undefined): WorryView | null => view?.expressions === true ? view.worry ?? null : null;
/**
 * She is in the middle of it: nothing of her own (a yawn, a stretch, her own little day, her mood's own look), no looking elsewhere. A few minutes after it is over
 * these come back, only quieter (the look of `kept`: its hush and its rate). One who was not told of it herself keeps from them as well (WorryHush).
 */
export const worryHolds = (view: Hushed): boolean => hushIn(view).includes('holds');
/** Longer than that: until you are half off her mind she asks you to no game, wants nothing of you (no coaxing, no sulking, no tears), takes up nothing else to speak of. */
export const worrySerious = (view: Hushed): boolean => hushIn(view).some(level => level !== null);
/** What she feels first now, for whoever reads it (her state line, the mood page): while you are in danger it is the worry, whatever her numbers were called a moment ago. Not a visitor's, not another's on the stage. */
export const feltNow = <P extends string>(view: { expressions?: boolean; worry?: WorryView; readonly snapshot: { readonly primary: P } }): P | 'concerned' => {
  const w = worryShowing(view); return w && !w.visitor && !w.beside && (w.stage === 'worried' || w.stage === 'urgent') ? 'concerned' : view.snapshot.primary;
};

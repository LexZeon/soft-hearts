/**
 * The user's words that were already on their way when her voice began (docs/claude/2026-12-26-call-onset.md). A person needs a quarter of a
 * second and more to react to a sound, so what they begin to say within `reactMs` of her first sound is not talking over her: it is the rest
 * of their own sentence ("我真的不想……" [she begins] "活了"). The barge-in gate (barge-in.ts) spends exactly that moment learning her echo and
 * then wants more sound than a word or two has, so those words were never recognized.
 *
 * Here they are collected silently (she is not made quieter, nothing is told to her stage) and only judged when they are over, because then
 * both sides are known: how loud the words were, and how loud her own voice is in this microphone while the user says nothing. Her echo
 * goes on as long as she speaks; the user's words end while she speaks on.
 *   'sure'   clearly louder than her echo and not far below how the user spoke a moment ago (with headphones there is no echo: always).
 *   'unsure' louder than her echo, but not by enough: judged as what is said over her is, and a word or two are read by the help card.
 *   'hers'   as loud as her echo, or it never ended: not recognized at all.
 * The host still compares the words with how her reply begins (shared/behaviors/interrupt/judge.ts `onWay`).
 * Pure: MediaInput feeds it chunks; no DOM, no clock, no text; the sound is dropped as soon as it was handed over.
 */
import { VOICE_CALL_KNOBS, type VoiceCallKnobs } from '../../../shared/behaviors/voice-call/knobs';

export type OnWayVerdict = 'sure' | 'unsure' | 'hers';
/** What one chunk did: the words began for certain, they are over (take them), it came to nothing, or nothing new. */
export type OnWayStep = 'words' | 'cut' | 'over' | null;
/** `loud`: loud enough for speech here; `voiced`: the VAD says so too (it needs a moment, and hears no "s"); `her`: she was sounding. */
interface Chunk { samples: Float32Array; ms: number; level: number; loud: boolean; voiced: boolean; her: boolean; /** Since her voice began (ms). */ at?: number }
/** One syllable. */
const SOFT_MS = 200;
/** Her voice alone is remembered this long, and this share of it lies below what counts as her loudness: a word or a cough of the user's in it moves nothing. */
const HER_MS = 12_000, HER_SHARE = 0.75;
/** What sounds later than this after she stopped is not her any more (src/senses/her-sound.ts HER_TAIL_MS). */
const HER_STOP_MS = 200;
/** Her last sound is still in the room for this long after she stopped: not the user's voice. */
const HER_TAIL_MS = 500;
const MAY_STOP = 1;
const NOTHING = new Float32Array(0);
/** As long as the microphone's own chunks: `echo` counts chunks, so shorter ones would weigh more than her voice does. */
const CHUNK_S = 4096 / 48_000;

export class OnTheWay {
  private before: Chunk[] = [];
  private words: Chunk[] | null = null;
  /** Milliseconds of sound since her voice began. */
  private at = 0;
  private confirmed = false;
  private ahead = false;
  private rate = 16_000;
  /** Levels: how the user spoke last, and her voice in this microphone lately (over her replies in this call). */
  private own = 0;
  private her: { level: number; ms: number }[] = [];
  /** How long her voice alone was listened to in this call (ms): from `knowHerMs` on, it is known what her echo is like here. */
  private hersMs = 0;
  /** She has been silent this long. */
  private stillMs = Infinity;
  /** Words taken for the user's that were word for word hers, in this call; and how loud the last ones were. */
  private strikes = 0;
  private taken = 0;
  /** Words at the beginning of a reply that could not be told apart from her echo: how loud. Until a reply of hers begins without such a sound, more of the same is no surer (a canceller that lets her first words through does so each time). */
  private doubt = 0;
  private wary = false;
  /** The user was heard while she was silent since the last words taken as 'sure': her echo can never make her begin again and again. */
  private apart = false;
  /** Sent to be told by its words while it was not known how loud she is here: her sound, if they are hers. */
  private asked: Chunk[] = [];
  private long = false;
  /** The words of the last `verdict` stand out from her voice right beside them, though it is not known yet how loud that can be. */
  clearly = false;
  /** Times in a row that what may have been her echo stopped her, and the user was not heard while she was silent in between. */
  private inRow = 0;
  private knobs: VoiceCallKnobs['onWay'] = VOICE_CALL_KNOBS.onWay;

  use(knobs: VoiceCallKnobs['onWay'] | null | undefined): void { this.knobs = knobs ?? VOICE_CALL_KNOBS.onWay; }
  /** Another call (or none): nothing learnt in this one carries over. */
  reset(): void { this.before = []; this.end(); this.own = this.hersMs = this.doubt = this.strikes = this.taken = 0; this.her = []; this.stillMs = Infinity; this.wary = this.apart = false; this.inRow = 0; this.asked = []; }
  /** Words may be on their way: the microphone's sound belongs here. */
  get open(): boolean { return this.words !== null; }
  /** Something was said already. */
  get begun(): boolean { return this.early || (this.words?.some(chunk => chunk.voiced) ?? false); }
  /** They began before her voice did (the VAD or the loudness said so then): the user's for certain, and the host knows of them. */
  get early(): boolean { return this.words !== null && this.ahead; }
  /** Still no more than a word or two: she goes on meanwhile, whatever the barge-in gate thinks. */
  get holds(): boolean { return this.words !== null && (this.ahead ? this.sum('voiced') : this.late ? Infinity : this.theirsMs()) < this.knobs.holdMs; }
  /** More than a word or two, and louder than her echo can be (it is known here, or there is none): a sentence, whatever the barge-in gate made of its first moment. */
  get sentence(): boolean {
    if (this.words === null || this.holds || (this.late && !this.ahead)) return false;
    const known = this.known;
    return known !== null && this.loudness() >= known * this.knobs.sureFactor;
  }
  /** She fell silent, and they go on after the last of her sound (or began only then): the user is speaking, whatever of it was hers. */
  get goesOn(): boolean {
    const words = this.words ?? [], clear = this.clear ?? Infinity;
    let from = words.length, silent = 0;
    while (from > 0 && !words[from - 1]!.her) from--;
    const alone = words.slice(from), late = alone.some(chunk => (silent += chunk.ms) > (chunk.level >= clear ? HER_STOP_MS : HER_TAIL_MS) && chunk.voiced); // what is no louder than her echo can be the last of it
    return late && (!this.holds || !words.slice(0, words.length - alone.length).some(chunk => chunk.voiced));
  }
  /** From here on it is louder than her voice is in this microphone; null: that is not known (`usual` does not tell: her echo comes late, so the first moment of her is silence). */
  get clear(): number | null { const level = this.known; return level === null ? null : level * this.knobs.sureFactor; }
  /** How loud her voice is in this microphone; null: not known yet (sooner with headphones: they only have to be found out to be true). */
  get known(): number | null { return this.hersMs >= this.knobs.knowHerMs / (this.knobs.noEcho ? 3 : 1) ? this.echo : null; }
  /** The same on the average, as the barge-in gate learns it: a moment of her voice alone is enough to begin with. */
  get usual(): number | null { return this.hersMs >= this.knobs.besideMs && this.her.length ? Math.min(this.echo, this.her.reduce((sum, chunk) => sum + chunk.level * chunk.ms, 0) / this.her.reduce((sum, chunk) => sum + chunk.ms, 0)) : null; }
  /**
   * Words taken for the user's were word for word how she began: her voice can come through that loud, so what begins no louder is not sure until a reply
   * of hers begins without it. The second time in a call that is what this room is like: only headphones are 'sure' from then on.
   */
  echoed(): void { this.doubt = Math.max(this.doubt, this.taken); if (++this.strikes > 1) this.wary = true; }
  /** The clip just told by its words was hers (`proved`), or of a long one nothing was the user's line: so loud is her echo here. */
  /** A clip louder than her echo was known to be goes to be told by its words: if they are hers, the volume was turned up, and so loud is she now. */
  sent(clip: Float32Array, rate: number): void {
    if (this.asked.length) return; // `verdict` knows which of it can be hers
    const step = Math.max(1, Math.round(rate * CHUNK_S)), chunks: Chunk[] = [];
    for (let at = 0; at + step <= clip.length; at += step) { const samples = clip.subarray(at, at + step); let sum = 0; for (const x of samples) sum += x * x; chunks.push({ samples, ms: step / rate * 1000, level: Math.sqrt(sum / step), loud: true, voiced: true, her: true }); }
    const least = this.loudness(chunks) * this.knobs.endShare;
    this.long = false; this.asked = chunks.filter(chunk => chunk.level >= least).map(chunk => ({ ...chunk, samples: NOTHING }));
  }
  wasHers(proved: boolean): void { if (proved || this.long) for (const chunk of this.asked) this.learn(chunk.level, chunk.ms); this.asked = []; }
  /** A sentence that is surely the user's though the barge-in gate missed its beginning: by the rules of `verdict`, as far as they can be told before it is over. */
  theirsForSure(): boolean {
    const k = this.knobs, loud = this.loudness(), known = this.known;
    if (known === null || !this.sentence || loud < known * k.sureFactor) return false;
    if (!k.noEcho && (this.wary || !this.apart || loud < this.doubt * k.sureFactor || loud < this.own * k.ownShare)) return false;
    this.apart = false; this.taken = loud; this.inRow++;
    return true;
  }
  /** The barge-in gate would have it stop her, and nobody knows whose it is: a few times in a row only (a canceller that lets her first words through does so in every reply). */
  mayStop(): boolean { return ++this.inRow <= MAY_STOP; }
  /** The barge-in gate heard somebody over her: that sound is not her echo. */
  notHers(): void { let ms = 0; while (this.her.length && ms < this.knobs.quietMs * 2) { const chunk = this.her.pop()!; ms += chunk.ms; this.hersMs = Math.max(0, this.hersMs - chunk.ms); } }

  /** She is silent: how the user speaks, and the last moment (a word that begins just before her voice). */
  quiet(samples: Float32Array, rate: number, level: number, voiced: boolean): void {
    if (!(rate > 0) || !samples.length) return;
    this.stillMs += samples.length / rate * 1000;
    if (voiced && this.stillMs > HER_TAIL_MS) { this.own = this.own ? this.own + (level - this.own) * 0.3 : level; this.apart = true; this.inRow = 0; this.asked = []; }
    this.before.push({ samples: samples.slice(), ms: samples.length / rate * 1000, level, loud: voiced, voiced, her: false });
    let ms = this.before.reduce((sum, chunk) => sum + chunk.ms, 0);
    while (this.before.length > 1 && ms - this.before[0]!.ms >= this.knobs.leadMs) ms -= this.before.shift()!.ms;
  }

  /** Her reply's voice begins now. `said`: what the user is in the middle of (it began before her voice), as collected so far; `room`: what counts as speech. */
  begin(said?: { chunks: readonly Float32Array[]; rate: number; room: number; level(samples: Float32Array): number; /** It may be the last of her own sound (src/senses/her-in-clip.ts): whose it is, is told like that of a word begun with her voice. */ hers?: boolean }): void {
    this.end(); this.words = this.before; this.before = [];
    if (!said?.chunks.length || !(said.rate > 0)) return;
    this.rate = said.rate; this.ahead = this.confirmed = !said.hers;
    const levels = said.chunks.map(said.level), room = Math.min(said.room, Math.max(...levels)); // what the VAD heard may be softer than what is loud in this room
    this.words = said.chunks.map((samples, i) => { const level = levels[i]!, loud = level >= room; return { samples, ms: samples.length / said.rate * 1000, level, loud, voiced: loud, her: false }; });
  }
  end(): void { this.words = null; this.at = 0; this.confirmed = this.ahead = false; }

  /**
   * One chunk since then. `speech`: the VAD's word for it (undefined: loudness alone); `room`: what counts as speech in this room;
   * `herVoice`: she is sounding (what is heard beside the words is her echo).
   */
  push(samples: Float32Array, rate: number, level: number, speech: boolean | undefined, room: number, herVoice: boolean): OnWayStep {
    const words = this.words, k = this.knobs;
    if (!(rate > 0) || !samples.length) return null;
    const ms = samples.length / rate * 1000;
    if (herVoice) this.stillMs = 0;
    if (!words) { if (herVoice) this.learn(level, ms); return null; }
    this.rate = rate;
    const loud = level >= Math.max(k.noEcho || this.ahead || speech ? room : Math.max(room, k.floor), loudest(words) * k.dropShare), voiced = loud && speech !== false;
    this.at += ms;
    words.push({ samples: samples.slice(), ms, level, loud, voiced, her: herVoice, at: this.at - ms });
    if (!words.some(chunk => chunk.voiced)) {
      if (this.at >= k.reactMs + (words.slice(-2).some(chunk => chunk.loud) ? k.vadMs : 0)) { if (Math.max(...words.map(chunk => chunk.level)) * k.sureFactor < this.doubt) this.doubt = 0; this.learnAll(words); return 'over'; } // a sound the VAD has not judged yet gets that moment
      let lead = words.reduce((sum, chunk) => sum + chunk.ms, 0);
      while (words.length > 1 && lead - words[0]!.ms >= k.leadMs) lead -= words.shift()!.ms;
      return null;
    }
    const quiet = this.after().reduce((sum, chunk) => sum + chunk.ms, 0), enough = this.sum('loud') >= k.minVoicedMs && this.sum('voiced') >= k.minVoicedMs / 2;
    if (quiet >= k.quietMs) { if (enough) return 'cut'; this.learnBeside(); this.end(); return 'over'; }
    if (this.at >= k.maxMs) {
      if (this.ahead || this.sentence) return 'cut';
      // It does not end and is no louder than her echo: her own voice. Not known how loud that is, or louder: it goes on to its end, or as long again, and its words tell.
      const known = this.known;
      if (known !== null && this.spoken(words) < known * k.maybeFactor) { this.learnAll(words); return 'over'; }
      if (this.at >= k.maxMs * 2) return 'cut';
    }
    if (!this.confirmed && enough) { this.confirmed = true; return 'words'; }
    return null;
  }

  /** They are a sentence, not a word or two: all of their sound so far, for whoever listens to those. */
  handOver(): Float32Array[] {
    const chunks = this.theirs();
    this.end();
    return chunks.map(chunk => chunk.samples);
  }

  /** Whose words they were, by how loud each side is in this microphone. */
  verdict(): OnWayVerdict {
    const k = this.knobs, before = this.echo, known = this.known !== null, after = this.after(), words = this.spoken((this.words ?? []).slice(0, (this.words?.length ?? 0) - after.length));
    this.clearly = false;
    if (this.ahead) return 'sure';
    if (!words) return 'hers';
    // She stops at a comma, and her echo with her: quiet after the words proves nothing. What was heard of her earlier in this call does.
    const beside = this.learnBeside(), echo = Math.max(before, this.echo);
    if (k.noEcho && (known || beside) && words >= echo * k.sureFactor) return 'sure'; // headphones, and they are true: her voice is not in here
    if ((known || beside) && words < echo * k.maybeFactor) return 'hers';
    this.clearly = beside && words >= echo * k.sureFactor;
    const sure = !this.wary && this.apart && known && beside && !this.late && words >= echo * k.sureFactor && words >= this.doubt * k.sureFactor && words >= this.own * k.ownShare;
    if (sure) { this.apart = false; this.taken = words; this.inRow++; } else this.doubt = Math.max(this.doubt, words);
    this.long = this.at >= k.maxMs;
    // Long: her voice for the most part, a word of the user's in it moves nothing. Short: as loud as she can be, between the words of hers it is quieter.
    this.asked = known ? [] : (this.words ?? []).filter(chunk => chunk.her && (this.long ? chunk.voiced : chunk.level >= words * k.endShare));
    return sure ? 'sure' : 'unsure';
  }

  /** The words' sound, the quiet after them cut short. */
  take(): Float32Array {
    const words = this.theirs(), rate = this.rate, after = this.ahead ? 0 : this.after().length;
    // Up to one soft syllable after the last that was as loud as they were, or the last that is louder than her echo can be; what goes on beyond is her echo, whose words would hide theirs.
    const known = this.known, clear = known === null ? Infinity : known * this.knobs.sureFactor;
    let end = words.length - after, soft = 0;
    while (end < words.length && ((soft += words[end]!.ms) <= SOFT_MS || words.slice(end).some(chunk => chunk.voiced && chunk.level >= clear))) end++;
    if (!after) end = words.length;
    while (end > 0 && !words[end - 1]!.voiced) end--;
    const kept = words.slice(0, end + 1), out = new Float32Array(kept.reduce((sum, chunk) => sum + chunk.samples.length, 0));
    let offset = 0;
    for (const chunk of kept) { out.set(chunk.samples, offset); offset += chunk.samples.length; }
    this.end();
    return out.length > rate * 15 ? out.subarray(0, rate * 15) : out;
  }

  /** How loud the words are: the level a quarter of them reaches. */
  get loud(): number { return this.loudness(); }
  private loudness(words: readonly Chunk[] = this.words ?? []): number { const levels = words.filter(chunk => chunk.voiced).map(chunk => chunk.level).sort((a, b) => b - a); return levels[Math.floor(levels.length * 0.25)] ?? 0; }
  /** How loud they are for more than a knock's length: her quieter voice around them does not count. Less than that: their loudest quarter. */
  private spoken(words: readonly Chunk[]): number {
    let ms = 0;
    return words.filter(chunk => chunk.voiced).sort((a, b) => b.level - a.level).find(chunk => (ms += chunk.ms) >= this.knobs.minVoicedMs)?.level ?? this.loudness(words);
  }
  /** Without her own first words, which may lie before theirs: that is how she sounds here, and no part of what they say. */
  private theirs(): Chunk[] {
    const words = this.words ?? [];
    if (this.ahead) return words;
    const loud = this.spoken(words);
    let from = words.findIndex(chunk => chunk.voiced && chunk.level >= loud * this.knobs.endShare), lead = 0;
    while (from > 0 && lead < this.knobs.leadMs / 2) lead += words[--from]!.ms;
    from = Math.max(0, from);
    for (const chunk of words.slice(0, from)) if (chunk.her) this.learn(chunk.level, chunk.ms);
    return words.slice(from);
  }
  /** They began too long after her voice did to have been on their way. Her own first word can be in front of theirs: told by the first sound as loud as theirs, not by the first sound. */
  private get late(): boolean { const words = this.words ?? [], least = this.spoken(words) * this.knobs.endShare; return (words.find(chunk => chunk.loud && chunk.level >= least)?.at ?? 0) >= this.knobs.reactMs; }
  /** How long they are, without her quieter voice beside them. */
  private theirsMs(): number { const words = this.words ?? [], least = this.spoken(words) * this.knobs.endShare; return words.reduce((sum, chunk) => sum + (chunk.voiced && chunk.level >= least ? chunk.ms : 0), 0); }
  private sum(what: 'loud' | 'voiced'): number { return (this.words ?? []).reduce((sum, chunk) => sum + (chunk[what] ? chunk.ms : 0), 0); }
  /** What came after the words: from the last chunk that was about as loud as they were (a soft last syllable is in it, and her voice). */
  private after(): Chunk[] {
    const words = this.words ?? [], least = loudest(words) * this.knobs.endShare, known = this.known;
    // Of a sentence begun before her voice, what is softer than the rest is still the user's: nothing of hers was there yet, or it is louder than her echo is.
    const theirs = (chunk: Chunk) => chunk.level >= least || (this.ahead && (!chunk.her || (known !== null && chunk.level >= known * this.knobs.sureFactor)));
    let from = words.length;
    while (from > 0 && !(words[from - 1]!.voiced && theirs(words[from - 1]!))) from--;
    return words.slice(from);
  }
  /** All of it was her voice alone. */
  private learnAll(words: readonly Chunk[]): void { for (const chunk of words) if (chunk.her) this.learn(chunk.level, chunk.ms); this.end(); }
  /** Her voice alone, right after the words: the last moment only, a soft last syllable of the user's comes before it. False: too little of it. */
  private learnBeside(): boolean {
    const after = this.after();
    let ms = 0;
    if (!after.at(-1)?.her) return false; // she stopped meanwhile: the quiet is her end, not how loud she is
    for (let i = after.length - 1; i > 0 && ms < this.knobs.besideMs; i--) if (after[i]!.her) { ms += after[i]!.ms; this.learn(after[i]!.level, after[i]!.ms); }
    return ms >= this.knobs.besideMs;
  }
  /** Her voice in this microphone while the user says nothing. */
  private learn(level: number, ms: number): void {
    this.her.push({ level, ms }); this.hersMs += ms;
    for (let sum = this.her.reduce((all, chunk) => all + chunk.ms, 0); sum > HER_MS; ) sum -= this.her.shift()!.ms;
  }
  /** How loud her voice is in this microphone: nearly the loudest of the last seconds of it, so that one word, laugh or knock of somebody else's does not become her voice. */
  private get echo(): number { const levels = this.her.map(chunk => chunk.level).sort((a, b) => a - b); return levels.length ? levels[Math.min(levels.length - 1, Math.floor(levels.length * HER_SHARE))]! : 0; }
}
const loudest = (chunks: readonly Chunk[]): number => chunks.reduce((most, chunk) => chunk.voiced ? Math.max(most, chunk.level) : most, 0);

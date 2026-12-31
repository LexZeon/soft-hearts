import type { TtsConfig } from '../../shared/foundation/tts-config';
import { boundVoiceReading, type VoiceSettings, type VoiceSubject } from '../../shared/voice';
import type { BoundVoiceReading } from '../../shared/foundation/bound-voice-reading';
import { fishBudgetExhausted, validFishBudgetView, type FishBudgetView } from '../../shared/voice/fish-voice';

/**
 * I-070: when this month's Drama 3 limit is used up, a window reads in her own instrument voice instead (I-288 batch 2; the system voice before) — no error, no lost words —
 * until the month changes or the user raises the limit. The switch only happens while this window is not reading, so a
 * reply that started in Drama 3 finishes in Drama 3 (the host lets that reply's later sentences through) and a reply that
 * started in the instrument voice finishes in it. The settings page keeps showing the user's own choice (Drama 3).
 */
export class FishVoiceFallback {
  private budget: FishBudgetView | null = null;
  private latched = false;
  /** The config the reading under way started with (what speaking() returned while idle); what current() answers from, whatever settings change meanwhile (DeepSeek c611 3). */
  private started: TtsConfig | null = null;
  /** The reading under way was put on her instrument voice by the limit (a Drama 3 config swapped), not started there by the card (DeepSeek c612 3). */
  private startedByLimit = false;
  private idle = true;
  constructor(private readonly now: () => Date = () => new Date()) {}

  /** A view from the host (startup read or a 'desk:tts-budget' push); anything malformed is ignored. */
  update(value: unknown): FishBudgetView | null {
    const view = validFishBudgetView(value);
    if (view) this.budget = view;
    return view;
  }
  view(): FishBudgetView | null { return this.budget ? { ...this.budget } : null; }

  /** The reading's lifecycle: idle/error means nothing is being read in this window. */
  playback(phase: string | undefined): boolean {
    const was = this.idle;
    this.idle = phase === 'idle' || phase === 'error' || phase === undefined;
    return this.idle && !was; // true: a reading just ended (what the note names may move now)
  }

  /** Is this month's limit used up for this config (whatever this window is reading right now)? */
  exhausted(config: Pick<TtsConfig, 'provider' | 'fishMonthlyCapUsd'>): boolean {
    return config.provider === 'fish' && fishBudgetExhausted(this.budget, config.fishMonthlyCapUsd, this.now());
  }

  /** The config the window reads with: the user's own, or her instrument voice while Drama 3's month is used up (her card's instrument is on the plan). */
  speaking(config: TtsConfig): TtsConfig {
    if (this.idle) this.latched = this.exhausted(config);
    const result = this.latched && config.provider === 'fish' ? { ...config, provider: 'instrument' as const } : config;
    if (this.idle) { this.started = result; this.startedByLimit = result.provider !== config.provider; }
    return result;
  }

  /**
   * The voice that reads her at this moment, for what the pages say (DeepSeek c610 2): while a reading is under way it is the voice that reading started in
   * (the latch speaking() holds), otherwise what the next reading from idle will use (peek). The note and the sound agree; the note moves when the reading ends.
   */
  current(config: TtsConfig): TtsConfig {
    if (this.idle) return this.peek(config);
    if (this.started) return this.started;
    return this.latched && config.provider === 'fish' ? { ...config, provider: 'instrument' } : config;
  }

  /**
   * Did the limit choose the voice that `current` answers (DeepSeek c612 3)? From idle the answer is what the next reading would use, which only the limit swaps; while a reading is
   * under way it is the swap speaking() made when that reading started, so a reading that started on her card's system voice is never blamed on the limit.
   */
  limitChose(config: TtsConfig): boolean {
    if (this.idle) return this.peek(config).provider !== config.provider;
    return this.started ? this.startedByLimit : this.latched && config.provider === 'fish';
  }

  /**
   * What speaking() returns for a reading that starts from idle, without moving the latch. The voice panel's audition press stops whatever is
   * being read first and only then starts, so its label asks this and not the latch of a reading that is about to be stopped (DeepSeek c604
   * finding 9: a budget push during a reading made the label name the old latched voice while the press played the other one).
   */
  peek(config: TtsConfig): TtsConfig {
    return this.exhausted(config) && config.provider === 'fish' ? { ...config, provider: 'instrument' } : config;
  }

  /**
   * What the two voice pages say about the bound voice: the resolver's reading with this window's two answers, `current` for the reading that is under way and `peek` for the one
   * after it (Codex T-1938/T-1940: the note says "this reading" and "next reading" whenever the limit moved in the middle of one). The wiring asks this and holds no rule of its own.
   */
  boundReading(settings: VoiceSettings, held: VoiceSubject | null | undefined, after: VoiceSubject | null | undefined, modelPath?: string): BoundVoiceReading | undefined {
    return boundVoiceReading(settings, held, after, modelPath, config => this.current(config), config => this.peek(config), config => this.limitChose(config)) ?? undefined;
  }
}

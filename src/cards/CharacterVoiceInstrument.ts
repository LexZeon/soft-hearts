// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): her instrument voice on the character page's 「她的声音」: which instrument, which
// pitch (a slider with a readable value; back to automatic), and a preview of the same line in two moods. It only edits the voice form the
// page holds (saving is 「保存她的声音」, one place); a preview plays the form's own values, saved or not, and writes nothing to her card.
// Speed, pause and strength are not here: they follow her mood by themselves. Rules: shared/voice/instrument-form.ts.
import { currentUiLanguage, uiText } from '../foundation/ui-language';
import type { InstrumentName } from '../../shared/foundation/instrument-voice';
import {
  INSTRUMENT_CHOICES, INSTRUMENT_PITCH_RANGE, TRIAL_MOODS, instrumentShown, pitchShown, trialOf, withAutoPitch, withInstrument, withPitch,
  type InstrumentTrial, type TrialMood, type VoiceForm,
} from '../../shared/voice';
import { CharacterVoicePlayStyle, type InstrumentPlayPort } from './CharacterVoicePlayStyle';

interface Options {
  /** The form as the page holds it now (the instrument and pitch are read from it; a change goes back through `change`). */
  form(): VoiceForm;
  /** Her card's text the automatic pitch is read from (never sent anywhere). */
  cardText(): string;
  change(next: VoiceForm): void;
  /** Plays the trial; resolves when it has played out or been stopped. Null: no preview here. */
  play: ((trial: InstrumentTrial) => Promise<void>) | null;
  stop(): void;
  onError(message: string): void;
  /** 「怎么演」, under the instrument (src/cards/CharacterVoicePlayStyle.ts). */
  style?: InstrumentPlayPort;
}
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag); node.className = className;
  if (text) node.textContent = text;
  return node;
};
const field = (label: string, input: HTMLElement): HTMLLabelElement => { const row = make('label', '', 'character-voice-field'); row.append(make('span', label), input); return row; };
const MOOD_LABEL: Readonly<Record<TrialMood, string>> = { calm: '试听：平静', happy: '试听：开心' };

/** "+3 半音", "0 半音", "-2 半音" (English: "+1 semitone", "+3 semitones"). */
export function semitoneWords(semitones: number): string {
  const sign = semitones > 0 ? '+' : semitones < 0 ? '-' : '', words = uiText('{0} 半音', `${sign}${Math.abs(semitones)}`);
  return currentUiLanguage() === 'en' && Math.abs(semitones) === 1 ? words.replace('semitones', 'semitone') : words;
}

export class CharacterVoiceInstrument {
  readonly root = make('div', '', 'character-voice-instrument');
  /** The preview that sounds, and what it was started with. */
  private playing: { mood: TrialMood; sound: string } | null = null;
  private token = 0;
  private off = false;
  private elsewhere = false;
  private readonly style: CharacterVoicePlayStyle | null;
  private readonly instrument = make('select');
  private readonly pitch = make('input');
  private readonly pitchOut = make('output');
  private readonly auto = make('button', uiText('回到自动'), 'subtle');
  private readonly buttons = new Map<TrialMood, HTMLButtonElement>();

  constructor(private readonly options: Options) {
    this.root.id = 'character-voice-instrument';
    for (const choice of INSTRUMENT_CHOICES) { const option = make('option', uiText(choice.label)); option.value = choice.id; this.instrument.append(option); }
    this.instrument.id = 'character-voice-instrument-pick';
    this.instrument.onchange = () => { this.stopTrial(); options.change(withInstrument(options.form(), this.instrument.value as InstrumentName)); };
    this.pitch.id = 'character-voice-instrument-pitch'; this.pitch.type = 'range';
    this.pitch.min = String(INSTRUMENT_PITCH_RANGE.min); this.pitch.max = String(INSTRUMENT_PITCH_RANGE.max); this.pitch.step = String(INSTRUMENT_PITCH_RANGE.step);
    this.pitch.oninput = () => { this.stopTrial(); options.change(withPitch(options.form(), Number(this.pitch.value))); };
    this.pitch.setAttribute('aria-label', uiText('音高')); this.pitchOut.id = 'character-voice-instrument-pitch-value';
    this.auto.type = 'button'; this.auto.id = 'character-voice-instrument-auto';
    this.auto.onclick = () => { this.stopTrial(); options.change(withAutoPitch(options.form())); };
    // One row: the name, the slider, its value ("0 半音 · 自动" or "+3 半音") and, once she is set by hand, the small button back to automatic; it wraps when narrow.
    const line = make('span', '', 'character-voice-slider'); line.append(this.pitch, this.pitchOut, this.auto);
    const pitchRow = make('div', '', 'character-voice-field character-voice-pitch'); pitchRow.append(make('span', uiText('音高')), line);
    const trial = make('div', '', 'character-voice-actions');
    for (const mood of TRIAL_MOODS) {
      const button = make('button', uiText(MOOD_LABEL[mood]), 'subtle'); button.type = 'button'; button.id = `character-voice-instrument-try-${mood}`;
      button.onclick = () => void this.toggle(mood);
      this.buttons.set(mood, button); trial.append(button);
    }
    this.style = options.style ? new CharacterVoicePlayStyle(options.style, () => this.stopTrial()) : null;
    this.root.append(field(uiText('乐器'), this.instrument), ...(this.style ? [this.style.root] : []), pitchRow, trial,
      make('p', uiText('没保存也能试听；速度和轻重会跟着她的心情变。'), 'hint'));
  }

  /** Shows the form's values; called whenever the page paints. `off`: no character, or the page is busy. */
  paint(off: boolean, elsewhere = this.elsewhere): void {
    const form = this.options.form(), shown = pitchShown(form, this.options.cardText());
    this.off = off; this.elsewhere = elsewhere;
    this.style?.paint(elsewhere);
    // What is heard is what is set, whoever changed it (a reset fills the form too); and nothing sounds whose stop button is not there.
    if (this.playing && (this.root.hidden || this.playing.sound !== this.soundOf(this.playing.mood))) { this.stopTrial(); return; }
    this.instrument.value = instrumentShown(form);
    if (this.pitch.value !== String(shown.semitones)) this.pitch.value = String(shown.semitones);
    const words = semitoneWords(shown.semitones);
    this.pitchOut.value = shown.auto ? `${words} · ${uiText('自动')}` : words;
    this.pitch.setAttribute('aria-valuetext', shown.auto ? uiText('{0}（{1}）', words, uiText('自动')) : words);
    this.auto.hidden = shown.auto;
    this.pitch.setAttribute('aria-label', uiText('音高'));
    this.instrument.disabled = this.pitch.disabled = this.auto.disabled = off;
    for (const [mood, button] of this.buttons) {
      const playing = this.playing?.mood === mood;
      button.textContent = uiText(playing ? '停止' : MOOD_LABEL[mood]);
      button.disabled = !this.options.play || (off && !playing);
    }
  }

  /** Stops a preview that is playing (a change of any value, another character, the page going away). */
  stopTrial(): void {
    if (this.playing === null) return;
    this.token++; this.playing = null; this.options.stop();
    this.paint(this.off);
  }

  private soundOf(mood: TrialMood): string { return JSON.stringify([trialOf(this.options.form(), this.options.cardText(), mood), this.options.style?.current()]); }
  private async toggle(mood: TrialMood): Promise<void> {
    const play = this.options.play;
    if (!play) return;
    if (this.playing?.mood === mood) { this.stopTrial(); return; }
    this.stopTrial();
    const token = ++this.token;
    this.playing = { mood, sound: this.soundOf(mood) }; this.paint(this.off);
    try { await play(trialOf(this.options.form(), this.options.cardText(), mood)); }
    catch (error) { if (token === this.token) this.options.onError(error instanceof Error ? error.message : String(error)); }
    finally { if (token === this.token) { this.playing = null; this.paint(this.off); } }
  }
}

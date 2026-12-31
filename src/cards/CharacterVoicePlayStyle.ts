// 「怎么演」 on 「她的声音」 (I-299): the four ways her instrument voice plays, as four visible
// choices. It is the same single setting as the settings page's row (voice.instrumentStyle), through the port: a click takes effect at once,
// without 「保存她的声音」, and never touches her voice form or card (docs/claude/2026-12-30-way-in-voice.md).
import { uiText } from '../foundation/ui-language';
import type { InstrumentPlayChoice } from '../../shared/foundation/instrument-voice';

export interface InstrumentPlayPort {
  current(): InstrumentPlayChoice;
  /** Saves it; false: it did not get saved (the port has gone back to the saved one). */
  set(choice: InstrumentPlayChoice): Promise<boolean>;
  /** Told when the setting moved (from anywhere); `reveal`: someone was led here to choose it. */
  watch(listener: (reveal: boolean) => void): void;
}
/** The id 「带我去」 and the settings row's button flash (shared/settings/capabilities-voice.ts). */
export const PLAY_STYLE_ID = 'character-voice-instrument-play';
const COPY: Readonly<Record<InstrumentPlayChoice, readonly [name: string, sound: string]>> = {
  letters: ['逐字（默认）', '一个字一声，平平的'],
  melody: ['旋律', '照着句子哼小曲'],
  harmony: ['旋律加和声', '小曲加一层轻和声'],
  legacy: ['原来的', '以前那样，忽高忽低'],
};
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag); node.className = className;
  if (text) node.textContent = text;
  return node;
};

export class CharacterVoicePlayStyle {
  readonly root = make('fieldset', '', 'character-voice-play');
  private readonly radios = new Map<InstrumentPlayChoice, HTMLInputElement>();
  private readonly elsewhere = make('p', uiText('她现在用的是别的声音，换回乐器声才听得到。'), 'hint character-voice-play-elsewhere');
  private readonly status = make('output', '', 'character-voice-status character-voice-play-status');

  constructor(private readonly port: InstrumentPlayPort, onPick: () => void) {
    this.root.id = PLAY_STYLE_ID;
    const grid = make('div', '', 'character-voice-play-grid');
    for (const choice of Object.keys(COPY) as InstrumentPlayChoice[]) {
      const label = make('label', '', 'character-voice-play-choice'), radio = make('input'), words = make('span');
      radio.type = 'radio'; radio.name = PLAY_STYLE_ID; radio.value = choice; radio.id = `${PLAY_STYLE_ID}-${choice}`;
      radio.onchange = () => { onPick(); void this.pick(choice); };
      words.append(make('strong', uiText(COPY[choice][0])), make('small', uiText(COPY[choice][1])));
      label.append(radio, words); grid.append(label); this.radios.set(choice, radio);
    }
    this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    this.root.append(make('legend', uiText('怎么演')), grid,
      make('p', uiText('用乐器声的角色一起换；点了就算，不用保存。'), 'hint'), this.elsewhere, this.status);
  }

  /** `elsewhere`: she speaks in another voice now, so this is not what is heard. */
  paint(elsewhere: boolean): void {
    const current = this.port.current();
    for (const [choice, radio] of this.radios) radio.checked = choice === current;
    this.elsewhere.hidden = !elsewhere;
  }

  private async pick(choice: InstrumentPlayChoice): Promise<void> {
    this.status.textContent = '';
    if (!await this.port.set(choice)) this.status.textContent = uiText('没有存进去，还是原来的那一种。');
  }
}

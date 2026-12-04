// I-269 「待着时头动得多少」: off / a little / medium / a lot (AppSettings.headRhythm). One small module with its own place in the page
// (#head-rhythm-setting), so whoever moves it to another page (the soft layer's) only moves that <div>. She follows at once, in the small
// window and in full-screen: the host hands every window the new value when it is saved.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { HEAD_RHYTHM_LEVELS, headRhythmLevel, type HeadRhythmLevel } from '../../shared/foundation/settings';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '待着时的头': 'Her head when she is by herself',
    '待着时头动得多少': 'How much her head moves',
    '关（和以前一样）': 'Off (as before)',
    '动得少': 'A little',
    '动得适中': 'Medium',
    '动得多': 'A lot',
    '没人理她的时候，隔几秒看一眼别处、歪歪头，再停下来；鼠标停 8 秒算没人理，一动她就看回来。看着鼠标或看着你时只偶尔歪头，眼睛不离开。聊天时不变。':
      'When nobody is with her she glances somewhere, tilts her head a little, then rests; a still cursor for 8 seconds counts as nobody, and she looks back the moment it moves. While she looks at the cursor or at you she only tilts her head now and then, her eyes staying where they are. Nothing changes while you chat.',
  },
  'zh-CN': {},
});

const LABELS: Readonly<Record<HeadRhythmLevel, string>> = Object.freeze({ off: '关（和以前一样）', low: '动得少', mid: '动得适中', high: '动得多' });

export interface HeadRhythmSettingPorts { get(): unknown; set(value: HeadRhythmLevel): void }

export class HeadRhythmSetting {
  private readonly select: HTMLSelectElement;
  constructor(root: HTMLElement, private readonly ports: HeadRhythmSettingPorts) {
    const doc = root.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('待着时的头');
    const field = doc.createElement('label'); field.className = 'field horizontal';
    const title = doc.createElement('span'); title.textContent = uiText('待着时头动得多少');
    this.select = doc.createElement('select'); this.select.id = 'head-rhythm'; this.select.setAttribute('aria-describedby', 'head-rhythm-hint');
    for (const value of HEAD_RHYTHM_LEVELS) {
      const option = doc.createElement('option'); option.value = value; option.textContent = uiText(LABELS[value]);
      this.select.append(option);
    }
    this.select.onchange = () => { const level = headRhythmLevel(this.select.value); if (level) this.ports.set(level); };
    field.append(title, this.select);
    const hint = doc.createElement('p'); hint.id = 'head-rhythm-hint'; hint.className = 'hint';
    hint.textContent = uiText('没人理她的时候，隔几秒看一眼别处、歪歪头，再停下来；鼠标停 8 秒算没人理，一动她就看回来。看着鼠标或看着你时只偶尔歪头，眼睛不离开。聊天时不变。');
    root.replaceChildren(heading, field, hint);
    this.refresh();
  }
  /** The settings changed (a save, another window, the user's own Claude): show what they say now. */
  refresh(): void { this.select.value = headRhythmLevel(this.ports.get()) ?? 'off'; }
}

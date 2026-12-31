// I-307 「实验功能」, under 「还在试用的功能」: only where the host says this run shows the register (the published edition, the edition
// the owner lives with, or a test that asked). One tick per row of the register; the host does the switching through each feature's own write path.
import { EARLY_FEATURES, EARLY_NEEDS, earlyFeature, type EarlyFeaturesView } from '../../shared/foundation/early-features';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';
import { EARLY_LEVELS, levelOf, type EarlyLevel } from '../../shared/foundation/early-levels';
import { experimentalTag } from './experimental-tag';
import { EARLY_BLOCK_ID, earlyRowId } from './early-ids';
import { GREETING_VOICE_KNOBS } from '../../shared/voice';

/** Only where her greeting already goes to a paid voice (the published edition's list is empty): otherwise the sentence says nothing. */
const ALSO: Readonly<Record<string, string>> = GREETING_VOICE_KNOBS.paidVoices.length ? { 'paid-short-lines': '开场白本来就会用 Drama 3 念，不受这一项影响。' } : {};

registerUiMessages({
  en: {
    '实验功能': 'Experimental features',
    '这些是最近做好的实验功能。开着的是已经替你打开的，关着的都可以自己打开；用到你的 {0} 用量或花钱的，那一项写着用在哪。你关掉的以后不会又自己打开。': 'These are recent experimental features. The ones that are on were switched on for you; every one that is off you can turn on yourself, and where one uses your {0} usage or costs money, it says so. What you turn off is not turned on again.',
    '基本能用': 'Works', '有待考究': 'Unproven',
    '做的事和说的一样，还在打磨细节。': 'They do what they say; the details are still being polished.',
    '还有没弄清的地方，每一项下面写着是什么。': 'Something is not settled yet; each one says what.',
    '记着早开功能的文件读不出来，这次一个都没有打开，文件也没有改。': 'The file that records the early features cannot be read, so none was opened this time and the file was left as it is.',
    '{0} 做好的': 'Made {0}',
    '开场白本来就会用 Drama 3 念，不受这一项影响。': 'Her card\'s greeting is already read by Drama 3 here, with or without this.',
    '开关后要重开软件': 'Restart after switching',
    '{0}（开着 {1} / {2}）': '{0} ({1} of {2} on)',
    '会多用你一点额度的': 'Use a little more of your usage',
    '和你之间的小事': 'Little things between you', '动作和身体': 'How she moves', '看哪里、从哪里看她': 'Where she looks, and your view', '心情和懂你': 'Her moods and knowing you', '电话和别的': 'Calls and the rest',
    ...Object.fromEntries(Object.values(EARLY_NEEDS).map(need => [need.zh, need.en])),
    ...Object.fromEntries(EARLY_FEATURES.flatMap(item => [[item.name.zh, item.name.en], [item.notice.zh, item.notice.en]])),
    ...Object.fromEntries(Object.values(EARLY_LEVELS).flatMap(item => item.note ? [[item.note.zh, item.note.en]] : [])),
  },
  'zh-CN': {},
});

/** The list is long: it is read by what a row is about. A row on no list falls under the last one (a test keeps that list empty). */
export const EARLY_GROUPS: readonly { readonly name: string; readonly ids: readonly string[] }[] = [
  { name: '和你之间的小事', ids: ['caught-looking', 'nearly-said', 'secret-signal', 'half-gesture', 'left-with-her', 'said-words', 'asked-plain', 'watch-together', 'forehead', 'falling-asleep', 'window-inertia', 'hair-pinch', 'cheek-peek'] },
  { name: '会多用你一点额度的', ids: ['pause-talk', 'wait-for-answer', 'call-early-think', 'her-alarms', 'her-day', 'hears-settings', 'reminder-by-ear', 'mood-words'] },
  { name: '动作和身体', ids: ['ground-shadow', 'hair-physics', 'motion-style', 'motion-join', 'smile-eyes', 'quiet-content-roll', 'body-acts', 'music-body', 'jelly-follow', 'jelly-soft', 'soft-box', 'soft-press', 'soft-eyes', 'soft-sway', 'model-parts', 'bed-way', 'bed-night', 'mmd-springs'] },
  { name: '看哪里、从哪里看她', ids: ['real-looking', 'camera-unbound'] },
  { name: '心情和懂你', ids: ['mood-show', 'negative-looks', 'hurt', 'wants-you', 'knows-others', 'reads-you'] },
  { name: '电话和别的', ids: ['call-listen', 'read-on', 'own-folder', 'paid-short-lines', 'watch-pace', 'refused-key-said'] },
];

/** One row's small print: what it still waits for, what to notice, and whether a restart is needed (since when: in its tooltip, or the list is mostly dates). */
export function earlyRowHint(row: EarlyFeaturesView['rows'][number]): string {
  const feature = earlyFeature(row.id);
  return [row.on && row.waitsFor ? uiText(EARLY_NEEDS[row.waitsFor].zh) : '', feature ? uiText(feature.notice.zh) : '', row.restart ? uiText('开关后要重开软件') : ''].filter(Boolean).join(' · ');
}

export const EARLY_BLOCKS: readonly { readonly level: EarlyLevel; readonly title: string; readonly meaning: string }[] = [
  { level: 'works', title: '基本能用', meaning: '做的事和说的一样，还在打磨细节。' },
  { level: 'open', title: '有待考究', meaning: '还有没弄清的地方，每一项下面写着是什么。' },
];

export class EarlyFeaturesPanel {
  private readonly block: HTMLElement;
  private busy = false;
  /** The groups you unfolded (a switch draws the page again). All folded at first: one look shows every group there is. */
  private readonly open = new Set<string>();

  constructor(root: HTMLElement, private view: EarlyFeaturesView, private readonly set: (id: string, on: boolean) => Promise<EarlyFeaturesView | undefined>,
    private readonly error: (message: string) => void) {
    this.block = root.ownerDocument.createElement('div');
    this.block.id = EARLY_BLOCK_ID;
    root.append(this.block);
    this.render();
  }

  private render(): void {
    const doc = this.block.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('实验功能');
    const intro = doc.createElement('p'); intro.className = 'hint'; intro.textContent = this.view.broken ? uiText('记着早开功能的文件读不出来，这次一个都没有打开，文件也没有改。')
      : uiText('这些是最近做好的实验功能。开着的是已经替你打开的，关着的都可以自己打开；用到你的 {0} 用量或花钱的，那一项写着用在哪。你关掉的以后不会又自己打开。', ASSISTANT_NAME);
    this.block.replaceChildren(heading, intro);
    for (const block of EARLY_BLOCKS) {
      const mine = this.view.rows.filter(row => earlyFeature(row.id) && levelOf([row.id]) === block.level);
      if (!mine.length) continue;
      const part = doc.createElement('div'); part.className = 'experimental-block';
      const name = doc.createElement('h4'); name.textContent = uiText(block.title);
      const meaning = doc.createElement('p'); meaning.className = 'hint'; meaning.textContent = uiText(block.meaning);
      part.append(name, meaning, ...this.groups(block.level, mine));
      this.block.append(part);
    }
  }

  private groups(level: string, mine: EarlyFeaturesView['rows']): HTMLElement[] {
    const doc = this.block.ownerDocument;
    const listed = new Set(EARLY_GROUPS.flatMap(group => group.ids));
    const out: HTMLElement[] = [];
    for (const group of EARLY_GROUPS) {
      const last = group === EARLY_GROUPS.at(-1);
      const rows = mine.filter(row => group.ids.includes(row.id) || last && !listed.has(row.id));
      if (!rows.length) continue;
      const key = level + ':' + group.name;
      const box = doc.createElement('details'); box.open = this.open.has(key);
      box.ontoggle = () => { if (box.open) this.open.add(key); else this.open.delete(key); };
      const summary = doc.createElement('summary'); summary.textContent = uiText('{0}（开着 {1} / {2}）', uiText(group.name), String(rows.filter(row => row.on).length), String(rows.length));
      box.append(summary, ...rows.map(row => this.row(row)));
      out.push(box);
    }
    return out;
  }

  private row(row: EarlyFeaturesView['rows'][number]): HTMLElement {
    const doc = this.block.ownerDocument;
    const feature = earlyFeature(row.id);
    const label = doc.createElement('label'); label.className = 'toggle-row'; label.title = uiText('{0} 做好的', row.since); label.id = earlyRowId(row.id);
    const copy = doc.createElement('span');
    const title = doc.createElement('strong'); title.textContent = uiText(feature!.name.zh);
    title.append(experimentalTag(doc, [row.id]));
    const hint = doc.createElement('small'); hint.textContent = earlyRowHint(row);
    copy.append(title, hint);
    if (ALSO[row.id]) { const also = doc.createElement('small'); also.textContent = uiText(ALSO[row.id]!); copy.append(also); }
    const level = EARLY_LEVELS[row.id];
    if (level?.note) {
      const unsettled = doc.createElement('small'); unsettled.className = 'experimental-unsettled'; unsettled.textContent = uiText(level.note.zh);
      copy.append(unsettled);
    }
    const input = doc.createElement('input');
    input.type = 'checkbox'; input.setAttribute('role', 'switch'); input.setAttribute('data-early-feature', row.id);
    input.checked = row.on; input.disabled = this.busy;
    input.onchange = () => { void this.change(row.id, input.checked); };
    label.append(copy, input);
    return label;
  }

  private async change(id: string, on: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.render();
    try { this.view = await this.set(id, on) ?? this.view; }
    catch (failure) { this.error(String(failure)); }
    finally { this.busy = false; this.render(); }
  }
}

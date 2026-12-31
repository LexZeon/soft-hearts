// Codex T-1837: the line that says why another voice speaks (VoicePlan.notice) follows the page language on the voice page, as it already does on the
// bell line. Before, the English page showed the Chinese missing-id line in the voice panel.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { planNoticeText } from '../shared/voice/plan-notice';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';

class El {
  id = ''; textContent = ''; className = ''; value = ''; type = ''; placeholder = ''; hidden = false; disabled = false; autocomplete = ''; spellcheck = true;
  maxLength = 0; rows = 0; min = ''; max = ''; step = ''; dataset: Record<string, string> = {}; children: El[] = []; parentElement: El | null = null;
  attributes = new Map<string, string>(); classes = new Set<string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  readonly classList = { add: (name: string) => { this.classes.add(name); }, toggle: (name: string, on?: boolean) => { if (on ?? !this.classes.has(name)) this.classes.add(name); else this.classes.delete(name); }, remove: (name: string) => { this.classes.delete(name); } };
  get firstChild(): El | null { return this.children[0] ?? null; }
  get nextSibling(): El | null { const list = this.parentElement?.children ?? []; return list[list.indexOf(this) + 1] ?? null; }
  append(...kids: El[]) { for (const kid of kids) { kid.remove(); kid.parentElement = this; this.children.push(kid); } }
  replaceChildren(...kids: El[]) { for (const kid of this.children) kid.parentElement = null; this.children = []; this.append(...kids); }
  insertBefore(kid: El, before: El | null) { kid.remove(); kid.parentElement = this; const at = before ? this.children.indexOf(before) : -1; if (at < 0) this.children.push(kid); else this.children.splice(at, 0, kid); }
  remove() { if (!this.parentElement) return; this.parentElement.children = this.parentElement.children.filter(kid => kid !== this); this.parentElement = null; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  removeAttribute(key: string) { this.attributes.delete(key); }
  focus() {}
}
const all = (node: El): El[] => [node, ...node.children.flatMap(all)];
const ZH = '没有填 Drama 3 的声音编号，先用乐器声', EN = 'No Drama 3 voice id is set, so the instrument voice plays';

function panel(t: TestContext, plan: TtsConfig['voicePlan'], extra: Partial<TtsConfig> = {}): El {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), language = currentUiLanguage();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new El() } });
  const container = new El(), config: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', voicePlan: plan, ...extra };
  const controls = new EmotionalVoiceControls(container as never, {
    getConfig: () => structuredClone(config), getContextKey: () => 'c:m', getContextLabel: () => 'c:m',
    async onChange() {}, async onPreview() {}, onStop() {}, onError() {}, onFirstUse() {}, onOpenConsole() {}, onOpenGuide() {},
  } as never);
  t.after(() => { controls.dispose(); setUiLanguage(language); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  return container;
}
const plan = { used: 'instrument', notice: ZH, noticeEn: EN } as unknown as TtsConfig['voicePlan'];

test('planNoticeText: the English line with an English page, the Chinese line otherwise or when no English one exists', () => {
  assert.equal(planNoticeText({ notice: ZH, noticeEn: EN }, 'en'), EN);
  assert.equal(planNoticeText({ notice: ZH, noticeEn: EN }, 'zh-CN'), ZH);
  assert.equal(planNoticeText({ notice: ZH }, 'en'), ZH);
  assert.equal(planNoticeText(undefined, 'en'), '');
});

test('the voice panel says why another voice speaks in the page language (T-1837)', t => {
  setUiLanguage('en');
  const en = panel(t, plan);
  assert.ok(all(en).some(item => item.className === 'hint' && item.textContent === EN), 'English page shows the English line');
  assert.ok(!all(en).some(item => item.textContent === ZH), 'no Chinese line on the English page');
  setUiLanguage('zh-CN');
  const zh = panel(t, plan);
  assert.ok(all(zh).some(item => item.className === 'hint' && item.textContent === ZH));
});

// Trial of 2026-12-21 (row 16): her card names Drama 3 with no key and her instrument stands in. The voice page said "先用全局的朗读声音" while the
// character page said "先用她自己的乐器声读": the same stand-in, two answers. Both pages now name the instrument.
test('the voice panel names her instrument when it is what stands in for an unfilled paid voice (same line as the character page)', t => {
  setUiLanguage('zh-CN');
  const lines = (provider: 'instrument' | 'system') => all(panel(t, undefined, { provider, ownProvider: 'fish', fishApiKey: '' })).map(item => item.textContent);
  assert.ok(lines('instrument').includes('Drama 3 的 Key 还没有填：先用她自己的乐器声读（你可以在「Drama 3 语音」里填）。'), 'her instrument stands in');
  assert.ok(!lines('instrument').some(line => line.includes('全局的朗读声音')), 'not the vaguer global line');
  assert.ok(lines('system').includes('还没有填 Drama 3 的 Key，先用全局的朗读声音。'), 'another global voice keeps the old line');
});

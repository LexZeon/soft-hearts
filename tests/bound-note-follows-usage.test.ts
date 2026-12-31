// Codex T-1907: an open voice page's bound-voice note re-reads when usage, month or limit changes (the usage push, a saved limit), not only on a full redraw.
// The pages and the real fallback are real; the wiring (src/wiring/voice-wiring.ts) says hub.changed() at each of those events and the pages subscribe once.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { boundVoiceReading } from '../shared/voice/bound-voice-in-use';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { BoundVoiceHub } from '../src/voice/bound-voice-hub';
import { boundVoiceNote, budgetBoundVoiceNote } from '../src/foundation/bound-voice-note';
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
const ORIGINAL = 'original.pmx', BOUND = 'bound-voice-one';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const card = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' } };

/** The voice page over the real fallback and the real reading, subscribed to the hub as src/wiring/control-window-wiring.ts does. */
function world(t: TestContext, cap = 1) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), language = currentUiLanguage();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new El() } });
  setUiLanguage('zh-CN');
  let now = new Date(2031, 2, 30), capUsd = cap;
  const fallback = new FishVoiceFallback(() => now), hub = new BoundVoiceHub();
  const tts = () => ({ ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: capUsd, introduced: true, styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: BOUND }] }) as TtsConfig;
  const settings = () => ({ model: { path: ORIGINAL }, tts: tts() }) as VoiceSettings;
  const reading = () => boundVoiceReading(settings(), card, card, ORIGINAL, config => fallback.peek(config)) ?? undefined;
  const container = new El();
  const controls = new EmotionalVoiceControls(container as never, {
    // her card names none: the page box is empty, the binding supplies the voice
    getConfig: () => ({ ...characterTtsConfig(settings(), card, ORIGINAL), fishVoiceId: card.voice.voiceId, fishMonthlyCapUsd: capUsd }),
    getContextKey: () => 'c:m', getContextLabel: () => 'c:m', getBoundVoice: reading, getFishBudget: () => fallback.view(),
    async onChange() {}, async onPreview() {}, onStop() {}, onError() {}, onFirstUse() {}, onOpenConsole() {}, onOpenGuide() {},
  } as never);
  hub.subscribe(() => controls.refreshBudget());
  t.after(() => { controls.dispose(); setUiLanguage(language); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const push = (spentMicroUsd: number, at: Date = now) => { now = at; fallback.update({ month: fishMonthKey(at), bytes: 100, spentMicroUsd }); hub.changed(); };
  const note = () => all(container).find(item => item.className.includes('bound-voice-note'))!;
  return { push, note, setCap: (value: number) => { capUsd = value; hub.changed(); }, hub, controls };
}

test('T-1907: the note follows a usage push that crosses the limit, and goes back when a new month starts', t => {
  const w = world(t);
  w.push(999_999);
  assert.equal(w.note().textContent, boundVoiceNote(BOUND), 'under the limit: the bound voice reads');
  w.push(1_000_000);
  assert.equal(w.note().textContent, budgetBoundVoiceNote(BOUND), 'a push that uses the month up moves the note at once');
  w.push(0, new Date(2031, 3, 2)); // a new month, nothing spent yet
  assert.equal(w.note().textContent, boundVoiceNote(BOUND), 'the zero push of the new month moves it back');
});

test('T-1907: a changed limit moves the note', t => {
  const w = world(t);
  w.push(1_000_000);
  assert.equal(w.note().textContent, budgetBoundVoiceNote(BOUND));
  w.setCap(2);
  assert.equal(w.note().textContent, boundVoiceNote(BOUND));
  w.setCap(1);
  assert.equal(w.note().textContent, budgetBoundVoiceNote(BOUND));
});

test('the hub tells every page once, lets one be taken away, and a page that throws does not stop the rest', () => {
  const hub = new BoundVoiceHub(), seen: string[] = [];
  hub.subscribe(() => { throw new Error('page is gone'); });
  const off = hub.subscribe(() => seen.push('a'));
  hub.subscribe(() => seen.push('b'));
  hub.changed();
  off();
  hub.changed();
  assert.deepEqual(seen, ['a', 'b', 'b']);
});

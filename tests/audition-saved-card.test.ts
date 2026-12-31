// Codex T-1697 and T-1703 (the bridge, read only): the voice panel's audition saves settings and her card, then plays. The card write used to run
// after the save's reply, so a cleared Drama 3 voice id could still reach the host (the card's old id comes first), and the label could name
// another voice than the press played. Now the save waits for the card write and fails with it, the window reads the cards before it chooses, and
// the label resolves the card as the save will leave it.
// c605 / T-1720 (section 3): a card write that fails no longer fails the save: the card OWES the voice (kept by the host, handed to the window with the cards), the label
// names the card as it will be once paid, the audition refuses while the debt is open, and the reason is the panel's one message. The world below is the real chain with in-memory stores; `legacy` is the old behaviour.
// Codex T-1773/T-1775 (2026-12-20): the debt is the settings' own voice choice record (AppSettings.cardVoiceChoices), planned before the settings are written and
// paid after (electron/settings/card-voice-follow.ts); the in-memory card counts its voice revision and the choice it dealt with, as the card store does.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { applyVoiceDraft, landVoicePick, pickLeftBehind, playFromSavedCards, providerAfterSave, refuseWhileOwed, saveVoicePanel, voicePick } from '../src/voice/audition-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { followedVoice } from '../shared/voice/character-voice-settle';
import { CARD_VOICE_OWED_MESSAGE, cardWithOwed, owedOf, type VoiceOwed } from '../shared/voice/card-voice-owed';
import { identicalCharacterVoice, type CharacterVoice } from '../shared/foundation/character-voice';
import type { CardVoiceChoices } from '../shared/foundation/card-voice-choice';
import { SaveWrites } from '../electron/settings/save-steps';
import { CardVoiceFollow, type CardWrite } from '../electron/settings/card-voice-follow';

class ElementMock {
  id = ''; textContent = ''; className = ''; value = ''; type = ''; placeholder = ''; hidden = false; disabled = false;
  autocomplete = ''; spellcheck = true; maxLength = 0; rows = 0; min = ''; max = ''; step = ''; dataset: Record<string, string> = {};
  children: ElementMock[] = []; attributes = new Map<string, string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  append(...children: ElementMock[]) { this.children.push(...children); }
  replaceChildren(...children: ElementMock[]) { this.children = children; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  focus() {}
}
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
function gate() { let release!: () => void, fail!: (error: Error) => void; const promise = new Promise<void>((resolve, reject) => { release = resolve; fail = reject; }); return { promise, release, fail }; }
const CONTEXT = { characterId: 'c', modelPath: 'm.pmx' };
const key = 'sk-test';

interface Options { legacy?: boolean; leavesPick?: boolean; startRate?: number; startCard?: CharacterVoice; startId?: string; holdBroadcast?: boolean; changeCannotRead?: boolean }
type Gate = ReturnType<typeof gate>;

function world(t: TestContext, options: Omit<Options, 'hostCard'> & { cardWrite?: Gate } = {}) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementMock() } });
  const startId = options.startId ?? 'old-id';
  const base: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: key, introduced: true, fishVoiceId: startId };
  let hostSettings = { model: { path: CONTEXT.modelPath }, tts: applyVoiceDraft(base, { ...base, fishVoiceId: startId, ...(options.startRate ? { rate: options.startRate } : {}) }, CONTEXT) } as { model: { path: string }; tts: TtsConfig; cardVoiceChoices?: CardVoiceChoices };
  let hostCard: { id: string; voice: CharacterVoice; voiceRev?: number; voiceSettled?: number } = { id: 'c', voice: options.startCard ?? { provider: 'fish', voiceId: startId } };
  let windowSettings = structuredClone(hostSettings), windowCard = structuredClone(hostCard);
  const fallback = new FishVoiceFallback();
  const played: { windowProvider: string; hostProvider: string; hostVoiceId: string | undefined }[] = [], errors: string[] = [], persisted: string[] = [], landed: CharacterVoice[] = [];
  let cardGate: Gate | undefined = options.cardWrite;
  const follow = new CardVoiceFollow();
  const owedNow = () => owedOf(hostSettings.cardVoiceChoices, [hostCard]);
  let windowOwed: VoiceOwed[] = [];
  const windowView = () => ({ cards: [windowCard], activeId: 'c', voiceOwed: windowOwed });
  const readCards = () => { windowCard = structuredClone(hostCard); windowOwed = owedNow(); };
  // the host: the save steps in their real order (electron/settings/save-steps.ts), the card step as electron/wiring/cards-ready-wiring.ts runs it
  const writes = new SaveWrites();
  const hostSave = async (next: typeof hostSettings) => {
    writes.begin();
    // what the host's validation does first: the choice record is the stored one, never the window's (electron/settings/validation.ts)
    next = { ...structuredClone(next), cardVoiceChoices: structuredClone(hostSettings.cardVoiceChoices) };
    // the card store's write (CharacterCardStore.setVoices: `only`, the revision, the mark), slowed by the gate
    const write: CardWrite = async (id, change) => {
      await cardGate?.promise;
      if (change.only !== undefined && !identicalCharacterVoice(hostCard.voice, change.only ?? undefined)) return hostCard;
      const voice = change.voice ?? hostCard.voice, rev = (hostCard.voiceRev ?? 0) + (identicalCharacterVoice(hostCard.voice, voice) ? 0 : 1);
      hostCard = { ...hostCard, voice, voiceRev: rev, voiceSettled: Math.max(hostCard.voiceSettled ?? 0, change.settled) };
      if (!options.holdBroadcast) windowCard = structuredClone(hostCard);
      return hostCard;
    };
    if (options.legacy) { const voice = followedVoice(hostSettings, next, hostCard); if (voice) void write('c', { voice, settled: 0 }).catch(() => {}); } // the old fire-and-forget
    else {
      // the card step before the write, the card write after it (electron/settings/card-voice-owed-host.ts followVoiceSave)
      const choice = follow.plan(hostSettings, next, hostCard, [hostCard], followedVoice);
      if (choice) writes.after(async () => { if (await follow.pay(choice, hostCard, write, () => {}) !== 'none' && !options.holdBroadcast) readCards(); });
    }
    hostSettings = structuredClone(next); persisted.push(String(next.tts.styleBindings?.[0]?.fishVoiceId ?? ''));
    await writes.settle();
    return hostSettings;
  };
  const panelConfig = (): TtsConfig => ({ ...windowSettings.tts, provider: windowSettings.tts.provider, fishVoiceId: windowCard.voice.provider === 'fish' ? windowCard.voice.voiceId : '', rate: windowCard.voice.rate ?? windowSettings.tts.styleBindings?.[0]?.rate ?? 1 });
  const controls = new EmotionalVoiceControls(new ElementMock() as unknown as HTMLElement, {
    getConfig: panelConfig,
    getOwnCardVoice: () => cardWithOwed(windowCard, windowOwed).voice,
    getAuditionProvider: draft => providerAfterSave({ settings: windowSettings, draft, ...(options.leavesPick ? {} : { shown: panelConfig() }), context: CONTEXT, card: cardWithOwed(windowCard, windowOwed), fallback: value => fallback.peek(value) }),
    getContextKey: () => 'c:', getContextLabel: () => 'c',
    onChange: draft => saveVoicePanel(draft, { tts: windowSettings.tts, shown: panelConfig(), context: CONTEXT,
      save: async () => { windowSettings = { ...windowSettings, tts: applyVoiceDraft(windowSettings.tts, draft, CONTEXT) }; await hostSave(structuredClone(windowSettings)); },
      readCards: async () => { if (!options.legacy && !options.changeCannotRead) readCards(); }, // the window reads the cards after a save (src/wiring/control-window-wiring.ts)
      refuse: () => refuseWhileOwed(windowView(), message => message),
      card: () => options.leavesPick ? null : windowCard,
      // the card page's own write (electron/cards/character-voice-save.ts), then the window's cards
      write: async (_id, voice) => { landed.push(voice); hostCard = { ...hostCard, voice, voiceRev: (hostCard.voiceRev ?? 0) + 1 }; readCards(); } }),
    onPreview: async () => {},
    onCharacterPreview: () => playFromSavedCards(async () => { if (!options.legacy) readCards(); }, async () => {
      played.push({ windowProvider: characterTtsConfig(windowSettings, windowCard, CONTEXT.modelPath).provider,
        hostProvider: characterTtsConfig(hostSettings, hostCard, CONTEXT.modelPath).provider, hostVoiceId: characterTtsConfig(hostSettings, hostCard, CONTEXT.modelPath).fishVoiceId });
    }, () => refuseWhileOwed(windowView(), message => message)),
    onStop() {}, onError(message) { errors.push(message); },
  });
  t.after(() => { controls.dispose(); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const root = (controls as unknown as { container: ElementMock }).container;
  const byId = (id: string): ElementMock => { const find = (node: ElementMock): ElementMock | undefined => node.id === id ? node : node.children.map(find).find(Boolean); const found = find(root); assert.ok(found, id); return found; };
  const type = (id: string, value: string) => { const input = byId(id); input.value = value; input.oninput?.(); };
  return { byId, type, played, errors, persisted, landed, button: () => byId('tts-preview').textContent, press: async () => { byId('tts-preview').onclick?.(); await flush(); },
    setCardGate: (next?: Gate) => { cardGate = next; }, host: () => ({ settings: hostSettings, card: hostCard }), kept: owedNow };
}

test('the old behaviour is a real bug in this world: the cleared id still reaches the host while the card write is late', async t => {
  const card = gate(), w = world(t, { legacy: true, cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  assert.deepEqual(w.played.map(p => p.hostVoiceId), ['old-id'], 'the host chose the card\'s old id');
  card.release(); await flush();
});

test('a cleared voice id: the label says what the save will apply, and the press plays that', async t => {
  const w = world(t);
  assert.equal(w.button(), '保存并试听 Drama 3');
  w.type('tts-fish-voice', '');
  assert.equal(w.button(), '保存并试听乐器声', 'the save clears her card\'s id too, so Drama 3 has no voice to read with');
  await w.press();
  assert.deepEqual(w.played, [{ windowProvider: 'instrument', hostProvider: 'instrument', hostVoiceId: '' }]);
  assert.equal(w.button(), '保存并试听乐器声');
  assert.deepEqual(w.errors, []);
});

test('a late card write: the audition does not start until the card is written, then plays from the saved card', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  assert.deepEqual(w.played, [], 'nothing played while the card is still being written');
  assert.deepEqual(w.persisted, [''], 'the settings were already written');
  card.release(); await flush();
  assert.deepEqual(w.played, [{ windowProvider: 'instrument', hostProvider: 'instrument', hostVoiceId: '' }]);
});

test('a rejected card write: the audition does not play and the failure shows', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  card.fail(new Error('disk full')); await flush();
  assert.deepEqual(w.played, []);
  assert.equal(w.errors.length, 1, 'one message');
  assert.ok(w.errors[0]!.includes(CARD_VOICE_OWED_MESSAGE), 'the reason itself, not a generic line');
  assert.equal(w.host().card.voice.voiceId, 'old-id', 'the card kept her old voice');
  assert.deepEqual(w.kept().map(owed => [owed.id, owed.voice.voiceId]), [['c', '']], 'the debt is kept');
});

test('a card push that never reaches the window: the window reads the cards itself before it chooses', async t => {
  const w = world(t, { holdBroadcast: true, changeCannotRead: true });
  w.type('tts-fish-voice', '');
  await w.press();
  assert.deepEqual(w.played, [{ windowProvider: 'instrument', hostProvider: 'instrument', hostVoiceId: '' }]);
});

test('a changed id: the label names Drama 3 before and after, and the new id is what plays', async t => {
  const w = world(t);
  w.type('tts-fish-voice', 'new-id');
  assert.equal(w.button(), '保存并试听 Drama 3');
  await w.press();
  assert.deepEqual(w.played, [{ windowProvider: 'fish', hostProvider: 'fish', hostVoiceId: 'new-id' }]);
  assert.equal(w.button(), '保存并试听 Drama 3');
});

test('an id added to a Drama 3 card that had none: the label does not flip to the system voice after the save', async t => {
  const w = world(t, { startCard: { provider: 'fish', voiceId: '' }, startId: '' });
  w.type('tts-fish-voice', 'fresh-id');
  assert.equal(w.button(), '保存并试听 Drama 3');
  await w.press();
  assert.equal(w.button(), '保存并试听 Drama 3', 'after the save the form, the card and the label agree');
  assert.deepEqual(w.played, [{ windowProvider: 'fish', hostProvider: 'fish', hostVoiceId: 'fresh-id' }]);
});

test('after a rejected card write the next press writes the card (the settings already hold the cleared id) and then plays from it', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  card.fail(new Error('disk full')); await flush();
  assert.deepEqual(w.played, []);
  w.setCardGate(undefined);
  await w.press();
  assert.deepEqual(w.played, [{ windowProvider: 'instrument', hostProvider: 'instrument', hostVoiceId: '' }]);
  assert.equal(w.host().card.voice.voiceId, '', 'the card no longer holds the old id');
});

// c605 3.1 / T-1720 group 4 (ported with neutral names): between the failed write and the retry press, the label names what the press plays.
test('after a rejected card write, the label before the retry press names the voice the retry plays', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  card.fail(new Error('disk full')); await flush();
  w.setCardGate(undefined);
  const label = w.button();
  assert.equal(label, '保存并试听乐器声', 'the card owes the cleared voice, so Drama 3 is not what the press plays');
  await w.press();
  assert.equal(w.played.length, 1);
  assert.equal(w.played[0]!.hostProvider, 'instrument');
  assert.equal(w.errors.length, 1, 'only the first failure was reported');
  assert.deepEqual(w.kept(), [], 'paid');
});

test('a card write that keeps failing: every press is refused with the same reason and nothing plays', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  card.fail(new Error('disk full')); await flush();
  const again = gate(); w.setCardGate(again);
  await w.press();
  again.fail(new Error('still full')); await flush();
  assert.deepEqual(w.played, []);
  assert.equal(w.errors.length, 2);
  assert.ok(w.errors.every(message => message.includes(CARD_VOICE_OWED_MESSAGE) && !message.includes('原因见提示')));
  assert.equal(w.kept().length, 1, 'still one debt');
});

test('after a restart the debt is still there: it is the settings\' own record of the choice, read back with them', async t => {
  const card = gate(), w = world(t, { cardWrite: card });
  w.type('tts-fish-voice', '');
  await w.press();
  card.fail(new Error('disk full')); await flush();
  assert.equal(w.kept().length, 1);
  const saved = JSON.parse(JSON.stringify(w.host().settings)) as { cardVoiceChoices?: CardVoiceChoices };
  assert.deepEqual(owedOf(saved.cardVoiceChoices, [w.host().card]).map(owed => owed.voice.voiceId), [''], 'what the settings file holds still names the cleared id');
});

// ---- 2026-12-26: a choice equal to what her model's OLD binding still names (her voice was changed on the character page since). ----

const STALE = { startCard: { provider: 'fish', voiceId: 'card-id', description: 'soft', rate: 1.2 } as CharacterVoice, startId: 'stale-id', startRate: 0.8 };

test('without the last step the choice is lost: the panel says saved, her card keeps the other voice', async t => {
  const w = world(t, { ...STALE, leavesPick: true });
  assert.equal(w.byId('tts-fish-voice').value, 'card-id', 'the form shows what her card holds');
  w.type('tts-fish-voice', 'stale-id');
  await w.press();
  assert.deepEqual(w.errors, []);
  assert.equal(w.host().card.voice.voiceId, 'card-id');
  assert.equal(w.played[0]!.hostVoiceId, 'card-id', 'and the sample was the old voice');
});

test('a voice id equal to the old binding lands on her card, everything else about her voice stays', async t => {
  const w = world(t, STALE);
  w.type('tts-fish-voice', 'stale-id');
  await w.press();
  assert.deepEqual(w.host().card.voice, { provider: 'fish', voiceId: 'stale-id', description: 'soft', rate: 1.2 });
  assert.equal(w.played[0]!.hostVoiceId, 'stale-id');
  assert.deepEqual(w.errors, []);
  await w.press();
  assert.equal(w.landed.length, 1, 'once');
});

test('the id cleared while the old binding names none: the label says what plays, and her card is cleared', async t => {
  const w = world(t, { startCard: { provider: 'fish', voiceId: 'card-id' }, startId: '' });
  w.type('tts-fish-voice', '');
  assert.equal(w.button(), '保存并试听乐器声');
  await w.press();
  assert.equal(w.host().card.voice.voiceId, '');
  assert.deepEqual(w.played, [{ windowProvider: 'instrument', hostProvider: 'instrument', hostVoiceId: '' }]);
});

test('a save that did not touch the voice, and an ordinary new id, write nothing of their own', async t => {
  const w = world(t, STALE);
  await w.press();
  assert.equal(w.host().card.voice.voiceId, 'card-id', 'an old binding never takes her voice by itself');
  w.type('tts-fish-voice', 'new-id');
  await w.press();
  assert.equal(w.host().card.voice.voiceId, 'new-id');
  assert.deepEqual(w.landed, [], 'the host\'s own save did it');
});

test('which choice counts as left behind', () => {
  const tts = applyVoiceDraft(undefined, { ...DEFAULT_TTS_CONFIG, voice: 'old', fishVoiceId: 'old-f', rate: 0.8 }, CONTEXT), form = { ...tts, voice: 'mine', fishVoiceId: 'mine-f', rate: 1.2 };
  const left = (card: CharacterVoice | undefined, draft: Partial<TtsConfig>, context = CONTEXT) => pickLeftBehind(voicePick(tts, { ...form, ...draft }, form, context), card);
  const bailian: CharacterVoice = { provider: 'bailian', voiceId: 'mine', rate: 1.2 }, fish: CharacterVoice = { provider: 'fish', voiceId: 'mine-f', rate: 1.2 };
  assert.equal(left(bailian, { voice: 'old' })?.voiceId, 'old');
  assert.deepEqual(left(fish, { rate: 0.8 }), { ...fish, rate: 0.8 });
  assert.equal(left(bailian, {}), null, 'not touched');
  assert.equal(left(bailian, { fishVoiceId: 'old-f' }), null, 'another provider\'s field');
  assert.equal(left(bailian, { voice: 'third' }), null, 'the host moves that one');
  assert.equal(left({ ...bailian, voiceId: 'old' }, { voice: 'old' }), null, 'already hers');
  assert.equal(left({ provider: 'system', voiceId: '' }, { voice: 'old' }), null, 'a free voice of her own is not touched');
  assert.equal(left(undefined, { voice: 'old' }), null);
  assert.equal(left(bailian, { voice: 'old' }, { characterId: 'c', modelPath: '' }), null, 'no model, no binding');
});

test('the card is another character\'s by the time the save ends: nothing is written', async () => {
  const written: string[] = [], pick = voicePick(applyVoiceDraft(undefined, { ...DEFAULT_TTS_CONFIG, voice: 'old' }, CONTEXT), { ...DEFAULT_TTS_CONFIG, voice: 'old' } as TtsConfig, { ...DEFAULT_TTS_CONFIG, voice: 'mine' } as TtsConfig, CONTEXT);
  const write = async (id: string) => { written.push(id); };
  await landVoicePick(pick, { id: 'other', voice: { provider: 'bailian', voiceId: 'mine' } }, write);
  await landVoicePick(pick, null, write);
  assert.deepEqual(written, []);
  await landVoicePick(pick, { id: 'c', voice: { provider: 'bailian', voiceId: 'mine' } }, write);
  assert.deepEqual(written, ['c']);
});

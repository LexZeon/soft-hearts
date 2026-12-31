// The rule and its parts, one at a time (the whole chain on real files is tests/card-voice-choice-cases.test.ts): which settings voice choice her card
// still owes (shared/voice/card-voice-owed.ts), the follower's plan and payment (electron/settings/card-voice-follow.ts), the save's order
// (SaveWrites.after), the old debt file, what the windows do with the debt (label, refusal) and how the control window tells a choice set aside
// (src/cards/card-voice-set-aside.ts). DeepSeek c605 section 3, Codex T-1720, T-1749, T-1752, T-1770, T-1771, T-1773, T-1775.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { followedVoice } from '../shared/voice/character-voice-settle';
import { activeCardOwed, cardWithOwed, choiceStanding, holdingOwed, newChoice, nextChoiceSeq, owedOf, pendingChoices, setAsideOf, type VoiceOwed } from '../shared/voice/card-voice-owed';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import type { CardVoiceChoice, CardVoiceChoices } from '../shared/foundation/card-voice-choice';
import { cleanCardVoiceChoices } from '../shared/foundation/card-voice-choice';
import type { CharacterCardState } from '../shared/foundation/character-card';
import { applyVoiceDraft, providerAfterSave, refuseWhileOwed } from '../src/voice/audition-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { SaveWrites } from '../electron/settings/save-steps';
import { CardVoiceFollow, type CardWrite } from '../electron/settings/card-voice-follow';
import { legacyOwedFromFile, legacyOwedStore, OWED_FILE } from '../electron/settings/card-voice-owed-host';
import { applyVoices } from '../electron/cards/voices-apply';
import { withVoiceRevisions } from '../electron/cards/voice-revision';
import { pageReadable, SetAsideNotices, setAsideText } from '../src/cards/card-voice-set-aside';

const CONTEXT = { characterId: 'c', modelPath: 'm.pmx' };
const base = { ...DEFAULT_TTS_CONFIG, provider: 'fish' as const, fishApiKey: 'k', introduced: true, fishVoiceId: 'old-id' };
type Host = { model: { path: string }; tts: typeof base; cardVoiceChoices?: CardVoiceChoices };
const withId = (id: string, model = 'm.pmx'): Host => ({ model: { path: model }, tts: applyVoiceDraft(base, { ...base, fishVoiceId: id }, { ...CONTEXT, modelPath: model }) as typeof base });
const v = (id: string): CharacterVoice => ({ provider: 'fish', voiceId: id });
const OLD = v('old-id');
const choice = (over: Partial<CardVoiceChoice> = {}): CardVoiceChoice => ({ seq: 1, voice: v('b'), cardWas: v('a'), cardRev: 2, ...over });

// --- the rule ----------------------------------------------------------------------------------------------------------------------------------------

test('where a choice stands: settled, owed, held, set aside', () => {
  assert.equal(choiceStanding(undefined, { id: 'c', voice: v('a') }), 'none');
  assert.equal(choiceStanding(choice(), undefined), 'none', 'her card is gone');
  assert.equal(choiceStanding(choice(), { id: 'c', voice: v('a'), voiceRev: 2 }), 'owed');
  assert.equal(choiceStanding(choice(), { id: 'c', voice: v('a'), voiceRev: 2, voiceSettled: 1 }), 'settled', 'the card dealt with it (taken up, overruled on the card, or told)');
  assert.equal(choiceStanding(choice(), { id: 'c', voice: v('a'), voiceRev: 4 }), 'set-aside', 'written since, back to the same voice (T-1752)');
  assert.equal(choiceStanding(choice(), { id: 'c', voice: v('z'), voiceRev: 3 }), 'set-aside', 'changed since by something else');
  assert.equal(choiceStanding(choice(), { id: 'c', voice: v('b'), voiceRev: 3 }), 'held', 'it already sounds like the choice: only the mark is written');
  assert.equal(choiceStanding(choice({ cardWas: null, cardRev: 0 }), { id: 'c' }), 'owed', 'a card without a voice yet');
});

test('a new choice is numbered above everything the settings and the card have seen, and made over the card as it is', () => {
  assert.equal(nextChoiceSeq(undefined, { id: 'c' }), 1);
  assert.equal(nextChoiceSeq(choice({ seq: 4 }), { id: 'c', voiceSettled: 2 }), 5);
  assert.equal(nextChoiceSeq(undefined, { id: 'c', voiceSettled: 7 }), 8, 'the settings forgot an older one: the card still remembers its number');
  assert.deepEqual(newChoice(choice({ seq: 3 }), { id: 'c', voice: v('a'), voiceRev: 6, voiceSettled: 1 }, v('n')), { seq: 4, voice: v('n'), cardWas: v('a'), cardRev: 6 });
});

test('what the settings keep, what the windows get, what is told', () => {
  const choices: CardVoiceChoices = { c: choice(), d: choice({ voice: v('x'), cardRev: 0 }), e: choice(), gone: choice() };
  const cards = [{ id: 'c', voice: v('a'), voiceRev: 2 }, { id: 'd', voice: v('q'), voiceRev: 5 }, { id: 'e', voice: v('a'), voiceRev: 2, voiceSettled: 1 }];
  assert.deepEqual(Object.keys(pendingChoices(choices, cards)).sort(), ['c', 'd'], 'settled ones and gone cards are dropped');
  assert.deepEqual(owedOf(choices, cards), [{ id: 'c', voice: v('b'), cardWas: v('a'), cardRev: 2 }]);
  assert.deepEqual(setAsideOf(choices, cards), [{ key: 'd#1', id: 'd', reason: 'card-changed' }]);
  assert.deepEqual(setAsideOf(choices, cards, new Set(['d#1'])), [], 'told this run');
});

test('the stored record is read whole or not at all', () => {
  assert.equal(cleanCardVoiceChoices(undefined), undefined);
  assert.equal(cleanCardVoiceChoices([choice()]), undefined);
  assert.deepEqual(cleanCardVoiceChoices({ c: choice(), d: { ...choice(), seq: 0 }, e: { ...choice(), voice: { provider: 'nope' } }, f: { ...choice(), cardWas: 'junk' }, g: { ...choice(), cardRev: -1 } }), { c: choice() });
  assert.deepEqual(cleanCardVoiceChoices({ c: { ...choice(), cardWas: null } }), { c: { ...choice(), cardWas: null } });
});

// --- the card store's part ---------------------------------------------------------------------------------------------------------------------------

test('a card write marks the choice it dealt with in the same write; a card the write must leave alone is not marked either', () => {
  const cards = [{ id: 'c', voice: v('a') }, { id: 'd', voice: v('z') }];
  const both = applyVoices(cards, new Map([['c', v('b')]]), new Map([['c', v('a')]]), new Map([['c', 3]]));
  assert.deepEqual(both.cards[0], { id: 'c', voice: v('b'), voiceSettled: 3 });
  assert.deepEqual([both.changed, both.applied], [true, 1]);
  const markOnly = applyVoices(cards, new Map(), undefined, new Map([['c', 2]]));
  assert.deepEqual([markOnly.cards[0], markOnly.changed, markOnly.applied], [{ id: 'c', voice: v('a'), voiceSettled: 2 }, true, 0], 'a mark alone is a write, not a voice written');
  const moved = applyVoices(cards, new Map([['d', v('b')]]), new Map([['d', v('a')]]), new Map([['d', 3]]));
  assert.deepEqual([moved.cards[1], moved.changed], [{ id: 'd', voice: v('z') }, false]);
  assert.equal(applyVoices([{ id: 'c', voice: v('a'), voiceSettled: 5 }], new Map(), undefined, new Map([['c', 4]])).changed, false, 'never lowered');
  assert.deepEqual(withVoiceRevisions([{ id: 'c', voice: v('a'), voiceRev: 2, voiceSettled: 5 }], [{ id: 'c', voice: v('a') }]), [{ id: 'c', voice: v('a'), voiceRev: 2, voiceSettled: 5 }], 'a rebuilt card keeps both');
});

// --- the follower --------------------------------------------------------------------------------------------------------------------------------------

/** An in-memory card behind the card store's write, as CharacterCardStore.setVoices does it. */
function memoryCard(start: { voice?: CharacterVoice; voiceRev?: number; voiceSettled?: number } = { voice: OLD }) {
  let card = { id: 'c', ...start }, failing = false;
  const write: CardWrite = async (_id, change) => {
    if (failing) throw new Error('card disk full');
    if (change.only !== undefined && JSON.stringify(card.voice ?? null) !== JSON.stringify(change.only)) return;
    const voice = change.voice ?? card.voice, rev = (card.voiceRev ?? 0) + (JSON.stringify(voice) === JSON.stringify(card.voice) ? 0 : 1);
    card = { ...card, voice, voiceRev: rev, voiceSettled: Math.max(card.voiceSettled ?? 0, change.settled) };
  };
  return { write, card: () => card, set: (next: typeof card) => { card = next; }, fail: (value: boolean) => { failing = value; } };
}
/** The host's save: the record goes into `next` before the settings are written, the card is written after (followVoiceSave). */
async function save(follow: CardVoiceFollow, mem: ReturnType<typeof memoryCard>, previous: Host, value: Host, log: string[] = []): Promise<Host> {
  const next: Host = { ...structuredClone(value), ...(previous.cardVoiceChoices ? { cardVoiceChoices: structuredClone(previous.cardVoiceChoices) } : {}) };
  const writes = new SaveWrites(); writes.begin();
  const planned = follow.plan(previous, next, mem.card(), [mem.card()], followedVoice);
  if (planned) writes.after(async () => { log.push('card'); await follow.pay(planned, mem.card(), mem.write, () => log.push('warn')); });
  log.push('settings');
  await writes.settle();
  return next;
}

test('a choice is planned into the settings before they are written; the card is written after, and its failure fails nothing', async () => {
  const follow = new CardVoiceFollow(), mem = memoryCard(), log: string[] = [];
  mem.fail(true);
  const settings = await save(follow, mem, withId('old-id'), withId('new-id'), log);
  assert.deepEqual(log, ['settings', 'card', 'warn']);
  assert.deepEqual(settings.cardVoiceChoices, { c: { seq: 1, voice: v('new-id'), cardWas: OLD, cardRev: 0 } });
  mem.fail(false);
  const later = await save(follow, mem, settings, { ...settings, tts: settings.tts }, log);
  assert.equal(mem.card().voice?.voiceId, 'new-id', 'an unrelated save writes what she owes');
  assert.equal(mem.card().voiceSettled, 1);
  const after = await save(follow, mem, later, later);
  assert.equal(after.cardVoiceChoices, undefined, 'dealt with: the next save forgets it');
});

test('a choice back to the voice her card has now, made while another is owed, is the latest choice (the card is asked as it will be once paid)', async () => {
  const follow = new CardVoiceFollow(), mem = memoryCard();
  mem.fail(true);
  let settings = await save(follow, mem, withId('old-id'), withId('new-id'));
  settings = await save(follow, mem, settings, withId('old-id'));
  assert.deepEqual(settings.cardVoiceChoices?.c, { seq: 2, voice: OLD, cardWas: OLD, cardRev: 0 });
  mem.fail(false);
  await save(follow, mem, settings, settings);
  assert.deepEqual([mem.card().voice, mem.card().voiceRev, mem.card().voiceSettled], [OLD, 0, 2], 'held: only the mark');
});

test('a payment is written only while the card is still what the choice was made over, asked inside the card write', async () => {
  const follow = new CardVoiceFollow(), mem = memoryCard({ voice: v('a'), voiceRev: 2 });
  const stale = { id: 'c', voice: v('a'), voiceRev: 2 };
  mem.set({ id: 'c', voice: v('z'), voiceRev: 3 }); // changed between the look and the write
  assert.equal(await follow.pay(choice(), stale, mem.write, () => {}), 'written');
  assert.equal(mem.card().voice?.voiceId, 'z', 'the write itself refuses a card that moved (only)');
  assert.equal(await follow.pay(choice(), mem.card(), mem.write, () => {}), 'none', 'and the follower sees it is set aside');
  mem.set({ id: 'c', voice: v('b'), voiceRev: 4 }); // something else gave her B since: the choice is held, and only its mark is written
  assert.equal(await follow.pay(choice(), mem.card(), mem.write, () => {}), 'written');
  assert.deepEqual([mem.card().voice, mem.card().voiceRev, mem.card().voiceSettled], [v('b'), 4, 1], 'marked dealt with, though the card no longer holds what the choice was made over');
});

test('the old debt file: any old shape is read as card and voice only; shown records are taken out, the file goes with the last', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'owed-legacy-'));
  try {
    const store = legacyOwedStore(directory);
    assert.deepEqual(await store.read(), [], 'no file: nothing');
    assert.deepEqual(legacyOwedFromFile('{not json'), []);
    assert.deepEqual(legacyOwedFromFile(JSON.stringify({ owed: [{ id: 'c', voice: { provider: 'nope' } }, { id: '', voice: v('b') }, { id: 'd', voice: v('b'), cardWas: v('a'), cardRev: 3, settingsWas: 'x' }] })), [{ id: 'd', voice: v('b') }]);
    await writeFile(path.join(directory, OWED_FILE), JSON.stringify({ version: 1, owed: [{ id: 'c', voice: v('b'), cardWas: v('a') }, { id: 'd', voice: v('x'), cardWas: null }] }));
    const follow = new CardVoiceFollow(store);
    const cards = [{ id: 'c', voice: v('a') }, { id: 'd', voice: v('y') }];
    await follow.loadLegacy(cards);
    const offered = follow.forWindows(undefined, cards).voiceSetAside;
    assert.deepEqual(offered.map(item => [item.key, item.reason]), [['legacy#c', 'unknown'], ['legacy#d', 'unknown']]);
    await follow.shown(['legacy#c'], undefined, cards, async () => {});
    assert.deepEqual(legacyOwedFromFile(await readFile(path.join(directory, OWED_FILE), 'utf8')).map(item => item.id), ['d']);
    await follow.shown(['legacy#d'], undefined, cards, async () => {});
    await assert.rejects(readFile(path.join(directory, OWED_FILE), 'utf8'), /ENOENT/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('SaveWrites.after: started only by settle, so never when the settings write failed first', async () => {
  const writes = new SaveWrites(), log: string[] = [];
  writes.begin(); writes.after(async () => { log.push('late'); });
  log.push('persist failed');
  writes.begin(); // the next save
  await writes.settle();
  assert.deepEqual(log, ['persist failed'], 'the failed save\'s card write never ran');
  writes.after(async () => { log.push('card'); });
  await writes.settle();
  assert.deepEqual(log, ['persist failed', 'card']);
});

// --- the windows -------------------------------------------------------------------------------------------------------------------------------------

test('the label names the card as it will be once the debt is paid', () => {
  const fallback = new FishVoiceFallback(), settings = withId('');
  const owed: VoiceOwed = { id: 'c', voice: { provider: 'fish', voiceId: '' }, cardWas: OLD };
  const state = { cards: [{ id: 'c', voice: OLD }], activeId: 'c', voiceOwed: [owed] };
  const card = cardWithOwed(state.cards[0]!, state.voiceOwed);
  assert.equal(card.voice?.voiceId, '');
  assert.equal(providerAfterSave({ settings, draft: { ...base, fishVoiceId: '' }, context: CONTEXT, card, fallback: value => fallback.peek(value) }), 'instrument');
  assert.equal(providerAfterSave({ settings, draft: { ...base, fishVoiceId: '' }, context: CONTEXT, card: state.cards[0], fallback: value => fallback.peek(value) }), 'fish',
    'without the debt the label would still name Drama 3 (c605 3.1)');
  assert.equal(activeCardOwed(state)?.id, 'c');
  assert.equal(activeCardOwed({ ...state, cards: [{ id: 'c', voice: { provider: 'bailian', voiceId: 'x' } }] }), undefined, 'a newer choice on the card overrules');
  assert.equal(activeCardOwed({ ...state, cards: [{ id: 'c', voice: OLD, voiceRev: 1 }] } as never), undefined, 'a card written since the list was made');
  assert.equal(holdingOwed({ id: 'c', voice: OLD }, undefined), undefined);
});

test('the refusal carries the reason itself, translated by the caller, and only while a debt holds', () => {
  const state = { cards: [{ id: 'c', voice: OLD }], activeId: 'c', voiceOwed: [{ id: 'c', voice: { provider: 'instrument' as const, voiceId: '' }, cardWas: OLD }] };
  assert.throws(() => refuseWhileOwed(state, message => `<${message}>`), /^Error: <声音设置已保存/);
  assert.doesNotThrow(() => refuseWhileOwed({ ...state, voiceOwed: [] }, message => message));
  assert.doesNotThrow(() => refuseWhileOwed(undefined, message => message));
});

// --- the control window tells a choice set aside (T-1771) ---------------------------------------------------------------------------------------------

function notices(start: { readable?: boolean; canShow?: boolean } = {}) {
  let readable = start.readable ?? true, canShow = start.canShow ?? true, wake: (() => void) | null = null;
  const shown: { summary: string; detail: string }[] = [], acked: string[][] = [];
  const box = new SetAsideNotices({ readable: () => readable, whenReadable: then => { wake = then; return () => { wake = null; }; },
    show: (summary, detail) => { if (!canShow) return false; shown.push({ summary, detail }); return true; }, shown: async keys => { acked.push(keys); } });
  return { box, shown, acked, become: () => { readable = true; const go = wake; wake = null; go?.(); }, allowShow: () => { canShow = true; } };
}
const cardState = (aside: CharacterCardState['voiceSetAside']): CharacterCardState => ({ cards: [{ id: 'c', name: '小雨' } as never], activeId: 'c', voiceSetAside: aside });

test('a hidden control window waits; once it can be read the notice shows, with the details, and only then is it acknowledged', () => {
  const n = notices({ readable: false });
  n.box.apply(cardState([{ key: 'c#3', id: 'c', reason: 'card-changed' }]));
  assert.deepEqual([n.shown, n.acked], [[], []]);
  n.become();
  assert.equal(n.shown.length, 1);
  assert.match(n.shown[0]!.summary, /小雨/);
  assert.match(n.shown[0]!.detail, /角色卡上的声音被别的操作改过/);
  assert.deepEqual(n.acked, [['c#3']]);
});

test('a notice area that is not up yet takes nothing; a push that does not mention it keeps the last; the same key never twice', () => {
  const n = notices({ canShow: false });
  const state = cardState([{ key: 'c#3', id: 'c', reason: 'card-changed' }]);
  n.box.apply(state);
  assert.deepEqual(n.acked, []);
  n.allowShow();
  n.box.apply({ ...state, voiceSetAside: undefined });
  assert.deepEqual(n.acked, [], 'nothing new was said');
  n.box.apply(state);
  n.box.apply(state);
  assert.deepEqual([n.shown.length, n.acked], [1, [['c#3']]]);
});

test('the reasons are honest: a changed card, or "cannot tell"; never "you changed the voice"; several are one notice', () => {
  for (const reason of ['card-changed', 'unknown'] as const) {
    const text = setAsideText(reason, '小雨');
    assert.doesNotMatch(text.summary + text.detail, /你又改过|改过声音设置/);
  }
  assert.match(setAsideText('unknown', '小雨').summary, /没法确认/);
  const n = notices();
  n.box.apply(cardState([{ key: 'legacy#c', id: 'c', reason: 'unknown' }, { key: 'c#1', id: 'c', reason: 'card-changed' }]));
  assert.equal(n.shown.length, 1);
  assert.match(n.shown[0]!.summary, /还有 1 条/);
  assert.deepEqual(n.acked, [['legacy#c', 'c#1']]);
});

test('the control window waits for the page to be shown: a visibilitychange that leaves it hidden does nothing, the one that shows it calls once', () => {
  const listeners = new Set<() => void>();
  const doc = { visibilityState: 'hidden' as DocumentVisibilityState, addEventListener: (_type: string, on: () => void) => { listeners.add(on); }, removeEventListener: (_type: string, on: () => void) => { listeners.delete(on); } };
  const port = pageReadable(doc as never);
  let calls = 0;
  port.whenReadable(() => { calls++; });
  assert.equal(port.readable(), false);
  for (const on of [...listeners]) on();
  assert.equal(calls, 0, 'still hidden');
  doc.visibilityState = 'visible';
  for (const on of [...listeners]) on();
  for (const on of [...listeners]) on();
  assert.deepEqual([calls, listeners.size, port.readable()], [1, 0, true]);
  const stop = port.whenReadable(() => { calls++; });
  stop();
  assert.equal(listeners.size, 0, 'a dispose stops waiting');
});

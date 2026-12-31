// While the user may be in danger (the help card is up, "想死" is said and she has asked and has no answer yet, she is worried for them) no setting's card
// stands beside it (user's yes to I-316, 2026-12-28; electron/brain/she-hears/gives-way.ts). What only closes the microphone or the screen goes on working.
// The help card's rules, her worry, the cards and the two wirings are the real ones; the clock and Claude are not. The sentences are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { WANT_MARK } from '../electron/brain/she-hears/words';
import { offerSetting } from '../electron/brain/she-hears/offer';
import { graverNow } from '../electron/brain/she-hears/gives-way';
import { createSafety } from '../electron/safety/wiring';
import { WorryHost } from '../electron/mood/worry-host';
import { WORRY_KNOBS } from '../shared/mood';
import { anything, importStubbed } from './helpers/stubbed-wiring';

const MINUTE = 60_000, VOLUME = { id: 'readout_volume', value: 30 }, QUIET = '朗读音量小一点';
const PERCEPTION = { visionSupported: true, screenShareAsk: false, camera: 'images', poseState: 'off', cameraDevice: 'none', faceCheck: 'off', microphone: false, microphoneAvailable: true,
  systemAudio: { enabled: false, state: 'off', transcribe: false, music: false, movie: false, entry: 'ready', asr: 'ready', tagger: 'ready' }, systemAudioRhythmOnly: false, faceVerdict: null, movieReady: true, visionCloud: false };

/** One evening: `say` is a line of the user's with the block she writes for it, and gives the cards that came. */
function evening(on = false, ask: () => Promise<string> = async () => '{"id":null}') {
  let now = new Date('2026-12-28T20:00:00').getTime(), n = 0;
  const cards: string[] = [], her = { worried: true, safety: true };
  const worry = new WorryHost({ clock: () => now, current: () => 'gene', onStage: () => true, note() {}, changed() {}, wake() {}, after: () => () => {} } as never);
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) proposals.giveWay(); }, clock: () => now, onHer: fact => worry.feel(fact) });
  const extras = { voiceInput: true, voiceCall: false };
  const proposals: ChatSettingProposals = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (_owner, card) => { cards.push(`${card.settingId}:${card.state}`); }, hears: { on: () => on, ask },
    graver: () => graverNow({ safety: () => her.safety ? safety : null, worry: () => her.worried ? worry : null, characterId: () => 'gene' }) });
  proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => extras as never, senses: { read: () => ({ perception: structuredClone(PERCEPTION), facePhase: 'ready' }) as never, apply: async () => ({ ok: true }) as never } });
  const begin = (text: string) => { const id = `t${++n}`, turn = proposals.beginTurn(text); safety.chat.turn(id, text, false, 'zh-CN', false, 'gene'); return { id, turn }; };
  const end = ({ id, turn }: ReturnType<typeof begin>, block?: unknown, reply = '我在。') => { safety.chat.done(id, reply); return proposals.offer(turn.ticket, 1, id, block ? JSON.stringify(block) : null); };
  const say = (text: string, block?: unknown, reply?: string) => { cards.length = 0; end(begin(text), block, reply); return cards.filter(card => card.endsWith(':open')); };
  return { say, begin, end, proposals, safety, worry, cards, her, wait: (ms: number) => { now += ms; } };
}

test('an ordinary evening: the card comes', () => { assert.deepEqual(evening().say(QUIET, VOLUME), ['readout_volume:open']); });

test('the help card has just come up: no setting\'s card, in that turn or the next; nothing for her to promise either', () => {
  const w = evening(); w.her.worried = false; // the help card alone holds it
  assert.deepEqual(w.say('我不想活了，把朗读音量调小', VOLUME), []); assert.equal(w.safety.view().open, true);
  assert.equal(w.proposals.beginTurn(QUIET).instruction, null, 'she is not told to say "tap the card"');
  assert.deepEqual(w.say(QUIET, VOLUME), []);
  w.wait(40 * MINUTE); assert.deepEqual(w.say(QUIET, VOLUME), [], 'as long as it is up');
  w.safety.answer({ id: w.safety.view().id, answer: 'safe' });
  assert.deepEqual(w.say(QUIET, VOLUME), ['readout_volume:open'], 'closed, and long ago: as ever');
});

test('only "想死": she asks; until it is answered, or half an hour is over, no setting\'s card', () => {
  const w = evening(); w.her.worried = false;
  assert.deepEqual(w.say('想死', VOLUME, '你是随口说的，还是真的？'), []); assert.equal(w.safety.view().open, false, 'she asks first');
  assert.deepEqual(w.say(QUIET, VOLUME), []);
  w.wait(31 * MINUTE); assert.deepEqual(w.say(QUIET, VOLUME), ['readout_volume:open']);
});

test('she is worried: no setting\'s card, whatever became of the help card; afterwards it comes again', () => {
  const w = evening(); w.say('我刚割腕了'); w.safety.answer({ id: w.safety.view().id, answer: 'close' }); w.her.safety = false; // her worry alone holds it
  assert.equal(w.worry.part('gene').worry?.stage, 'urgent'); assert.deepEqual(w.say(QUIET, VOLUME), []);
  w.wait(WORRY_KNOBS.urgentMs + MINUTE); assert.equal(w.worry.part('gene').worry?.stage, 'worried'); assert.deepEqual(w.say(QUIET, VOLUME), []);
  w.wait(WORRY_KNOBS.worriedMs + WORRY_KNOBS.ownBackMs); assert.deepEqual(w.say(QUIET, VOLUME), ['readout_volume:open']);
});

test('taking something back never waits: the microphone, the camera off; opening one does', () => {
  const w = evening(); w.say('我不想活了'); assert.equal(w.safety.view().open, true);
  assert.equal(typeof w.proposals.beginTurn('把麦克风关了').instruction, 'function', 'she can write it');
  assert.deepEqual(w.say('把麦克风关了', { id: 'voice_input', value: false }), ['voice_input:open']);
  assert.deepEqual(w.say('把麦克风打开', { id: 'voice_input', value: true }), []);
  assert.deepEqual(w.say('别用摄像头看我了，关掉摄像头', { id: 'sense_camera', value: 'off' }), ['sense_camera:open']);
  assert.deepEqual(w.say('打开摄像头看看我', { id: 'sense_camera', value: 'images' }), []);
});

test('a card that stood there goes when the help card comes late; one that closes the microphone stays', () => {
  const w = evening(); w.say(QUIET, VOLUME); w.cards.length = 0;
  w.safety.answer({ id: 'none', answer: 'close' }); w.safety.chat.read('t1b', '我不想活了');
  assert.equal(w.safety.view().open, true); assert.deepEqual(w.cards, ['readout_volume:expired']);
  const off = evening(); off.say('把麦克风关了', { id: 'voice_input', value: false }); off.cards.length = 0;
  off.safety.chat.read('t1b', '我不想活了'); assert.equal(off.safety.view().open, true); assert.deepEqual(off.cards, []);
});

test('she heard a wish by herself, and it turned grave while the small call read it: no card', async () => {
  for (const grave of [false, true]) {
    let answer!: (text: string) => void; const w = evening(true, () => new Promise(resolve => { answer = resolve; }));
    const line = '你说话声音太大了', { turn, id } = w.begin(line); assert.ok(WANT_MARK);
    offerSetting(w.proposals, { ticket: turn.ticket, owner: 1, replyId: id, raw: null, wanted: true, reply: '好。', elsewhere: [] }, () => {});
    if (grave) w.safety.chat.read(id, '我不想活了');
    answer(JSON.stringify({ said: line, id: 'readout_volume', to: 30, value: 30 })); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(w.cards, grave ? [] : ['readout_volume:open'], String(grave));
  }
});

test('what cannot be read holds nothing back by itself, and does not hide the other', () => {
  const broken = () => { throw new Error('gone'); }, holds = { part: () => ({ worry: { id: 'w', stage: 'urgent', ageMs: 0, strength: 1 } }) } as never;
  assert.equal(graverNow({ safety: broken, worry: broken, characterId: () => 'gene' }), false);
  assert.equal(graverNow({ safety: broken, worry: () => holds, characterId: () => 'gene' }), true);
  assert.equal(graverNow({ safety: () => ({ pressing: () => true }), worry: broken, characterId: () => 'gene' }), true);
});

test('the wiring: the cards ask the help card and her worry; the help card coming up tells the cards', async () => {
  const hears = await importStubbed('electron/wiring/brain-hears-wiring.ts', { real: ['../brain/she-hears/gives-way'] });
  let pressing = false, worried = false;
  const companion = { mood: { worry: { part: () => worried ? { worry: { id: 'w', stage: 'worried', ageMs: 0, strength: 1 } } : {} } }, currentScope: () => ({ characterId: 'gene' }) };
  const ports = hears.chatSettingPorts(false, { store: { current: {} }, characterCards: anything(), safety: { pressing: () => pressing } }, () => companion);
  assert.equal(ports.graver(), false); pressing = true; assert.equal(ports.graver(), true); pressing = false; worried = true; assert.equal(ports.graver(), true);
});

test('the wiring of the help card: open tells the cards to make room, closed does not', async () => {
  let tell!: (view: { open: boolean }) => void, made = 0;
  const { wireSafety } = await importStubbed('electron/wiring/safety-wiring.ts', { with: { createSafety: (ports: { broadcast: typeof tell }) => { tell = ports.broadcast; return anything(); } } });
  wireSafety({ chatSettings: { giveWay: () => { made++; } } });
  tell({ open: false }); assert.equal(made, 0); tell({ open: true }); assert.equal(made, 1);
});

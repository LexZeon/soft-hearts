/**
 * Review c624 (docs/claude/2026-12-23-review-c624.md): the settings list with much of the user's own in it, the droop of missing them
 * while the hurt cannot be seen, and the tone of a line read whole.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createHostBridge } from '../electron/safety/agent-channel/bridge';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { AgentToolRegistry, AGENT_MAX_RESULT_BYTES } from '../electron/safety/agent-channel/registry';
import { carryCare, completeReading, composeSpeechConfig, freezeTurnSpeechStyle, ReplySpeechStyles } from '../electron/mood';
import { RecentCare } from '../electron/mood/recent-care';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { speechToneFor } from '../shared/voice/speech-mood-tone';
import { CHARACTER_TEXT_LIMITS, MAX_CHARACTER_CARDS } from '../shared/cards/character-cards';
import { herMannerNow, hurtShowing } from '../shared/mood';
import { dispositionsOf, momentView } from '../scripts/dev/i263-hurt/scenes';
import { standRun } from '../scripts/dev/i292-standing/run';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { setStanceOn } from '../shared/behaviors/stance';
import { MOOD_LABEL_IDS, type MoodContext } from '../shared/foundation/mood';
import type { FatiguePhase, MoodView } from '../shared/mood';
import { makeWorld } from './helpers/app-tools-world';
import { herMood, readAloud } from './helpers/mood-voice-runs';

// ---------------------------------------------------------------- list_settings and the handbook

function channel(count: number, long: boolean) {
  const cards = Array.from({ length: count }, (_, i) => ({ id: `character-${i}-0123456789`, name: long ? '名'.repeat(CHARACTER_TEXT_LIMITS.name) : `角色${i}`,
    voice: { provider: 'system', voiceId: '声'.repeat(long ? 200 : 1) } }));
  const rows = Array.from({ length: 45 }, (_, i) => ({ at: 1.7e12 + i, kind: 'letter', name: long ? '信'.repeat(200) : `信${i}`, by: 'her', status: 'done', letters: 1 }));
  const handlers = { getSettings: () => structuredClone(DEFAULT_SETTINGS), getCharacterCards: () => ({ activeId: cards[count - 1].id, cards }) };
  const operations = new Map(Object.entries(handlers).map(([key, run]) => [key, () => run()]));
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
  const ownTimeView = () => ({ quota: 'small', paused: false, scope: { letters: true }, week: { remaining: 3, available: 5, carried: 0, resetsAt: 1e12, source: 'subscription' },
    subscription: { used: 40 }, lastSkip: null, rows });
  // no-pet-ok: the port's existing name
  const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations, broadcast: () => {}, interconnected: () => true,
    replyLatency: () => [], admit: (guard: () => void, run: () => unknown) => { guard(); return run(); } } as never);
  const registry = new AgentToolRegistry(createAppTools({ ...bridge, ownTimeView, now: () => 0 } as never), { enabled: () => true, interconnect: () => true, confirm: async () => true, notice: () => {}, called: () => {} });
  return { cards, call: async (tool: string, args: object = {}) => {
    const answer: any = await registry.call(tool, args);
    assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 200));
    assert.ok(Buffer.byteLength(JSON.stringify(answer.result)) <= AGENT_MAX_RESULT_BYTES);
    return answer.result;
  } };
}

test('list_settings keeps every setting and says what it left out of the lists that grow with the user', async () => {
  const usual = await channel(3, false).call('list_settings');
  assert.equal(usual.voices.characters.length, 3);
  assert.equal(usual.ownTime.pieces.length, 10);
  for (const key of ['charactersInAll', 'charactersNotListed', 'listed']) assert.equal(key in usual.voices, false, `an ordinary answer has no ${key}`);
  assert.equal('piecesNotListed' in usual.ownTime, false);
  for (const count of [24, 30, MAX_CHARACTER_CARDS]) { // 24: twelve long rows fit whole since the settings say nothing twice
    const world = channel(count, true), result = await world.call('list_settings'), { voices, ownTime } = result;
    assert.deepEqual(result.settings, usual.settings, `${count}: the settings are all there, as ever`);
    assert.ok(voices.characters.length >= 1 && voices.characters.length < count, `${count}: ${voices.characters.length} listed`);
    assert.equal(voices.charactersInAll, count);
    assert.equal(voices.charactersNotListed, count - voices.characters.length);
    assert.ok(voices.characters.some((row: any) => row.active), 'the character who is here is listed, though the card is the last');
    assert.ok(ownTime.pieces.length >= 1, 'the voices do not push her own pieces out');
    assert.equal(ownTime.piecesNotListed, ownTime.piecesInAll - ownTime.pieces.length);
  }
});

test('the handbook page of characters still opens with a full roster of long names', async () => {
  const usual = await channel(3, false).call('read_handbook', { category: 'characters' });
  assert.equal(usual.items.find((item: any) => item.id === 'character_voice').now.length, 3);
  const full = await channel(MAX_CHARACTER_CARDS, true).call('read_handbook', { category: 'characters' });
  const now = full.items.find((item: any) => item.id === 'character_voice').now;
  assert.equal(full.items.length, usual.items.length);
  assert.equal(now.charactersInAll, MAX_CHARACTER_CARDS);
  assert.equal(now.charactersNotListed, MAX_CHARACTER_CARDS - now.characters.length);
});

test('a full recycle bin is still listed, the newest first, with how many it left out', async () => {
  const list = async (count: number) => {
    const world = makeWorld();
    world.state.recycle = Array.from({ length: count }, (_, i) => ({ id: `entry-${i}-${'0'.repeat(24)}`, characterId: 'c'.repeat(36), characterName: '小雨', part: 'chat' as const, label: '聊天记忆', deletedAt: 2e12 - i, expiresAt: 2.1e12 }));
    const answer: any = await new AgentToolRegistry(createAppTools(world.bridge, world.options), { enabled: () => true, interconnect: () => true, confirm: async () => true }).call('list_recycle_bin', {});
    assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 200));
    return answer.result;
  };
  assert.deepEqual(Object.keys(await list(3)), ['retentionDays', 'entries'], 'an ordinary answer is as it was');
  const full = await list(400);
  assert.equal(full.entriesInAll, 400);
  assert.equal(full.entriesNotListed, 400 - full.entries.length);
  assert.ok(full.entries.length > 100);
  assert.deepEqual(full.entries.map((entry: any) => Number(entry.entryId.split('-')[1])), full.entries.map((_: unknown, i: number) => i));
});

// ---------------------------------------------------------------- missing the user, and a hurt that cannot be seen

test('the droop of missing the user gives way only to a hurt that can be seen', () => {
  const base = momentView('mumi', 'hurt', true), hurt = { ...base, snapshot: { ...base.snapshot, longing: 90 } };
  const off = { ...hurt, expressions: false }, asleep = { ...hurt, fatigue: { ...(hurt.fatigue ?? {}), sleeping: true } as never };
  assert.ok(hurtShowing(hurt));
  assert.equal(herMannerNow(hurt)!.M, 0);
  for (const view of [off, asleep]) {
    assert.equal(hurtShowing(view), null);
    assert.equal(herMannerNow(view)!.M, 90);
  }
});

test('on the frame loop: the hurt no longer seen, the droop glides in, never both at once and never a jump', async () => {
  const missing = (moment: string, longing: number, expressions = true) => { const view = momentView('gene', moment, true); return { ...view, expressions, snapshot: { ...view.snapshot, longing } }; };
  const hurt = missing('hurt', 90), hidden = missing('hurt', 90, false), hurtOnly = missing('hurt', 0), hurtOnlyHidden = missing('hurt', 0, false), longing = missing('none', 90);
  setStanceOn(true);
  try {
    for (const fps of [30, 60]) {
      const run = (seen: MoodView, unseen: MoodView) => standRun('gene', fps, { seconds: 21, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < 8 || t >= 18 ? seen : unseen }, { dispositions: dispositionsOf('gene'), characterId: 'c624' });
      const both = await run(hurt, hidden), hurtAlone = await run(hurtOnly, hurtOnlyHidden), longAlone = await run(longing, longing);
      const top = (frames: typeof both, key: 'lean' | 'headPitch', from: number, to: number) => Math.max(...frames.filter(f => f.t >= from && f.t < to).map(f => f[key]));
      assert.ok(Math.abs(top(both, 'lean', 14, 18) - top(longAlone, 'lean', 14, 18)) < 1.5, `${fps}: ${top(both, 'lean', 14, 18)} against ${top(longAlone, 'lean', 14, 18)}: the droop is there once the hurt is not seen`);
      for (const [from, to] of [[8, 12], [18, 21]]) for (const key of ['lean', 'headPitch'] as const)
        assert.ok(top(both, key, from, to) < Math.max(top(hurtAlone, key, from, to), top(longAlone, key, from, to)) + 1.5, `${fps} ${key} from ${from} s: ${top(both, key, from, to)}`);
      assert.ok(unexpected(both.filter(f => f.t > 1)).worst < (fps === 30 ? 0.6 : 0.15), `${fps}: ${unexpected(both.filter(f => f.t > 1)).worst}`);
    }
  } finally { setStanceOn(null); }
});

// ---------------------------------------------------------------- a line read whole

const MINUTE = 60_000;

test('her own line read whole sounds as sleepy as she is, and at influence 0 as ever', async t => {
  const her = await herMood(t); her.turn();
  const awake = readAloud(her.mood), drowsy = readAloud(her.mood, 'system', 'drowsy'), off = readAloud(her.mood, 'system', 'drowsy', 0);
  t.after(() => { for (const rig of [awake, drowsy, off]) rig.output.dispose(); });
  const usual = await awake.read('a'), tired = await drowsy.read('a');
  assert.ok(tired.rate < usual.rate, `${tired.rate} against ${usual.rate}`);
  assert.deepEqual(await off.read('a'), { rate: 1, pitch: undefined });
});

test('the same reply read again takes the tone of her mood then', async t => {
  const her = await herMood(t); her.turn('concern');
  const rig = readAloud(her.mood);
  t.after(() => rig.output.dispose());
  assert.ok((await rig.read('same')).rate < 1);
  her.clock.now += 11 * MINUTE; her.turn();
  assert.deepEqual(await rig.read('same'), { rate: 1, pitch: undefined });
});

function whole(care: RecentCare, mood: { primary: 'calm' | 'upset' | 'disappointed' | 'sad'; context: 'neutral' }, phase?: 'drowsy') {
  const styles = new ReplySpeechStyles(), config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian' as const };
  styles.begin(1, 'r', 's');
  completeReading(styles, { care }, { owner: 1, replyId: 'r', scope: 's', characterId: 'gene', mood, config, persona: '', fatigue: phase && { phase } });
  return { tone: (styles.withTone(1, 'r', 's', {}) as { tone?: object }).tone ?? { rate: 0, pitch: 0 }, style: styles.resolveStyle(1, 'r', 's'), config };
}

test('a whole reading carries the kept care and the sleepiness, in its instruction and its tone alike', () => {
  const care = new RecentCare(() => 0);
  const plain = whole(care, { primary: 'calm', context: 'neutral' });
  assert.deepEqual(plain.tone, speechToneFor({ primary: 'calm', context: 'neutral' }));
  assert.equal(plain.style.instruction, composeSpeechConfig(plain.config, { primary: 'calm', context: 'neutral' }, '').instruction);
  care.note('gene', 'concern');
  const tired = whole(care, { primary: 'calm', context: 'neutral' }, 'drowsy');
  assert.deepEqual(tired.tone, speechToneFor({ primary: 'calm', context: 'concern' }, 'drowsy'));
  assert.equal(tired.style.instruction, composeSpeechConfig(tired.config, { primary: 'calm', context: 'concern' }, '', { phase: 'drowsy' }).instruction);
});

test('a worry of ten minutes ago does not make her sound comforting while she is unhappy herself', () => {
  const care = new RecentCare(() => 0);
  care.note('gene', 'concern');
  for (const primary of ['upset', 'disappointed', 'sad'] as const) {
    assert.equal(care.carry('gene', { primary, context: 'neutral' as const }).context, 'neutral', primary);
    assert.deepEqual(whole(care, { primary, context: 'neutral' }).tone, speechToneFor({ primary, context: 'neutral' }), primary);
  }
  assert.equal(care.carry('gene', { primary: 'calm' as const, context: 'neutral' as const }).context, 'concern');
});

test('whichever way a line is read, whole or as it streams, one mood has one tone and one instruction', () => {
  const contexts: readonly MoodContext[] = ['neutral', 'concern', 'support', 'offense', 'disappointment', 'positive', 'fright'], phases: readonly FatiguePhase[] = ['awake', 'light-drowsy', 'drowsy', 'falling-asleep', 'asleep', 'micro-awake'];
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian' as const };
  for (const worried of [false, true]) for (const primary of MOOD_LABEL_IDS) for (const context of contexts) for (const phase of phases) {
    const care = new RecentCare(() => 0), mood = { primary, context }, common = { owner: 1, replyId: 'r', scope: 's', config, persona: '', fatigue: { phase } };
    if (worried) care.note('gene', 'concern');
    const heard = [true, false].map(streamed => {
      const styles = new ReplySpeechStyles(); styles.begin(1, 'r', 's');
      assert.equal(streamed ? freezeTurnSpeechStyle(styles, { ...common, mood: carryCare({ care }, 'gene', mood) }) : completeReading(styles, { care }, { ...common, characterId: 'gene', mood }), true);
      return { tone: styles.withTone(1, 'r', 's', {}), style: styles.resolveStyle(1, 'r', 's') };
    });
    assert.deepEqual(heard[1], heard[0], `${primary} ${context} ${phase} ${worried}`);
  }
});

/** The only files that may complete a reading's style themselves, each with why; everything else goes through completeReading. */
const COMPLETES_ITSELF: Readonly<Record<string, string>> = {
  'electron/mood/speech-emotion.ts': 'completeReading itself',
  'electron/voice/speech-preview.ts': 'the preview compares voices: the same each time, so no kept care, sleepiness or tone',
};
test('every whole reading in the host takes its tone from completeReading, but for the exceptions written down', () => {
  const files = readdirSync('electron', { recursive: true, encoding: 'utf8' }).map(file => `electron/${file.replaceAll('\\', '/')}`).filter(file => file.endsWith('.ts'));
  assert.ok(files.some(file => file.startsWith('electron/wiring/')) && files.length > 100, 'the whole host is read');
  assert.deepEqual(files.filter(file => /[sS]tyles?[?!]?\.complete\(/u.test(readFileSync(file, 'utf8'))).sort(), Object.keys(COMPLETES_ITSELF).sort());
});

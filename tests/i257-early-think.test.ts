// I-257 「停顿时先想、说完才出声」 in a call (docs/claude/2026-12-22-i257-early-think.md), over the real voice host, companion (archive, mood,
// memory) and Claude session with the fake CLI: what she begins at the user's pause is used once for the very same words, and is otherwise
// as if it had never been: not shown, not read, not archived, nothing of her mood or memory moved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { CallEarlyThink, fromOpenCapture, mayThinkEarly, type CallEarlyPorts, type EarlyJournalRow, type EarlyState } from '../electron/voice/voice-call/early-think';
import { wireCallEarly, type CallEarlyNeeds } from '../electron/wiring/call-early-wiring';
import { prepareVoiceLeg, sameLeg, type PreparedVoiceLeg, type VoiceLegSources } from '../electron/voice/voice-leg-prepare';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { CALL_UNSAID_NOTE_ZH } from '../shared/voice/call-unsaid-note';
import { mineSoFar } from '../electron/senses/voiceprint/gate';
import { encodeWav } from '../src/senses/voice-pcm';
import { getPromptSwitches, setPromptSwitches } from '../shared/brain/prompt-switches';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

/** One whole turn of the call: said, answered, its voice started and over. */
async function turn(w: CallWorld, text: string): Promise<string> {
  const before = w.starts().length;
  await w.say(text);
  await until(() => w.starts().length > before, 'the turn to start');
  const id = w.starts().at(-1)!;
  await until(() => w.completed.includes(id), 'the reply to "' + text + '"');
  w.voiced(id); w.quiet(); w.fire();
  await until(() => !w.host.busy, 'the turn to end');
  return id;
}
const users = (w: CallWorld) => w.claude.users();
/** Everything in the archive, in order: who said what. */
const archived = (w: CallWorld): string[] => (w.records() as { messages: { role: string; content: string }[] }[]).flatMap(record => record.messages.map(message => `${message.role}:${message.content}`));
const written = (w: CallWorld, count: number) => until(async () => (await users(w)).length === count, `${count} messages at Claude`);
/** Every way a turn moves her: counts each change asked of her mood from here on. */
function moodChanges(w: CallWorld): () => number {
  let count = 0;
  for (const name of ['event', 'lift', 'presence'] as const) { const was = (w.service.mood[name] as (...args: unknown[]) => unknown).bind(w.service.mood); (w.service.mood as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => { count++; return was(...args); }; }
  return () => count;
}

test('the same words: she answers with what she began at the pause; one message to Claude, one archive entry, one reward', CALL_TEST, async () => {
  for (const longChat of [false, true]) await callWorld(async w => {
    await turn(w, '你好呀');
    const rewards = w.rewards.length, events = w.events.length;
    assert.equal(await w.pause('我今天有点累'), true);
    await written(w, 2);
    await new Promise(resolve => setTimeout(resolve, 50)); // pause-ok: nothing comes
    assert.equal(w.events.length, events, 'nothing of it reaches the windows before the user has finished');
    assert.equal(w.rewards.length, rewards); assert.equal(archived(w).length, 2);
    const id = await turn(w, '我今天有点累。');
    assert.equal(w.text(id), '好哒，我今天有点累');
    assert.equal(w.read.get(id), '好哒，我今天有点累');
    assert.equal((await users(w)).length, 2, 'the finished sentence was not sent again');
    assert.deepEqual(w.earlyRows.map(row => row.outcome), ['used']);
    assert.deepEqual(archived(w).slice(2), ['user:我今天有点累。', 'assistant:好哒，我今天有点累'], 'archived once');
    assert.equal(w.rewards.slice(rewards).filter(type => type === 'chat').length, 1);
    // and the talk goes on in the same process, with nothing said about an unsaid line
    await turn(w, '嗯，陪我说说话');
    assert.equal((await w.claude.spawns()).length, 1);
    assert.ok(!(await w.claude.inputs()).some(row => row.prompt?.includes(CALL_UNSAID_NOTE_ZH)));
  }, { early: () => true, longChat });
});

test('the user goes on: the half is never shown, read, archived or felt, and the next message says privately that she did not say it', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '你好呀');
    const mood = moodChanges(w), before = { events: w.events.length, rewards: w.rewards.length, mood: mood(), revision: w.service.memory.recallRevision(), read: w.read.size, archive: JSON.stringify(w.records()) };
    assert.equal(await w.pause('我想去#hold:never'), true);
    await written(w, 2);
    w.early.goOn();
    assert.deepEqual({ events: w.events.length, rewards: w.rewards.length, mood: mood(), revision: w.service.memory.recallRevision(), read: w.read.size, archive: JSON.stringify(w.records()) }, before);
    const id = await turn(w, '我想去北京看雪');
    assert.equal(w.text(id), '好哒，我想去北京看雪');
    assert.ok(!w.events.slice(before.events).some(event => 'text' in event && String(event.text).includes('#hold')));
    assert.ok(![...w.read.values()].some(text => text.includes('#hold')));
    assert.ok(!JSON.stringify(w.records()).includes('#hold'));
    assert.deepEqual(w.earlyRows.map(row => row.outcome), ['spoke-on']);
    const prompt = (await w.claude.inputs()).at(-1)!.prompt!;
    assert.ok(prompt.includes(CALL_UNSAID_NOTE_ZH.trim()));
    assert.equal((await w.claude.spawns()).length, 1, 'still the warm process');
  }, { early: () => true });
});

test('whatever is no longer the same is not taken over: other words, another line after them, a deleted memory', CALL_TEST, async () => {
  let style = '（简短）';
  await callWorld(async w => {
    await turn(w, '你好呀');
    for (const change of ['words', 'style', 'memory', 'question'] as const) {
      const at = (await users(w)).length, rows = w.earlyRows.length;
      assert.equal(await w.pause('我们去吃火锅'), true, change);
      await written(w, at + 1);
      if (change === 'style') style += '！';
      if (change === 'memory') { const scope = w.service.currentScope(); await w.service.memory.delete(scope, w.service.memory.list(scope).records.at(-1)!.id); }
      const id = await turn(w, change === 'words' ? '我们去吃火锅吧好不好' : change === 'question' ? '我们去吃火锅？' : '我们去吃火锅');
      assert.equal((await users(w)).length, at + 2, change + ': her answer comes from a message of its own');
      assert.ok(w.text(id).startsWith('好哒，我们去吃火锅'));
      assert.deepEqual(w.earlyRows.slice(rows).map(row => row.outcome), ['changed'], change);
    }
  }, { early: () => true, callStyle: () => style });
});

/** What she was told of her mood in a message (either form of the line). */
const moodLine = (prompt: string) => /当前角色内在状态[^\n]*|你现在[^\n]*/u.exec(prompt.replaceAll('\\n', '\n'))?.[0] ?? '';
const spokenReason = '收到用户语音';

test('c622 finding 3: her mood moved between the pause and the end of the sentence, before or while the turn is set up: she answers from the mood she has now', CALL_TEST, async () => {
  for (const moment of ['in the pause', 'while the turn is set up'] as const) await callWorld(async w => {
    await turn(w, '你好呀');
    const lift = () => { w.service.mood.lift({ id: 'moved', delta: { D: 12, O: 12, E: 6, N: 12, C: -6 }, reason: '合成' }, w.service.mood.activeCharacterId); };
    assert.equal(await w.pause('我今天有点累'), true);
    await written(w, 2);
    if (moment === 'in the pause') { lift(); await turn(w, '我今天有点累。'); }
    else {
      let go!: () => void;
      w.blockGroups(new Promise<void>(resolve => { go = resolve; }));
      const ends = turn(w, '我今天有点累。');
      await until(() => w.rows().length === 2, 'the finished line');
      lift(); go(); await ends;
    }
    const sent = (await w.claude.inputs()).filter(row => row.user !== undefined);
    assert.equal(sent.length, 3, moment + ': a message of its own');
    const then = moodLine(sent[1].prompt!), now = moodLine(sent[2].prompt!);
    assert.ok(then.includes(spokenReason) && now.includes(spokenReason) && then !== now, moment);
    assert.ok(now.includes('D+'), 'the new line tells the rise');
    assert.ok(sent[2].prompt!.includes(CALL_UNSAID_NOTE_ZH.trim()));
    assert.deepEqual(w.earlyRows.map(row => row.outcome), ['changed']);
  }, { early: () => true });
});

test('c622 finding 3: her judgement of how the user is changed in the pause: dropped as well', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '你好呀');
    assert.equal(await w.pause('我今天有点累'), true);
    await written(w, 2);
    w.service.userState.note(w.service.currentScope().characterId, { state: 'tired', confidence: 0.9, reason: '合成' } as never);
    await turn(w, '我今天有点累。');
    assert.equal((await users(w)).length, 3);
    assert.deepEqual(w.earlyRows.map(row => row.outcome), ['changed']);
  }, { early: () => true });
});

test('what is thought at the pause is what the finished line would have written: the same call with the switch on and off tells Claude the same, line by line; the hair her mood moves by drops nothing', CALL_TEST, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_760_000_000_000 });
  const was = getPromptSwitches();
  const talk = ['你好呀', '我今天有点累', '周末想去看海边的灯塔', '灯塔晚上会亮吗', '好呀，那就周末去看灯塔'];
  const bare = (prompt: string) => prompt.replace(/[0-9a-f]{32}/gu, '');
  try {
    for (const relaxed of [false, true]) for (const longChat of [false, true]) {
      setPromptSwitches({ ...was, relaxed });
      const told: string[][] = [];
      for (const early of [false, true]) await callWorld(async w => {
        w.service.mood.lift({ id: 'start', delta: { D: 9, O: 5, N: -7 }, reason: '合成' }, w.service.mood.activeCharacterId); // away from her baseline: the numbers drift back
        for (const [index, line] of talk.entries()) {
          t.mock.timers.setTime(Date.now() + 4000);
          if (index) assert.equal(await w.pause(line), early);
          if (early && index) await written(w, index + 1);
          const before = JSON.stringify(w.service.mood.get().snapshot.values);
          t.mock.timers.setTime(Date.now() + 300); // the rest of the wait for the end of the sentence
          assert.notEqual(JSON.stringify(w.service.mood.get().snapshot.values), before, 'fixture: her numbers move all the time');
          await turn(w, line);
          assert.deepEqual(w.earlyRows.map(row => row.outcome), early ? talk.slice(1, index + 1).map(() => 'used') : [], line);
        }
        told.push((await w.claude.inputs()).filter(row => row.user !== undefined).map(row => bare(row.prompt!)));
      }, { early: () => early, longChat });
      assert.deepEqual(told[1], told[0], JSON.stringify({ relaxed, longChat }));
    }
  } finally { setPromptSwitches(was); }
});

test('c622 finding 4: the switch turned off, or the call over, between the pause and the end: her answer comes from a message of its own', CALL_TEST, async () => {
  for (const change of ['off', 'off while the turn is set up', 'hung up'] as const) {
    let on = true, call = 1;
    await callWorld(async w => {
      await turn(w, '你好呀');
      assert.equal(await w.pause('我今天有点累'), true);
      await written(w, 2);
      let ends: Promise<string>;
      if (change === 'off while the turn is set up') {
        let go!: () => void;
        w.blockGroups(new Promise<void>(resolve => { go = resolve; }));
        ends = turn(w, '我今天有点累。');
        await until(() => w.rows().length === 2, 'the finished line');
        on = false; go();
      } else { if (change === 'off') on = false; else call++; ends = turn(w, '我今天有点累。'); }
      assert.equal(w.text(await ends), '好哒，我今天有点累。');
      assert.equal((await users(w)).length, 3, change);
      assert.deepEqual(w.earlyRows.map(row => row.outcome), [change === 'hung up' ? 'ended' : 'changed']);
      assert.ok((await w.claude.inputs()).at(-1)!.prompt!.includes(CALL_UNSAID_NOTE_ZH.trim()));
      assert.equal((await w.claude.spawns()).length, 1);
    }, { early: () => on, call: () => call });
  }
});

test('two pauses close together: only one half is ever at Claude at a time, and the whole sentence is answered once', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '你好呀');
    assert.equal(await w.pause('我想去#hold:never'), true);
    await written(w, 2);
    await w.pause('我想去北京'); // the first is still being stopped, or already gone
    const id = await turn(w, '我想去北京看雪');
    assert.equal(w.text(id), '好哒，我想去北京看雪');
    assert.equal(archived(w).filter(line => line.startsWith('user:')).length, 2);
    assert.ok(!JSON.stringify(w.records()).includes('#hold'));
    assert.ok(w.earlyRows.every(row => row.outcome !== 'used'));
    assert.equal((await w.claude.spawns()).length, 1);
  }, { early: () => true });
});

test('off: a clip offered at a pause is not listened to and nothing goes to Claude', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '你好呀');
    const inputs = JSON.stringify(await w.claude.inputs());
    assert.equal(await w.pause('我今天有点累'), false);
    assert.equal(JSON.stringify(await w.claude.inputs()), inputs);
    assert.deepEqual(w.earlyRows, []);
    await turn(w, '我今天有点累');
    assert.equal((await users(w)).length, 2);
  }, { early: () => false });
});

test('she is answering, or her voice is out: no thinking ahead', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '你好呀');
    w.voiced('somewhere');
    assert.equal(await w.pause('我今天有点累'), false, 'her voice is sounding');
    w.quiet();
    await w.say('讲个故事#hold:a');
    assert.equal(await w.pause('我今天有点累'), false, 'a reply is being written');
    w.claude.release('a');
  }, { early: () => true });
});

test('preparing her words ahead leaves no trace: her mood, the turn of her phrases, and what she has just brought up', CALL_TEST, async () => {
  await callWorld(async w => {
    await turn(w, '我周末想去看海边的灯塔');
    const { service } = w, scope = service.currentScope(), text = '我周末想去看海边的灯塔';
    const state = () => JSON.stringify([service.mood.get().revision, service.memory.recallRevision(), service.memory.list(scope).records, w.events.length, inspect((service.memory as unknown as { recallCooldown: object }).recallCooldown, { depth: 5 })]);
    const before = state(), changes = moodChanges(w);
    const phrase = service.mood.previewChatContext({ relaxed: true, language: null }), recall = JSON.stringify(service.memory.previewRecall(scope, text));
    assert.ok(recall.includes('灯塔'), 'fixture: there is something she would bring up');
    for (let i = 0; i < 3; i++) service.previewVoiceLeg(text, 'persona');
    assert.equal(changes(), 0); assert.equal(state(), before);
    assert.equal(service.mood.chatContext({ relaxed: true, language: null }), phrase);
    assert.equal(JSON.stringify(service.memory.retrieve(scope, text)), recall);
  }, { early: () => true });
});

// ---- the rules by themselves

test('only the window whose own open microphone it is may offer a half-said sentence', () => {
  const open = { sender: 77, binding: { captureSessionId: 'a' } };
  assert.equal(fromOpenCapture(open, 77, 'a'), true);
  assert.equal(fromOpenCapture(open, 78, 'a'), false); assert.equal(fromOpenCapture(open, 77, 'b'), false); assert.equal(fromOpenCapture(null, 77, 'a'), false);
});

test('the wiring: the switch, the call, the local recognizer, no shared picture, no visitor, no cut, no chat reply; the voice check is asked before the recognizer', async () => {
  const run = async (change: Record<string, unknown> = {}) => {
    const s = { on: true, call: true, owner: 'controls', engine: 'local', ready: true, screen: false, camera: false, visitor: false, other: false, waiting: false, locked: false, chat: false, mine: true, ...change };
    const did: string[] = [];
    const early = wireCallEarly({
      needs: { store: { current: { callEarlyThink: s.on } }, pending: new Map(s.chat ? [['x', { kind: 'chat' }]] : []), voiceCall: { on: s.call, controller: { owner: s.owner }, interruption: { waiting: s.waiting }, view: () => ({ since: 5 }) }, claudeChat: { dropThought: () => { did.push('drop'); } } },
      media: () => ({ screenSharing: s.screen, cameraSharing: s.camera, ...(s.locked ? { locked: true } : {}) }), voiceHost: () => ({ idle: () => CAPTURE, think: (_id: string, words: { text: string }) => { did.push('think ' + words.text); return leg(words.text); } }),
      voiceRoute: { engine: s.engine, transcribe: async () => { did.push('heard'); return '我今天有点累'; }, toneOf: () => null },
      foregroundAsr: { runBackground: (signal: AbortSignal, _current: () => boolean, recognize: (signal: AbortSignal) => Promise<string>) => recognize(signal) },
      localReady: () => s.ready, mine: async () => { did.push('mine?'); return s.mine; }, visitor: () => s.visitor, toOther: () => s.other, journal: () => {},
    } as unknown as CallEarlyNeeds);
    const taken = await early.offer('controls', wav); early.clear();
    return [taken, ...did];
  };
  assert.deepEqual(await run(), [true, 'mine?', 'heard', 'think 我今天有点累', 'drop']);
  for (const change of [{ on: false }, { on: undefined }, { call: false }, { owner: 'pet' }, { engine: 'compatible' }, { ready: false }, { screen: true }, { camera: true }, { visitor: true }, { other: true }, { waiting: true }, { locked: true }, { chat: true }]) // no-pet-ok: the window's own name
    assert.deepEqual(await run(change), [false], JSON.stringify(change));
  assert.deepEqual(await run({ mine: false }), [false, 'mine?'], 'not the user\'s voice: never recognized');
});

test('two legs of the same words are the same only when everything they tell her is: each source by itself, never the random codes or the seconds since', () => {
  const now: Record<string, string> = { mood: '平静', user: '', memory: '', length: '短', emoji: '' };
  let revision = 1;
  const sources = { scope: { characterId: 'a' }, persona: '公开原创角色', mood: { chatContext: () => now.mood }, userState: { chatContext: () => now.user }, recall: () => now.memory ? [{ id: 'm', text: now.memory }] : [],
    recallRevision: () => String(revision), recentLength: (at: number) => now.length + at, language: () => 'zh-CN',
    emoji: { emojiOffered: () => now.emoji ? [{ id: 'heart', meaning: now.emoji }] : [], emojiManner: () => undefined } } as unknown as VoiceLegSources;
  const held = prepareVoiceLeg(sources, '我今天有点累'), later = () => prepareVoiceLeg(sources, '我今天有点累。');
  assert.notEqual(held.persona, later().persona, 'fixture: the codes differ');
  assert.equal(sameLeg(held, later()), true);
  for (const key of ['mood', 'user', 'length', 'emoji']) {
    const was = now[key]; now[key] = '变了';
    assert.equal(sameLeg(held, later()), false, key); now[key] = was;
    assert.equal(sameLeg(held, later()), true);
  }
  revision++; assert.equal(sameLeg(held, later()), false, 'a memory changed or deleted since');
});

const leg = (text: string): PreparedVoiceLeg => ({ text }) as PreparedVoiceLeg;
const CAPTURE = {};
const wav = encodeWav(new Float32Array(1600).fill(0.1));
function rules(extra: Partial<CallEarlyPorts> = {}) {
  const state = { now: 0, call: 1 as unknown, text: '我今天有点累', capture: {} as object | null, allowed: true };
  const rows: EarlyJournalRow[] = [], sent: string[] = [], dropped: string[] = [], timers: { ms: number; run: () => void; off: boolean }[] = [];
  const early = new CallEarlyThink({ now: () => state.now, allowed: () => state.allowed, call: () => state.call, capture: () => state.capture,
    timers: { set: (run, ms) => { const timer = { ms, run, off: false }; timers.push(timer); return timer; }, clear: handle => { (handle as { off: boolean }).off = true; } },
    hear: async () => { state.now += 130; return { text: state.text, tone: null }; }, think: (_id, words) => { sent.push(words.text); return leg(words.text); },
    drop: id => { dropped.push(id); }, journal: row => { rows.push(row); }, ...extra });
  return { early, state, rows, sent, dropped, timers };
}

test('it may think only with the switch on, in this call, heard on this computer, with no picture, the user themselves, and no cut to tell', () => {
  const yes: EarlyState = { on: true, inCall: true, localRecognition: true, pictures: false, visitor: false, toOther: false, cutToTell: false, locked: false };
  assert.equal(mayThinkEarly(yes), true);
  for (const key of Object.keys(yes) as (keyof EarlyState)[]) assert.equal(mayThinkEarly({ ...yes, [key]: !yes[key] }), false, key);
});

test('small sounds, too little, a clip that is no clip or too long: nothing is sent', async () => {
  const w = rules();
  for (const text of ['嗯', '嗯嗯嗯', '好', '', '。。。']) { w.state.text = text; assert.equal(await w.early.offer('controls', wav), false, text); }
  w.state.text = '我今天有点累';
  assert.equal(await w.early.offer('controls', 'nonsense'), false);
  assert.equal(await w.early.offer('controls', encodeWav(new Float32Array(16_000 * 17))), false);
  assert.deepEqual(w.sent, []);
  assert.equal(await w.early.offer('controls', wav), true);
  assert.deepEqual(w.sent, ['我今天有点累']);
});

test('the user goes on while it is still being heard, or the capture changes: it is never sent', async () => {
  for (const change of ['go-on', 'capture', 'off', 'claim'] as const) {
    let open!: () => void;
    const gate = new Promise<void>(resolve => { open = resolve; });
    const w = rules({ hear: async () => { await gate; return { text: '我今天有点累', tone: null }; } });
    const offered = w.early.offer('controls', wav);
    if (change === 'go-on') w.early.goOn();
    if (change === 'capture') w.state.capture = {};
    if (change === 'off') w.state.allowed = false;
    if (change === 'claim') assert.equal(w.early.claim({ kind: 'initial', canonicalUserText: '我今天有点累' } as never, w.state.capture!), null);
    open();
    assert.equal(await offered, false, change);
    assert.deepEqual(w.sent, []); assert.deepEqual(w.rows, []);
  }
});

test('one line is taken over only by a new line of the same words in the same capture', async () => {
  const line = { kind: 'initial', canonicalUserText: '我今天，有点累。' };
  for (const [extra, capture, takes] of [[{}, 'same', true], [{ kind: 'continuation' }, 'same', false], [{ merged: true }, 'same', false], [{ priorUserText: '前面' }, 'same', false], [{}, 'other', false]] as const) {
    const w = rules(), mine = w.state.capture!;
    await w.early.offer('controls', wav);
    const got = w.early.claim({ ...line, ...extra } as never, capture === 'same' ? mine : {});
    assert.equal(!!got, takes, JSON.stringify(extra) + capture);
    assert.deepEqual(w.rows.map(row => row.outcome), takes ? [] : ['changed']);
    if (got) { w.early.settle(got.id, true); w.early.settle(got.id, false); }
    assert.equal(w.dropped.length, takes ? 0 : 1);
    assert.equal(w.rows.length, 1);
    assert.equal(w.timers.every(timer => timer.off), true);
  }
});

test('c622 finding 4: a thought is taken over only while she still may think ahead, in the call it was thought in; asked again, it answers the same', async () => {
  const line = { kind: 'initial', canonicalUserText: '我今天有点累。' } as never;
  for (const [change, outcome] of [['nothing', null], ['off', 'changed'], ['call', 'ended'], ['both', 'ended'], ['allowed fails', 'changed'], ['call fails', 'ended']] as const) {
    let broken = '';
    const w = rules({ allowed: () => { if (broken === 'allowed fails') throw Error('port'); return w.state.allowed; }, call: () => { if (broken === 'call fails') throw Error('port'); return w.state.call; } });
    assert.equal(await w.early.offer('controls', wav), true);
    broken = change;
    if (change === 'off' || change === 'both') w.state.allowed = false;
    if (change === 'call' || change === 'both') w.state.call = 2;
    const got = w.early.claim(line, w.state.capture!);
    assert.equal(!!got, outcome === null, change);
    assert.equal(w.early.claim(line, w.state.capture!), got, 'asked twice');
    assert.deepEqual(w.rows.map(row => row.outcome), outcome ? [outcome] : []); assert.equal(w.dropped.length, outcome ? 1 : 0);
  }
  // off after it was claimed, before her words are prepared
  const w = rules();
  await w.early.offer('controls', wav); assert.ok(w.early.claim(line, w.state.capture!));
  w.state.allowed = false;
  assert.equal(w.early.claim(line, w.state.capture!), null); assert.deepEqual(w.rows.map(row => row.outcome), ['changed']);
});

test('no finished sentence in time: it is dropped; the journal holds numbers and a word, never the sentence', async () => {
  const w = rules();
  await w.early.offer('controls', wav);
  assert.equal(w.timers[0].ms, VOICE_CALL_KNOBS.early.ttlMs);
  w.state.now += 8000; w.timers[0].run();
  assert.deepEqual(w.rows, [{ outcome: 'late', ms: 8000, hearMs: 130 }]);
  assert.equal(w.dropped.length, 1);
  assert.equal(w.early.claim({ kind: 'initial', canonicalUserText: '我今天有点累' } as never, w.state.capture!), null);
});

test('the brake: four of the last six wasted, and this call stops; the next call starts anew; hanging up counts for nothing', async () => {
  const w = rules();
  const wasted = async () => { assert.equal(await w.early.offer('controls', wav), true); w.early.goOn(); };
  for (let i = 0; i < 8; i++) { await w.early.offer('controls', wav); w.early.clear(); }
  assert.ok(w.rows.every(row => row.outcome === 'ended' && !row.brake));
  await wasted(); await wasted(); await wasted();
  await w.early.offer('controls', wav); const used = w.early.claim({ kind: 'initial', canonicalUserText: '我今天有点累' } as never, w.state.capture!)!; w.early.settle(used.id, true);
  assert.equal(w.rows.some(row => row.brake), false);
  await wasted();
  assert.equal(w.rows.at(-1)!.brake, true);
  assert.equal(await w.early.offer('controls', wav), false, 'no more in this call');
  w.state.call = 2;
  assert.equal(await w.early.offer('controls', wav), true, 'another call');
});

test('the voiceprint: someone else\'s voice is not listened to early, and a clip meant for the sample is left alone', async () => {
  const host = (check: string | null, enrolling = false) => { const seen: string[] = []; return { seen, enrolling, check: async () => { seen.push('check'); return check === null ? null : { check: check as never }; } }; };
  assert.equal(await mineSoFar(null, wav), true, 'not in use');
  assert.equal(await mineSoFar(host('you'), wav), true);
  assert.equal(await mineSoFar(host('not-you'), wav), false);
  assert.equal(await mineSoFar(host('unsure'), wav), true);
  assert.equal(await mineSoFar(host(null), wav), true, 'cannot tell: as for a finished clip');
  const enrolling = host('you', true);
  assert.equal(await mineSoFar(enrolling, wav), false); assert.deepEqual(enrolling.seen, []);
});

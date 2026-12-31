// The 'reply' group of the c646 - c648 audit (docs/claude/2026-12-25-audit-c646-648-reply.md). All words are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyAgain, type ReplySigns } from '../electron/brain/reply-again';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { LookContinuation, type CloserLookEntry, type ContinuableChat } from '../electron/brain/look-continuation';
import type { CompanionClaudeTask } from '../electron/brain/claude-session';
import { receiveUnboundSay, pauseCutForSend } from '../src/brain/pause-talk-send';
import { sayLine, type UnboundSayLine } from '../electron/unbound/say-line';
import { BoxLine } from '../src/unbound/input-line';
import { wireSeeAndSay } from '../electron/wiring/see-and-say-wiring';
import { closerLookNote } from '../shared/senses';
import { USER_SPEAKING, VISITOR_SPEAKING } from '../shared/senses/visitor-turn';
import { chatWorld } from './helpers/chat-world';
import { until } from './helpers/until';

const FIRST = '我在看窗外的云呢，刚好有一朵像你。';
const SIGNS: ReplySigns = { beats: false, tail: true, userText: '你好呀，今天过得怎么样？', chinese: true };
const TAIL = '\n<sh-state-0123456789abcdef>{"context":"neutral"}</sh-state-0123456789abcdef>';

/** The first reply, asked once more; the second one is `second`, and the caller cuts in during it when `cutIn`. */
async function again(first: string, second: string, options: { signs?: ReplySigns; cutIn?: boolean } = {}) {
  let seen = '', supersede: (() => boolean) | null = null;
  const signs = options.signs ?? SIGNS;
  const stream = replyAgain(
    async (_task, _signal, emit, control) => { control?.started?.(() => false); emit('delta', first); return { superseded: false, output: first }; },
    { signs: () => signs, now: () => 0, more: async (_task, _signal, emit) => {
      emit('delta', second);
      const merged = options.cutIn === true && supersede?.() === true;
      return { superseded: merged, output: second };
    } },
  );
  const outcome = await stream({ kind: 'chat', replyId: 'r1', prompt: 'x' } as never, new AbortController().signal,
    (type, text) => { if (type === 'delta') seen += text; }, { started: given => { supersede = given; } });
  return { seen, outcome };
}

test('646-7: the second ask is cut in on: her whole first sentence stays, the plan is not shown', async () => {
  const cut = await again(FIRST, 'Reply in Chinese as Gene, calm mood, was daydreaming.' + TAIL, { cutIn: true });
  assert.equal(cut.seen, FIRST);
  assert.equal(cut.outcome.superseded, true, 'the next leg still answers both');
  assert.ok(cut.outcome.output.includes(FIRST));
  const scrap = await again('分 2026-12-23。', 'Reply in Chinese, casual.', { cutIn: true });
  assert.equal(scrap.seen, '', 'a scrap is not let out by being cut in on');
});

test('646-8: a plan in English that quotes her Chinese line does not take its place; her own Chinese with English quoted does', async () => {
  const signs: ReplySigns = { ...SIGNS, tail: false };
  for (const plan of [`Reply in Chinese as 阿野: "${FIRST}" calm.`, `Reply in Chinese as 阿野: “${FIRST}” calm.`, `Keep it calm: 「${FIRST}」 done.`,
    `Reply in Chinese as 阿野: ${FIRST} calm.`, `Respond in Chinese, something like ${FIRST}`]) {
    let shown = '';
    const protocol = new MoodReplyProtocol(text => { shown += text; }, { opening: 'fixed', chineseChat: true, userText: signs.userText, speakOnly: true } as never);
    const { seen } = await again(FIRST, plan, { signs });
    protocol.push(seen); protocol.finish(true);
    assert.equal(shown.trim(), FIRST, plan);
  }
  for (const hers of ['那首歌叫 "Shape of You and Me Tonight"，好听。', '他说 “see you tomorrow my dear friend” 就走啦。'])
    assert.equal((await again(FIRST, hers, { signs })).seen, hers, hers);
});

test('648-7: a voice change while the turn starts applies from her next reply; read-aloud turned off still silences this one', async () => {
  for (const off of [false, true]) {
    let current: any = {
      provider: { kind: 'claude', model: 'opus' }, persona: 'P', model: { path: 'm.pmx', url: 'u' },
      tts: { provider: 'system' }, voice: { pauseTalk: false, firstChunk: 'sentence', enabled: true, volume: 1 },
      pet: { alwaysOnTop: false, visible: true, followMouse: false, breath: true }, // no-pet-ok: the settings' own field name
    };
    const commits: any[] = [], freezes: any[] = [], replies: any[] = [];
    const world = chatWorld({
      stream: ['hi'],
      env: {
        store: { directory: 'tmp/profile', get current() { return current; } },
        faceTurnFor: async () => {
          current = { ...current, tts: { provider: 'fish' }, voice: { ...current.voice, enabled: !off } };
          return { ...USER_SPEAKING, line: '' };
        },
        completedReplySpeech: {
          beginCommit: (_owner: number, _id: string, _scope: string, options: unknown) => { commits.push(options); return {}; },
          append: () => {}, record: () => true, cancelPending: () => {},
        },
        freezeTurnSpeechStyle: (_styles: unknown, options: any) => { freezes.push(options); },
        characterTtsConfig: (settings: any) => ({ provider: settings.tts?.provider ?? 'system' }),
        giveTypedReplyToVoice: (_links: unknown, reply: any) => { replies.push(reply); reply.complete('calm'); return false; },
        completeReading: (_styles: unknown, _mood: unknown, options: any) => { replies.push(options); return true; },
      },
    });
    world.send('turn-1');
    await until(() => world.settled('turn-1'), 'chat turn settled');
    assert.equal(commits[0].voice, 'system');
    assert.equal(freezes[0].config.provider, 'system', 'the frozen voice is the one the turn began with');
    assert.equal(replies[0].voiceOn, !off, 'read-aloud off is the user cutting her voice: it holds at once');
    assert.equal(replies[1].config.provider, 'system', 'the finished reading too');
  }
});

/** Her reply asks for a closer look; `visitor`: what the face check says when asked. */
async function closerLook(reply: string, visitor: () => boolean) {
  const captures: string[] = [], notes: string[] = [], entries: CloserLookEntry[] = [];
  let shown = '';
  const chat: ContinuableChat = {
    async stream(_task, _signal, emit) { emit('delta', reply); return { superseded: false, output: reply }; },
    async continueReply(task, _signal, emit) { void task.imageDataUrls; notes.push(task.prompt); emit('delta', '<sh-open>这次没看。'); return { superseded: false, output: '' }; },
  };
  const look = new LookContinuation({ senses: () => ({ camera: true, screen: true }), visitor,
    capture: async sense => { captures.push(sense); return { dataUrls: () => ['data:image/jpeg;base64,AA'] }; },
    note: (sense, seen, off) => closerLookNote(sense, seen, 'zh-CN', '<sh-open>', off), journal: entry => entries.push(entry),
    knobs: { closerLook: true, closerTimeoutMs: 1000, dots: '……' }, opening: '<sh-open>' });
  await look.stream(chat, { kind: 'chat', model: 'm', workingDirectory: '.', writable: false, prompt: 'p', replyId: 'r1' } as CompanionClaudeTask,
    new AbortController().signal, (_type, text) => { shown += text; });
  return { captures, notes, entries, shown };
}

test('留-10: on a turn taken for a visitor\'s, her look mark takes no picture of the screen or through the camera', async () => {
  for (const mark of ['⟦look-screen⟧', '⟦look-camera⟧']) {
    const words = await closerLook(`<sh-open>我看看${mark}`, () => true);
    assert.deepEqual([words.captures, words.notes], [[], []], mark);
    assert.ok(words.shown.includes('我看看') && !words.shown.includes('⟦look'), words.shown);
    const bare = await closerLook(`<sh-open>${mark}`, () => true);
    assert.deepEqual(bare.captures, []);
    assert.match(bare.notes[0], /认成.*不是用户/u, 'she is told why, not that the sense is off');
    assert.doesNotMatch(bare.notes[0], /关着/u);
    assert.deepEqual(bare.entries.map(({ outcome, why }) => [outcome, why]), [['cancelled', 'visitor']]);
  }
  assert.deepEqual((await closerLook('<sh-open>我看看⟦look-screen⟧', () => false)).captures, ['screen'], 'the user\'s own turn: as before');
  let asked = 0;
  assert.deepEqual((await closerLook('<sh-open>我看看⟦look-screen⟧', () => asked++ === 0)).captures, [], 'a visitor\'s turn stays one when they step away mid-reply');
});

test('留-10: the wiring hands the face check to her closer look', async () => {
  const see = wireSeeAndSay({ seeing: () => ({ camera: true, screen: true }), visitor: () => true, screenKey: () => 'k', thumbnail: async () => null, sampleCamera: async () => null,
    language: () => 'zh-CN', fromDataURL: () => { throw new Error('unused'); }, journal: () => {} });
  let captured = 0;
  const part = see.finish({ closer: async () => { captured++; return null; } } as never);
  await part.stream({ async stream(_task, _signal, emit) { emit('delta', '<sh-open>我看看⟦look-screen⟧'); return { superseded: false, output: '' }; }, continueReply: async () => null })(
    { kind: 'chat', replyId: 'r1', prompt: 'p' } as CompanionClaudeTask, new AbortController().signal, () => {});
  assert.equal(captured, 0);
});

/** A line from the full-screen box: `bubble` is what her bubble says was not shown; the hidden chat window has its own count. */
async function fromBox(bubble: { id: string; shown: number } | null, stage: Parameters<typeof sayLine>[0]['stage']) {
  let line: UnboundSayLine | undefined, sent: unknown = 'not sent';
  sayLine({ controlsAlive: () => true, interruptReply: () => bubble, stage, send: value => { line = value; } }, '等一下');
  await receiveUnboundSay(line, { box: () => ({ value: '' }), answering: () => false, stop: async () => {},
    send: async () => { sent = pauseCutForSend({ interrupt: () => ({ id: 'r1', shown: 3 }) }) ?? null; return 'sent'; }, ack: () => {} });
  return sent;
}

test('留-13: alone on stage, a line from the box goes by what her bubble showed, not by the chat window nobody sees', async () => {
  assert.equal(await fromBox(null, undefined), null, 'the bubble showed it all: she is not told it went unseen');
  assert.deepEqual(await fromBox({ id: 'r1', shown: 7 }, undefined), { id: 'r1', shown: 7 });
  // Said to someone beside her: her bubble did not count that reply, so the window's own count stands (as before).
  const beside = () => ({ addresseeId: () => 'other', keys: () => ['main', 'other'], windowOf: () => 'main' }) as never;
  assert.deepEqual(await fromBox(null, beside), { id: 'r1', shown: 3 });
  // A bare line (not from the box: nobody asked the bubble) keeps the window's own count.
  let bare: unknown;
  await receiveUnboundSay('嗯', { box: () => ({ value: '' }), answering: () => false, stop: async () => {}, send: async () => { bare = pauseCutForSend({ interrupt: () => ({ id: 'r1', shown: 3 }) }); return 'sent'; }, ack: () => {} });
  assert.deepEqual(bare, { id: 'r1', shown: 3 });
});

test('留-14: a line that came back says whom it was for when the box turns to someone else', () => {
  const box = new BoxLine();
  let field = box.opened('', { text: '晚饭吃什么', hint: 'h' }, '甲');
  assert.equal(box.meantFor('甲'), undefined);
  field = box.opened(field, undefined, '乙');
  assert.equal(field, '晚饭吃什么');
  assert.equal(box.meantFor('乙'), '甲');
  field = box.opened(field, { text: '另一句', hint: 'h', keep: true }, '乙');
  assert.equal(box.meantFor('乙'), '甲', '甲\'s line is still in the field');
  box.handed(field);
  field = box.opened('', undefined, '乙');
  assert.equal(box.meantFor('乙'), undefined, 'sent: nothing left to say');
  // Dropped while the box stays open: it was meant for the one the box was for.
  box.opened('', undefined, '甲'); box.handed('晚饭吃什么'); box.dropped();
  box.opened('晚饭吃什么', undefined, '乙');
  assert.equal(box.meantFor('乙'), '甲');
  box.letGo();
  assert.equal(box.meantFor('乙'), undefined);
});

/** Her chat stream as the app wires it (see-and-say-wiring), with a bare look mark; `notes`: what she is told. */
async function wiredLook(visitor: () => boolean, capture: () => void = () => {}, visitorTurn?: boolean) {
  const notes: string[] = [], images: string[][] = [];
  let captured = 0;
  const see = wireSeeAndSay({ seeing: () => ({ camera: true, screen: true }), visitor, screenKey: () => 'k', thumbnail: async () => null, sampleCamera: async () => null,
    language: () => 'zh-CN', fromDataURL: () => { throw new Error('unused'); }, journal: () => {} });
  const part = see.finish({ closer: async () => { captured++; capture(); return { dataUrls: () => ['data:image/jpeg;base64,AA'] }; } } as never);
  await part.stream({ async stream(_task, _signal, emit) { emit('delta', '<sh-open>⟦look-screen⟧'); return { superseded: false, output: '' }; },
    async continueReply(task, _signal, emit) { images.push(task.imageDataUrls ?? []); notes.push(task.prompt); emit('delta', '<sh-open>这次没看。'); return { superseded: false, output: '' }; } }, visitorTurn)(
    { kind: 'chat', replyId: 'r1', prompt: 'p' } as CompanionClaudeTask, new AbortController().signal, () => {});
  return { captured, notes, images };
}

test('留-10: as the app is wired, she is told the picture was not taken because of who is there, not that it failed or is off', async () => {
  const { captured, notes } = await wiredLook(() => true);
  assert.equal(captured, 0);
  assert.match(notes[0], /认成.*不是用户/u);
  assert.doesNotMatch(notes[0], /关着|没拿到/u);
});

test('留-10: someone else sits down while the clear picture is being taken: it is not sent', async () => {
  let there = false;
  const { captured, notes, images } = await wiredLook(() => there, () => { there = true; });
  assert.equal(captured, 1);
  // As for "别看" said while she waited: she does not look, and her reply ends where it was.
  assert.deepEqual([images, notes], [[], []]);
});

test('留-10: a turn the chat already took for a visitor\'s stays one though the face check has turned back before her reply', async () => {
  const { captured, notes } = await wiredLook(() => false, () => {}, true);
  assert.equal(captured, 0);
  assert.match(notes[0], /认成.*不是用户/u);
  assert.equal((await wiredLook(() => false, () => {}, false)).captured, 1);
});

test('留-10: the typed chat turn tells her closer look whose turn it is', async () => {
  for (const visitor of [true, false]) {
    let told: boolean | undefined;
    const world = chatWorld({
      stream: ['hi'],
      seeAndSay: { line: () => '', glanceMark: () => undefined,
        stream: (chat: { stream: (...args: unknown[]) => unknown }, visitorTurn?: boolean) => { told = visitorTurn; return (...args: unknown[]) => chat.stream(...args); } },
      env: { faceTurnFor: async () => ({ ...(visitor ? VISITOR_SPEAKING : USER_SPEAKING), line: '' }) },
    });
    world.send('turn-1');
    await until(() => world.settled('turn-1'), 'chat turn settled');
    assert.equal(told, visitor);
  }
});

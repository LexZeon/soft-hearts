/**
 * Who sits there, for what the screen and the sounds set off and for the chime-ins on the full-screen stage (docs/claude/2026-12-25-who-sits-there.md;
 * the user's yes of 12-24). The same face check as before she speaks first. Someone else clearly there: her own reactions are not made or not shown and
 * the turn goes back; on stage she may still chime in with the guest, with nothing of the user's in what she is told. Uncertain counts as the user.
 * Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { AmbientComments, type AmbientCommentOffer, type AmbientCommentSession } from '../electron/senses/ambient-comments';
import { ListenProactive } from '../electron/senses/listen-together/proactive';
import { ProactiveVision } from '../electron/senses/proactive-vision';
import { SenseRouterHost, type SenseRouterPorts } from '../electron/senses/sense-router/host';
import { WatchFactsTurn, type WatchFactsTurnPorts } from '../electron/senses/watch-continuity/facts-turn';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { OpeningHost } from '../electron/brain/opening-host';
import { ChimeIn, type ChimeInPorts } from '../electron/brain/stage-chat/chime-in';
import { ChimeTurns, type ChimeTurnPorts } from '../electron/brain/stage-chat/turns';
import { StageHearing } from '../electron/brain/stage-chat/hearing';
import type { ChimeFacts } from '../electron/brain/stage-chat/facts';
import { voiceSpeakerFor } from '../electron/senses/face/chat-turn';
import { createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot, type MoodCue } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood';
import type { ListenNote } from '../shared/senses/listen-together';
import { wiringNodes } from './helpers/wiring-source';
import { until } from './helpers/until';

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
const lease = () => { const controller = new AbortController(); return { signal: controller.signal, commit: () => !controller.signal.aborted, cancel: () => controller.abort() }; };
const gate = { busy: false, setScope: () => {}, tryAcquire: lease };
const session: AmbientCommentSession = { owner: 1, sessionId: 's', startedAt: 0, captureReadyAt: 0, mode: 'music', scope: { characterId: 'gene', providerScope: 'p' }, contextIdentity: 'ctx' };
const view = (cue: MoodCue): MoodView => ({ characterId: 'gene', revision: 1, token: 't', developerMode: false, expressions: true, parameters: DEFAULT_MOOD_PARAMETERS, gesture: null,
  snapshot: { ...getMoodSnapshot(createMoodState(40_000), 40_000), cue } });
/** The room: whether someone else is clearly there, and the turns given back (what the wiring's port does with OpeningHost.turnedAway). */
function room() {
  const there = { visitor: false }, back: string[] = [];
  return { there, back, turnedAway: (id: string) => { if (!there.visitor) return false; if (!back.includes(id)) back.push(id); return true; } };
}

test('a turn she gives up because someone else sat down goes back, once; with the user there nothing happens', () => {
  let visitor = false;
  const released: string[] = [], refunded: string[] = [];
  const opening = new OpeningHost({ loop: { claims: () => false, asleep: () => false, quietNow: () => ({ quiet: false }), restReminderDue: () => false, canTake: () => false } as never,
    innerOn: () => true, developerMode: () => false, clock: () => 1000, random: () => 0.5, visitor: () => visitor, releaseSpeech: cue => { released.push(cue.id); },
    budget: { room: () => ({ factor: 1, words: '' }), spend: () => {}, refund: (_who: string, id: string) => { refunded.push(id); } } as never,
    // She picks the screen every time: the real choice rolls its own dice.
    chooser: { choose: () => ({ id: 'screen', label: '', why: [], weights: '' }), settle: () => {}, last: () => null, note: () => {} } as never });
  const cue: MoodCue = { id: 'v', kind: 'speech', at: 1000, until: 9000 };
  assert.equal(opening.claim(cue, { vision: () => true }, { characterId: 'gene', snapshot: { primary: 'calm' } as never, parameters: DEFAULT_MOOD_PARAMETERS }), 'vision');
  assert.equal(opening.turnedAway('v'), false);
  assert.deepEqual(released, []);
  visitor = true;
  assert.equal(opening.turnedAway('v'), true);
  assert.equal(opening.turnedAway('v'), true);
  assert.deepEqual([released, refunded], [['v'], ['v']]);
});

test('the look at the screen: someone sits down while her line is thought of, or before it is taken as shown: not said, the turn goes back', async () => {
  for (const when of ['before', 'thinking', 'offered', 'never'] as const) {
    const r = room(), speech = new ProactiveSpeechGate(() => 1000);
    speech.setScope('scope');
    const offered: string[] = [], revoked: string[] = [], archived: string[] = [];
    let captures = 0;
    const answer = deferred<string>();
    const engine = new ProactiveVision({ gate: speech, clock: () => 1000, turnedAway: r.turnedAway,
      capture: async () => { captures++; return [{ source: 'screen', dataUrl: 'data:image/jpeg;base64,YQ==' }]; },
      generate: () => answer.promise, offer: message => { offered.push(message.text); }, current: () => true,
      present: async () => true, presentationCurrent: () => true, archive: async m => { archived.push(m.text); }, cancelOffer: id => { revoked.push(id); } });
    if (when === 'before') r.there.visitor = true;
    const run = engine.start('scope', { id: 'cue', kind: 'speech', until: 4000 }, true);
    await flush();
    if (when === 'thinking') r.there.visitor = true;
    answer.resolve('你又在看那份报告呀');
    await run;
    if (when === 'offered') r.there.visitor = true;
    const shown = await engine.ack('cue');
    await flush();
    assert.equal(captures, when === 'before' ? 0 : 1, when);
    assert.deepEqual([offered.length, archived.length, shown, r.back], when === 'never' ? [1, 1, true, []] : [when === 'offered' ? 1 : 0, 0, false, ['cue']], when);
    if (when === 'offered') assert.deepEqual(revoked, ['cue'], 'the window takes it back');
    assert.equal(speech.busy, false, when);
    engine.dispose(); speech.dispose();
  }
});

test('a comment on the computer\'s sound: someone sits down while it is thought of or before it is taken as shown', async () => {
  for (const when of ['before', 'thinking', 'offered', 'never'] as const) {
    const r = room(), answer = deferred<string>(), offered: AmbientCommentOffer[] = [], kept: string[] = [];
    let asked = 0;
    const comments = new AmbientComments({ gate, now: () => 40_000, currentSession: () => session, canComment: () => true, persona: () => '合成角色', moodText: () => '', turnedAway: r.turnedAway,
      store: { context: () => [{ id: 's:1', sessionId: 's', mode: 'music', startedAt: 38_000, endedAt: 39_000, text: '公开歌词。', language: { status: 'detected', language: 'zh', source: 'provider' },
        source: 'system-audio', title: '', tags: [], createdAt: 9000, excerpt: '公开歌词。', totalCharacters: 5, truncated: false }],
        appendComment: async (_scope, input) => { kept.push(input.text); return { comment: { ...input, source: 'ambient-assistant-comment' }, inserted: true }; }, recordUserResponse: async () => null },
      generate: () => { asked++; return answer.promise; }, offer: offer => { offered.push(offer); } });
    if (when === 'before') r.there.visitor = true;
    comments.observe(view({ id: 'cue', kind: 'speech', at: 40_000, until: 43_000, source: { kind: 'ambient', sessionId: 's', observationId: 's:1' } }));
    if (when === 'thinking') r.there.visitor = true;
    answer.resolve('{"comment":"这首歌你常听呢"}');
    await flush();
    if (when === 'offered') r.there.visitor = true;
    // What the window asks before it reads the line out: not for someone else either.
    if (offered[0]) assert.equal(!!comments.awaitingPresentation(1, offered[0].id), when === 'never', when);
    const said = offered[0] ? await comments.acknowledge(1, offered[0].id) : null;
    assert.equal(asked, when === 'before' ? 0 : 1, when);
    assert.deepEqual([offered.length, kept.length, !!said, r.back], when === 'never' ? [1, 1, true, []] : [when === 'offered' ? 1 : 0, 0, false, ['cue']], when);
  }
});

test('her line at a pause of what they listen to: the same', async () => {
  for (const when of ['before', 'thinking', 'offered', 'never'] as const) {
    const r = room(), answer = deferred<string>(), offered: AmbientCommentOffer[] = [];
    let asked = 0;
    const note: ListenNote = { id: 'n', characterId: 'gene', segmentId: 'x', kind: 'music', what: '歌', gist: '一首歌', mood: '怀念', points: ['夏天'], mention: true, hook: '',
      startedAt: 0, endedAt: 0, local: false, languages: ['zh'], createdAt: 0, updatedAt: 0, rolls: 0, talkedAt: null };
    const listen = new ListenProactive({ gate, now: () => 40_000, currentSession: () => session, canComment: () => true, persona: () => '合成角色', moodText: () => '', turnedAway: r.turnedAway,
      generate: () => { asked++; return answer.promise; }, offer: offer => { offered.push(offer); }, mood: () => null, readNote: () => note, talked: () => {}, will: () => true,
    });
    listen.candidate(note, 'ended');
    const source = listen.nextSourceObservation()!;
    if (when === 'before') r.there.visitor = true;
    listen.observe(view({ id: 'cue', kind: 'speech', at: 40_000, until: 43_000, source }));
    if (when === 'thinking') r.there.visitor = true;
    answer.resolve('{"comment":"这首好怀念啊"}');
    await flush();
    if (when === 'offered') r.there.visitor = true;
    // What the window asks before it reads the line out: not for someone else either.
    if (offered[0]) assert.equal(!!listen.awaitingPresentation(1, offered[0].id), when === 'never', when);
    const said = offered[0] ? await listen.acknowledge(1, offered[0].id) : null;
    assert.equal(asked, when === 'before' ? 0 : 1, when);
    assert.deepEqual([offered.length, !!said, r.back], when === 'never' ? [1, true, []] : [when === 'offered' ? 1 : 0, false, ['cue']], when);
  }
});

test('the line after her reply (a look she took): the user\'s turn, someone else there when it is ready: not said; a guest\'s own turn is answered', async () => {
  for (const [start, later, said] of [[false, true, 0], [true, true, 1], [false, false, 1]] as const) {
    const there = { visitor: start as boolean }, published: string[] = [];
    let id = 0;
    const ports: SenseRouterPorts = { enabled: () => true, on: () => ({ camera: true, screen: false, transcript: false }), identity: () => 'i', conversation: () => 'c',
      capture: async () => 'data:image/jpeg;base64,YQ==', heard: () => null, visitor: () => there.visitor,
      ask: async (_prompt, system) => system.includes('感知判定员') ? '{"senses":["camera"]}' : '他举着杯子。',
      line: async () => { there.visitor = later; return '{"text":"看到杯子啦"}'; },
      character: () => ({ id: 'gene', persona: '合成角色', language: '' }), mood: () => '', free: () => true,
      publish: message => { published.push(message.text); queueMicrotask(() => router.done(true, { id: message.id, shown: true })); return true; },
      speechStyle: () => {}, archive: async () => {}, log: () => {}, createId: () => `t${++id}` };
    const router: SenseRouterHost = new SenseRouterHost(ports);
    router.userTurn('m', '你看我手里', { merged: false });
    router.firstChar('m');
    router.replyDone('m', true, '我看看');
    await until(() => router.stats.lines === 1);
    await flush();
    assert.equal(published.length, said, `${start} then ${later}`);
    router.dispose();
  }
});

test('her turn after the screen share was lost: someone else there, before or after her line is made: nothing is said, the facts wait', async () => {
  for (const when of ['before', 'thinking', 'never'] as const) {
    let visitor = false, asked = 0;
    const published: string[] = [];
    const turn: WatchFactsTurn = new WatchFactsTurn({ chatModel: () => 'm', character: () => ({ id: 'gene', persona: '合成角色', language: '' }), mood: () => '', identity: () => 'i', available: () => true,
      visitor: () => visitor, recentChat: () => '聊过体检', line: async () => { asked++; if (when === 'thinking') visitor = true; return '{"text":"诶，断了"}'; }, free: () => true,
      publish: message => { published.push(message.text); queueMicrotask(() => turn.done(true, { id: message.id, shown: true })); return true; },
      speechStyle: () => {}, archive: async () => {}, sleep: async () => undefined } satisfies WatchFactsTurnPorts);
    if (when === 'before') visitor = true;
    assert.equal(await turn.say('14:32 断了。', 'gene'), when === 'never' ? 'said' : 'undelivered', when);
    assert.deepEqual([asked, published.length], [when === 'before' ? 0 : 1, when === 'never' ? 1 : 0], when);
  }
});

const PRIVATE = /称呼阿树|阿树很累|原话|体检|屏幕上的病历|复查|不在电脑前|在忙|上一次开口/u;
function turnsRig(over: Partial<ChimeTurnPorts> = {}) {
  const prompts: string[] = [], shown: string[] = [];
  let clock = 0;
  const turns = new ChimeTurns({ chatModel: () => '', character: () => ({ persona: '（One 的角色卡）', language: '称呼阿树' }), mood: () => '阿树很累', kept: () => '原话', history: () => '聊过体检', sight: () => '屏幕上的病历',
    available: () => true, decide: async () => '{"speak":true}', line: async prompt => { prompts.push(prompt); return '{"text":"欢迎呀"}'; }, free: () => true, onStage: () => true,
    show: (_id, _line, text) => { shown.push(text); return true; }, speaking: () => false, release: () => {}, archive: async () => {},
    clock: () => clock, sleep: async ms => { clock += ms; await new Promise(resolve => setImmediate(resolve)); }, createId: () => 'x', ...over });
  return { turns, prompts, shown };
}
const facts: ChimeFacts = { self: 'one', selfName: 'One', present: [{ id: 'gene', name: 'Gene' }, { id: 'one', name: 'One' }], recent: [{ id: 'a', speaker: 'gene', text: '你好', at: 0 }], streak: 1, sinceUserMs: null, userBusy: null, userAway: null };

test('on stage with a guest she still chimes in, told none of the user\'s own things; with the user there they are all in', async () => {
  for (const visitor of [true, false]) {
    const r = turnsRig({ visitor: () => visitor });
    assert.equal(await r.turns.speak('one', facts, new AbortController().signal), 'said');
    assert.match(r.prompts[0]!, /（One 的角色卡）/u);
    assert.match(r.prompts[0]!, /你好/u);
    for (const own of ['称呼阿树', '阿树很累', '原话', '聊过体检', '屏幕上的病历']) assert.equal(r.prompts[0]!.includes(own), !visitor, `${own} ${visitor}`);
  }
});

test('on stage: someone sits down while a line made with the user\'s things is thought of: never shown; her wait and her alarm are not said to a guest', async () => {
  let visitor = false;
  const late = turnsRig({ visitor: () => visitor, line: async () => { visitor = true; return '{"text":"明天复查别忘了"}'; } });
  assert.equal(await late.turns.speak('one', facts, new AbortController().signal), 'dropped');
  assert.deepEqual(late.shown, []);
  for (const own of [{ waited: '你在等回话' }, { alarm: '提醒：复查' }]) {
    const r = turnsRig({ visitor: () => true });
    assert.equal(await r.turns.speak('one', { ...facts, ...own }, new AbortController().signal), 'dropped');
    assert.deepEqual([r.prompts, r.shown], [[], []]);
  }
});

test('on stage: the round with a guest reads only what was said with them, and nothing about the user; a reply made to the user starts none', async () => {
  const there = { visitor: false }, asked: ChimeFacts[] = [];
  const chime = new ChimeIn({ enabled: () => true, present: () => ['gene', 'one'], name: id => id, ask: async (_id, given) => { asked.push(given); return false; }, speak: async () => 'said',
    user: () => ({ busy: true, away: true }), journal: () => {}, clock: () => 10_000, visitor: () => there.visitor } satisfies ChimeInPorts);
  const hearing = new StageHearing({ present: () => ['gene', 'one'], scopeOf: () => ({ characterId: 'x', providerScope: 'p' }), speaker: id => ({ characterId: id, name: id }),
    append: async () => {}, heard: line => chime.heard(line), userSpoke: at => chime.userSpoke(at) });
  const scope = { characterId: 'gene', providerScope: 'p' };
  hearing.event({ kind: 'begin', scope, turnId: 't1', at: 1000 });
  hearing.event({ kind: 'said', scope, turnId: 't1', at: 2000, text: '那明天记得复查', user: { text: '我明天去体检', at: 1000 } });
  await flush();
  assert.equal(asked.length, 1);
  there.visitor = true;
  hearing.event({ kind: 'said', scope, turnId: 't2', at: 3000, text: '我刚才说的复查', user: { text: '我去复查', at: 2900 } });
  await flush();
  assert.equal(asked.length, 1, 'a reply to the user is not passed round in front of someone else');
  hearing.event({ kind: 'begin', scope, turnId: 't3', at: 4000, speaker: 'visitor' });
  hearing.event({ kind: 'said', scope, turnId: 't3', at: 5000, text: '你好呀，欢迎' });
  await flush();
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1]!.recent.map(line => line.text), ['你好呀，欢迎']);
  assert.deepEqual([asked[1]!.sinceUserMs, asked[1]!.userBusy, asked[1]!.userAway], [null, null, null]);
  assert.doesNotMatch(JSON.stringify(asked[1]), PRIVATE);
  there.visitor = false;
  hearing.event({ kind: 'said', scope, turnId: 't4', at: 6000, text: '回来啦' });
  await flush();
  assert.equal(asked[2]!.recent.length, 6, 'the user is back: all of it (the last six lines)');
});

test('on stage: someone sits down between her yes and her line: a line about what was said to the user is not made', async () => {
  const there = { visitor: false };
  let spoke = 0;
  const rows: string[] = [];
  const chime = new ChimeIn({ enabled: () => true, present: () => ['gene', 'one'], name: id => id, ask: async () => { there.visitor = true; return true; }, speak: async () => { spoke++; return 'said'; },
    user: () => ({ busy: null, away: null }), journal: row => { rows.push(`${row.step}:${row.outcome}`); }, clock: () => 1, visitor: () => there.visitor });
  chime.heard({ id: 'u', speaker: null, text: '我明天去体检', at: 1, to: 'gene' });
  chime.heard({ id: 'a', speaker: 'gene', text: '好', at: 2 });
  await flush();
  assert.equal(spoke, 0);
  assert.deepEqual(rows, ['ask:yes', 'line:dropped']);
});

/** The wiring's own property `name` in the object given to `owner` (`new X({…})`, `x({…})` or `const owner = {…}`), evaluated in `env`. */
function wired(owner: string, name: string, env: Record<string, unknown>): (...given: unknown[]) => unknown {
  const found = wiringNodes((node, ast): node is ts.PropertyAssignment => {
    if (!ts.isPropertyAssignment(node) || node.name.getText(ast) !== name || !ts.isObjectLiteralExpression(node.parent)) return false;
    const to = node.parent.parent;
    return ((ts.isNewExpression(to) || ts.isCallExpression(to)) && to.expression.getText(ast) === owner) || (ts.isVariableDeclaration(to) && to.name.getText(ast) === owner);
  });
  assert.equal(found.length, 1, `${owner}.${name}`);
  const code = ts.transpileModule(`(${found[0]!.node.initializer.getText(found[0]!.ast)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function('__env', `with (__env) { return ${code} }`)(env);
}

test('the app wires the same face check, and the giving back, into every one of them', () => {
  const face = { state: 'not-you' as 'you' | 'not-you' }, back: string[] = [];
  const env = { voiceSpeakerFor, faceCheck: { host: { state: () => face.state } },
    innerLoopHost: { opening: { turnedAway: (id: string) => { back.push(id); return true; } } } } as Record<string, unknown>;
  env.needs = env.innerLoopHost && { innerLoopHost: env.innerLoopHost };
  for (const owner of ['ChimeTurns', 'ChimeIn', 'WatchFactsTurn', 'createSenseRouter']) {
    const port = wired(owner, 'visitor', env);
    face.state = 'not-you'; assert.equal(port(), true, owner);
    face.state = 'you'; assert.equal(port(), false, owner);
  }
  for (const owner of ['ProactiveVision', 'commentPorts']) assert.equal(wired(owner, 'turnedAway', env)(owner), true, owner);
  assert.deepEqual(back, ['ProactiveVision', 'commentPorts']);
});

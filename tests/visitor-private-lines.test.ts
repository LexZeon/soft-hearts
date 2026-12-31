// A visitor's turn (I-135: the camera says clearly that someone else sits at the computer; docs/claude/2026-12-24-visitor-private-lines.md): what is between
// her and the user is not handed over in it, and nothing of it is used up, so the user still gets it on their own next turn. The app's own wiring over the
// real hosts, in memory or in a temporary folder. Made-up words only.
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chatWorld, evaluate, settle } from './helpers/chat-world';
import { waiting, DUE, NOW, SEC, presence } from './helpers/i304-rig';
import { wiringFunction } from './helpers/wiring-source';
import { CompanionService } from '../electron/brain/companion';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { milestoneTurnLine } from '../electron/wiring/card-milestone-wiring';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { faceTurnFor, voiceSpeakerFor } from '../electron/senses/face/chat-turn';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { createHerDayChatPort } from '../electron/memory/her-day/chat-port';
import { createTurnAwareness } from '../electron/brain/turn-awareness-host';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { joinHintLines, SpecialDayHost } from '../electron/memory/special-day/host';
import { UpcomingAsk } from '../electron/memory/upcoming/ask';
import { CallBeats } from '../electron/voice/voice-call/beats';
import { FakeUpcomingBook } from '../shared/behaviors/upcoming/fake';
import { askLine, topicText } from '../shared/behaviors/upcoming/ask';
import { specialDayHintLine } from '../shared/memory/special-day';
import { careAskedLine, careKindsAsked } from '../shared/senses/care-asked';

const HOUR = 3_600_000, DAY = new Date(2026, 10, 10, 15, 0).getTime();
type Face = { state: 'you' | 'not-you' };
const faceCheck = (face: Face, photo?: () => Promise<'you' | 'not-you'>) => ({ host: { state: () => face.state, strangerLine: () => 'NOT-THEM' }, checkPhoto: photo ?? (async () => face.state) });
const only = async (run: () => Promise<void>) => { const at = Date.now; Date.now = () => DAY; try { await run(); } finally { Date.now = at; } };

/** Signals agreed and used, the real host (as tests/thirteen-merge-review.test.ts makes it). */
async function agreedSignals() {
  const store = new SecretSignalStore(() => '', async () => {});
  const signals = new SecretSignalHost({ on: () => true, store: Object.assign(store, { load: async () => {} }), characterId: () => 'c1', now: () => null, free: () => false, play: async () => true, answered: () => {}, mood: () => {}, clock: () => 1_000_000 });
  (store as unknown as { state: string }).state = 'ready';
  signals.takeMarkers(['signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=收到。过来。']);
  await signals.knocks(2);
  return signals;
}

/** The app's chat turn with the parts that hand her something of the user's; `face` says who sits there. */
async function world(over: Record<string, unknown> = {}, options: Parameters<typeof chatWorld>[0] = {}) {
  const face: Face = { state: 'not-you' }, calls: string[] = [];
  const note = (name: string) => { calls.push(name); };
  const book = new FakeUpcomingBook(() => DAY); book.recording = true;
  await book.add({ from: 'seg', items: [{ what: '复查', said: '明天下午', dueAt: DAY - HOUR }] });
  const ask = new UpcomingAsk({ book, recording: () => true, hour: () => 15, asleep: () => false, userState: () => null, now: () => DAY, random: () => 0 });
  const rows: unknown[] = [];
  const specialDay = new SpecialDayHost({ file: () => null, characterId: () => 'c1', folderOn: () => false, recordingTexts: () => ['我的生日是11月10日'], journal: row => { rows.push(row); }, now: () => DAY });
  const signals = await agreedSignals();
  const reminders = { chatTurn: (text: unknown, visitor?: boolean) => { note(visitor ? 'reminder (visitor)' : 'reminder'); return /提醒我/u.test(String(text)) ? '（应用提示：应用已经记下）' : ''; } };
  const facts = evaluate<{ turnFactLines(input: unknown): Promise<{ text: string; done(): void }> }>(
    `${wiringFunction('momentsChatTurn')}\n${wiringFunction('momentsNotTold')}\n${wiringFunction('turnFactLines')}\nreturn { turnFactLines };`.replace(/^export /gmu, ''), {
      moments: reminders, orUnheard, byEarDeaf: () => '', herAlarms: { chatTurn: () => { note('alarms'); return 'HER-ALARMS'; } }, waits: null, secretSignals: signals, watchContinuity: { takeNotes: () => { note('watch'); return 'WATCH-NOTES'; } },
      saidTurn: (owner: string, turn: { id: string }) => { note('kept words'); return owner && turn.id ? 'KEPT-WORDS' : ''; }, // I-309
      poseUsesChatTurn: () => { note('pose'); return 'POSE'; }, touchedLine: () => { note('touched'); return 'WHO-YOU-TOUCHED'; }, cardLanguageOf: () => 'zh-CN', unseenBehindLock: () => { note('unseen'); return { line: 'CAMERA-RESTED', done() {} }; }, parseAlarmCancel: () => null, VISITOR_CANCEL_LINE: '', turnFactsText, milestoneTurnLine,
      ownTime: { chatTurn: () => ({ line: 'OWN-TIME', done: () => { note('own time told'); } }) }, objectTurnText: async () => 'HANDBOOK',
      herDayHandle: { chat: { lines: (turn: { visitor?: boolean }) => turn.visitor ? 'HER-DAY' : 'HER-DAY, FIRST TODAY' } }, halfGesture: { turnLine: () => 'HALF', notTold() {} },
      switchedOff: { turn: (_owner: string | null, visitor: boolean) => ({ line: visitor ? '' : 'WHAT-IS-OFF', done() {} }) },
      leftWithHer: { turn: async (_owner: string | null, visitor: boolean) => { if (!visitor) note('letters'); return { line: visitor ? '' : 'SEALED-LETTER', done() {} }; } } }); // the letters' host itself keeps quiet for a visitor (tests/left-with-her.test.ts)
  const w = chatWorld({ ...options, env: { faceTurnFor, faceCheck: faceCheck(face), specialDay, upcoming: { ask }, joinHintLines, turnFactLines: facts.turnFactLines,
    characterCards: { getActive: () => ({ id: 'c1', milestone: { name: '在一起', notYet: '还没有', reached: '在一起了' } }) },
    herFolder: { beginTurn: async (text: string) => { note('folder'); return /文件夹/u.test(text) ? { ticket: 1 } : null; }, beginHint: () => { note('folder hint'); return { line: 'FOLDER-HINT' }; }, offer: () => false, hintDone: () => false },
    selfLook: { hint: () => { note('look'); return 'LAST-LOOK'; }, afterMessage() {} },
    unboundNoticedLine: (_language: string, _owner: string, visitor?: boolean) => visitor ? 'WHERE-SHE-STANDS' : 'WHERE-SHE-STANDS NOTICED-OF-YOU',
    pauseTalk: { userTurn: () => 'UNSAID', delta() {}, cancel() {} }, ...over } });
  (w.env.companion as { relationship: unknown }).relationship = { ensureCardMilestone: async () => '2026-09-01' };
  let serial = 0;
  const turn = async (text: string) => { const id = `t${++serial}`; w.send(id, text); await settle(() => w.settled(id), id); return { prompt: String(w.tasks.at(-1)!.prompt), options: w.env.turnOptions as { speaker?: string; herFolder?: unknown; herFolderHint?: string } }; };
  return { w, face, calls, book, rows, signals, specialDay, turn };
}
const PRIVATE = ['复查', 'HER-ALARMS', 'WATCH-NOTES', 'POSE', '今天有点累', '在一起', 'OWN-TIME', 'HANDBOOK', 'HALF', 'LAST-LOOK', 'NOTICED-OF-YOU', 'UNSAID', 'KEPT-WORDS', 'SEALED-LETTER', 'WHO-YOU-TOUCHED', 'CAMERA-RESTED'];

test('someone else at the computer: not one line of the user\'s own matters is in that turn; the user\'s next turn has them all', () => only(async () => {
  const { w, face, turn, calls } = await world();
  const visit = await turn('你好呀，在忙什么');
  assert.equal(visit.options.speaker, 'visitor'); assert.match(visit.prompt, /NOT-THEM/u);
  for (const line of PRIVATE) assert.ok(!visit.prompt.includes(line), `not in front of a visitor: ${line}`);
  assert.equal(visit.options.herFolderHint, undefined, 'neither the birthday nor her folder');
  assert.deepEqual(calls, ['reminder (visitor)'], 'nothing of the user\'s was even asked, so nothing was used up (their own words are looked at for a new reminder)');
  assert.match(visit.prompt, /HER-DAY(?!,)/u, 'her own day stays hers to tell; what only the first chat of the day carries is kept for the user');
  assert.match(visit.prompt, /WHERE-SHE-STANDS/u);
  face.state = 'you';
  const mine = await turn('我回来了');
  assert.equal(mine.options.speaker, undefined); assert.doesNotMatch(mine.prompt, /NOT-THEM/u);
  for (const line of PRIVATE) assert.ok(mine.prompt.includes(line), `the user hears it: ${line}`);
  assert.match(mine.prompt, /HER-DAY, FIRST TODAY/u);
  assert.equal(mine.options.herFolderHint, `FOLDER-HINT\n${specialDayHintLine('birthday')}`);
  assert.ok(w.finishes.every(status => status === 'complete'));
}));

test('a plan whose time has come: a visitor neither hears of it nor uses it up, also by saying the word; the user gets it once', () => only(async () => {
  const { face, turn, book } = await world(), states = () => book.state.items.map(item => item.state);
  const before = states();
  await turn('他今天是不是要去复查'); assert.deepEqual(states(), before, 'a visitor saying the word is not the user bringing it up');
  face.state = 'you';
  assert.ok((await turn('在吗')).prompt.includes(askLine({ what: '复查', said: '明天下午', createdAt: DAY })));
  assert.deepEqual(states(), ['asked']);
}));

test('the birthday: a visitor who says 「生日」 is not the user speaking of it first, and no turn is counted', () => only(async () => {
  const { face, turn, rows, specialDay } = await world();
  await turn('今天是谁的生日呀');
  assert.deepEqual([rows, specialDay.counts('c1')], [[], '']);
  face.state = 'you';
  assert.ok((await turn('在吗')).options.herFolderHint!.includes(specialDayHintLine('birthday')));
}));

test('her folder: a visitor who asks about it gets no list, no file, and no way to have one written', () => only(async () => {
  const { face, turn } = await world();
  assert.equal((await turn('看看你文件夹里有什么')).options.herFolder, null);
  face.state = 'you'; assert.deepEqual((await turn('看看你文件夹里有什么')).options.herFolder, { ticket: 1 });
}));

test('a reminder: what a visitor asks for is noted as said; the host is told it is a visitor, so none of the user\'s is cancelled', () => only(async () => {
  const { face, turn, calls } = await world();
  assert.match((await turn('明天八点提醒我')).prompt, /应用已经记下/u); assert.deepEqual(calls, ['reminder (visitor)']);
  face.state = 'you'; assert.match((await turn('明天八点提醒我')).prompt, /应用已经记下/u);
}));

test('what a signal told her on a turn of the user\'s that failed is not taken as told by a visitor\'s finished reply', () => only(async () => {
  const signals = await agreedSignals();
  const { turnFactLines } = evaluate<{ turnFactLines(input: unknown): Promise<{ text: string }> }>(`${wiringFunction('momentsChatTurn')}\n${wiringFunction('momentsNotTold')}\n${wiringFunction('turnFactLines')}\nreturn { turnFactLines };`.replace(/^export /gmu, ''), {
    orUnheard, byEarDeaf: () => '', moments: null, herAlarms: null, waits: null, secretSignals: signals, watchContinuity: null, poseUsesChatTurn: () => '', parseAlarmCancel: () => null, VISITOR_CANCEL_LINE: '', turnFactsText, milestoneTurnLine: undefined,
    touchedLine: () => '', unseenBehindLock: () => ({ line: '', done() {} }), cardLanguageOf: () => 'zh-CN', ownTime: undefined, objectTurnText: undefined, herDayHandle: {}, halfGesture: { turnLine: () => '', notTold() {} }, leftWithHer: { turn: async () => ({ line: '', done() {} }) }, switchedOff: { turn: () => ({ line: '', done() {} }) } });
  const input = { text: '在吗', owner: 'c1', card: { id: 'c1' }, relationship: {} };
  const mine = { ...input, speaker: await faceTurnFor(null, null) }, theirs = { ...input, speaker: await faceTurnFor(faceCheck({ state: 'not-you' }), null) };
  assert.match((await turnFactLines(mine)).text, /对了你们的暗号/u); // the reply to it fails: nothing is taken as told
  assert.equal((await turnFactLines(theirs)).text, ''); signals.takeMarkers([], 'c1'); // the visitor's reply completes
  assert.match((await turnFactLines(mine)).text, /对了你们的暗号/u);
}));

test('her hidden marks in a reply to a visitor agree nothing with them; in a reply to the user they do; either way they never show', () => only(async () => {
  for (const [state, expected] of [['not-you', []], ['you', ['quiet|on']]] as const) {
    const taken: string[][] = [];
    const { w, face, turn } = await world({ momentsReplyDone: (marks: readonly string[]) => { taken.push([...marks]); return null; }, handReplyMarks: ({ markers }: { markers: readonly string[] }) => { taken.push([...markers]); } },
      { passThrough: true, stream: ['好呀。⟪quiet|on⟫'] });
    face.state = state; await turn('你坐着就好');
    assert.deepEqual(taken, [expected, expected]); assert.equal(w.shown.join(''), '好呀。');
  }
}));

test('no photo: nothing is waited for; with one, the verdict comes first and decides, and a photo of the user keeps everything', () => only(async () => {
  let looks = 0, answer: (verdict: 'you' | 'not-you') => void = () => {};
  const face: Face = { state: 'not-you' }, check = faceCheck(face, () => { looks++; return new Promise(resolve => { answer = resolve; }); });
  const none = await world({ faceCheck: check }); await none.turn('你好'); assert.equal(looks, 0);
  const photo = [{ source: 'camera', dataUrl: 'data:image/jpeg;base64,AA' }];
  for (const verdict of ['you', 'not-you'] as const) {
    const r = await world({ faceCheck: check }, { attachments: photo }), before = looks;
    const said = r.turn('你看'); await settle(() => looks > before, 'the photo is being checked');
    assert.deepEqual(r.calls, [], 'nothing of the user\'s is read before it is known who this is');
    answer(verdict); const got = await said;
    assert.equal(got.prompt.includes('复查'), verdict === 'you'); assert.equal(got.options.speaker, verdict === 'you' ? undefined : 'visitor');
  }
}));

test('the plan line says 「用户」, never 「对方」: at both doors, in both languages', () => {
  const plan = { what: '复查', said: '明天下午', createdAt: DAY };
  assert.equal(askLine(plan), '用户说过明天下午有「复查」（11 月 10 日记下的）。那个时间过了，用户还没提起。');
  assert.equal(topicText(plan), '用户说过明天下午有「复查」（11 月 10 日记下的）。那个时间过了，用户还没提起');
  assert.equal(askLine(plan, 'en'), 'The user said they had "复查" (their words for when: 明天下午; noted on 11/10). That time has passed, and they have not brought it up.');
});

// ---------------------------------------------------------------- the turn itself (electron/brain/companion.ts)

const provider = { kind: 'claude' as const, baseUrl: 'https://visitor.invalid/v1', model: 'fixture' };
const ASKS = '先去睡觉好不好？', CARE = careAskedLine(careKindsAsked(ASKS)), STATE = '你对用户此刻状态的判断', NEED = '你此刻有一点轻轻的小情绪', SOOTHED = '被用户哄好了';
async function withService(run: (service: CompanionService) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-visitor-lines-')), service = new CompanionService(directory, () => {});
  try { await service.load(); await service.context('gene', provider, '原创测试角色'); await run(service); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const begin = async (service: CompanionService, id: string, speaker?: 'visitor', reply = '嗯。') => {
  const turn = await service.begin(id, '你好呀', 'Gene', () => {}, speaker ? { speaker } : {}), marker = turn.persona.match(/<sh-state-[a-f0-9]+>/u)?.[0];
  turn.push('delta', marker ? `${reply}\n${marker}${JSON.stringify({ context: 'neutral', delta: {}, confidence: 0.9, reason: '测试' })}${marker.replace('<', '</')}` : reply);
  await turn.finish('complete'); await service.relationship.flush();
  return turn.persona;
};

test('how the user is, what she already asked them and her own small need are not a visitor\'s to hear, and a visitor does not soothe it', () => withService(async service => {
  await begin(service, 'u1', undefined, ASKS);
  assert.ok(service.userState.note('gene', { state: 'tired', confidence: 0.9, reason: '昨晚没睡' } as never));
  assert.ok(service.herNeeds.startNow('gene', 'lonely' as never) || service.herNeeds.startNow('gene', (await import('../shared/mood/her-needs')).HER_NEED_IDS[0]));
  const need = service.herNeeds.view('gene');
  const visit = await begin(service, 'v1', 'visitor');
  for (const line of [CARE, STATE, '昨晚没睡', NEED, SOOTHED]) assert.ok(!visit.includes(line), line);
  assert.deepEqual(service.herNeeds.view('gene')?.id, need?.id, 'still there for the user');
  const mine = await begin(service, 'u2');
  assert.ok(mine.includes(CARE) && mine.includes(STATE) && mine.includes('昨晚没睡')); assert.ok(mine.includes(NEED) || mine.includes(SOOTHED));
}));

test('the day\'s read of the user is not told to a visitor and does not count as told', () => withService(async service => {
  let told = 0; service.dayRead.chatContext = () => { told++; return 'DAY-READ'; };
  assert.ok(!(await begin(service, 'v1', 'visitor')).includes('DAY-READ')); assert.equal(told, 0);
  assert.ok((await begin(service, 'u1')).includes('DAY-READ'));
}));

test('a visitor first in a conversation: what only its first turn says (「认识的第 100 天」) waits for the user', () => withService(async service => {
  const first: boolean[] = [], opening = service.relationship.opening.bind(service.relationship);
  service.relationship.opening = (id, options) => { first.push(options.firstTurn); return opening(id, options); };
  await begin(service, 'v1', 'visitor'); await begin(service, 'v2', 'visitor'); await begin(service, 'u1'); await begin(service, 'u2');
  assert.deepEqual(first, [false, false, true, false]);
}));

test('typed or spoken, a visitor\'s words are not a chat of the user\'s in her day', () => withService(async service => {
  const heard: string[] = []; service.setInteractionTap((_id, note) => { heard.push(note.id); });
  await begin(service, 'v1', 'visitor'); await begin(service, 'u1');
  await (await service.beginVoiceGroup('v2', '你好', 'Gene', { speaker: 'visitor' })).finish('stopped'); await (await service.beginVoiceGroup('u2', '你好', 'Gene')).finish('stopped');
  assert.deepEqual(heard, ['u1', 'u2']);
}));

test('spoken: a visitor does not soothe her small need either', () => withService(async service => {
  const kinds: string[] = [], interact = service.herNeeds.interact.bind(service.herNeeds);
  service.herNeeds.interact = (id, kind, amount, now) => { kinds.push(kind); return interact(id, kind, amount, now); };
  await (await service.beginVoiceGroup('v', '你好', 'Gene', { speaker: 'visitor' })).finish('stopped'); assert.deepEqual(kinds, []);
  await (await service.beginVoiceGroup('u', '你好', 'Gene')).finish('stopped'); assert.deepEqual(kinds, ['chat']);
}));

test('her own thing: a visitor calls her away from it like anyone; the line waiting for the user stays, and none says the user interrupted her', () => {
  const MINUTE = 60_000, clock = { now: 1_000 * MINUTE };
  const host = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: () => clock.now, random: () => 0.5 } as never);
  const own = () => { host.tick('gene', { now: clock.now, expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: clock.now - 90 * MINUTE, fatigue: 'awake', parameters: DEFAULT_MOOD_PARAMETERS, mood: 'calm', localMinute: 840 } as never); assert.notEqual(host.view('gene')!.activity, 'company'); };
  own(); host.visitorTurn('gene'); assert.equal(host.view('gene')!.activity, 'company', 'she looks up');
  assert.equal(host.chatTurn('gene'), '', 'it was not the user who interrupted her');
  clock.now += 60 * MINUTE; own(); host.interact('gene'); host.visitorTurn('gene');
  assert.match(host.chatTurn('gene'), /^你刚才在：/u, 'the user\'s own touch: still theirs to hear');
});

// ---------------------------------------------------------------- the parts that keep something for later

test('her last reply to the user was never read aloud: a visitor is not told, and it is still news on the user\'s turn', () => {
  const taken: string[] = [], aware = createTurnAwareness({ mood: () => null, characterId: () => 'gene', reading: { take: () => { taken.push('x'); return 'hidden'; } } as never });
  const input = { text: '你好', listening: false, screenSharing: false, scope: 's' };
  assert.equal(aware.line({ ...input, visitor: true }), ''); assert.deepEqual(taken, []);
  assert.notEqual(aware.line(input), ''); assert.equal(taken.length, 1);
});

test('her day: only the user\'s own chat can be the first one today', () => {
  const asked: unknown[] = [], port = createHerDayChatPort({ core: { options: { currentCharacter: () => 'gene' } }, chatLines: (request: { firstTurnToday?: boolean }) => { asked.push(request.firstTurnToday); return 'L'; } } as never);
  assert.equal(port.lines({ owner: 'gene', text: '你好', visitor: true }), 'L'); port.lines({ owner: 'gene', text: '你好' });
  assert.deepEqual(asked, [false, undefined], 'false: said outright; absent: read from her day');
});

test('she waited in vain while nobody was there: a visitor\'s message in between does not take that away from the user', () => {
  const r = waiting({ presence: presence('away', 'no') }); r.run(DUE + 5 * SEC);
  r.waits.userTurn(NOW + HOUR, 'v1', true); r.waits.userTurn(NOW + 2 * HOUR, 'u1');
  assert.match(r.waits.chatTurn('gene', NOW + 2 * HOUR), /用户没回/u);
  const seen: unknown[][] = [];
  const { stageLine } = evaluate<{ stageLine(event: unknown): void }>(`${wiringFunction('userTurnBegan')}\n${wiringFunction('stageLine')}\nreturn { stageLine };`.replace(/^export /gmu, ''), { waits: { userTurn: (...args: unknown[]) => { seen.push(args); } }, hearing: null });
  stageLine({ kind: 'begin', at: 1, turnId: 'v', speaker: 'visitor' }); stageLine({ kind: 'begin', at: 2, turnId: 'u', scope: { characterId: 'gene' } });
  assert.deepEqual(seen, [[1, 'v', true, undefined], [2, 'u', false, 'gene']]);
});

test('the archive says whose turn begins', () => withService(async service => {
  const begun: unknown[] = []; const tell = (event: { kind: string; speaker?: string }) => { if (event.kind === 'begin') begun.push(event.speaker); };
  (service.memory as unknown as { tell(event: never): void }).tell = tell as never;
  await begin(service, 'v1', 'visitor'); await begin(service, 'u1'); assert.deepEqual(begun, ['visitor', undefined]);
}));

test('out in Unbound: what happened between them while she was out waits for the user; where she stands is said to anyone', () => {
  const taken: string[] = [], env = { stageHostOf: () => null, unboundStage: () => null, unboundPositionLine: () => 'POSITION', closeCutHost: { turnLine: () => { taken.push('cut'); return 'CUT '; } }, unboundHistory: { turnLine: () => { taken.push('seen'); return 'SEEN '; } } };
  const { unboundNoticedLine } = evaluate<{ unboundNoticedLine(language?: string, owner?: string, visitor?: boolean): string }>(`${wiringFunction('unboundNoticedLine')}\nreturn { unboundNoticedLine };`.replace(/^export /gmu, ''), env);
  assert.deepEqual([unboundNoticedLine('zh-CN', 'gene', true), taken], ['POSITION', []]);
  assert.equal(unboundNoticedLine('zh-CN', 'gene'), 'CUT SEEN POSITION');
  // Someone else on stage hears her own interrupted kiss or hug (and where she stands), never what the first one noticed; a visitor hears neither.
  env.stageHostOf = () => ({}) as never; taken.length = 0;
  const other = evaluate<{ unboundNoticedLine(language?: string, owner?: string, visitor?: boolean): string }>(`${wiringFunction('unboundNoticedLine')}\nreturn { unboundNoticedLine };`.replace(/^export /gmu, ''), env);
  assert.deepEqual([other.unboundNoticedLine('zh-CN', 'bea', true), taken], ['POSITION', []]);
  assert.deepEqual([other.unboundNoticedLine('zh-CN', 'bea'), taken], ['CUT POSITION', ['cut']]);
});

test('a call: a visitor\'s sentence carries nothing the two of them agreed, and her marks in the answer to it agree nothing', () => {
  const face: Face = { state: 'not-you' };
  const { momentsSpokenTurn } = evaluate<{ momentsSpokenTurn(): string | null }>(`${wiringFunction('momentsNotTold')}\n${wiringFunction('momentsSpokenTurn')}\nreturn { momentsSpokenTurn };`.replace(/^export /gmu, ''),
    { faceCheck: faceCheck(face), voiceSpeakerFor, moments: null, secretSignals: { chatTurn: () => 'SIGNALS', notTold() {} } });
  const marked: string[][] = [], ports = { begin: () => null, enabled: () => false, record() {}, agreements: momentsSpokenTurn, marked: (bodies: readonly string[]) => { marked.push([...bodies]); return null; } };
  const leg = () => { const beats = new CallBeats(ports as never, false, () => {}); const said = beats.sentence(); let out = ''; beats.input((_type, text) => { out += text; })('delta', '好。⟪quiet|on⟫'); beats.complete(out, {}, null); return [said, out]; };
  assert.deepEqual([leg(), marked], [['', '好。'], []]);
  face.state = 'you'; assert.deepEqual([leg(), marked], [['\n\nSIGNALS', '好。'], [['quiet|on']]]);
});

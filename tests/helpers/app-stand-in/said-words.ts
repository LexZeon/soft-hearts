// Boots electron/main.ts under the stand-ins and goes the whole way of I-309 状态原话 in one app (tests/said-words-wired.test.ts): typed chat, a call, her own
// openings, the user's page, someone else's chat, a visitor. Her replies are written here; every prompt she would have read is kept.
// Prints one line `SAID-WORDS-REPORT <json>`. Made-up words only.
import './boot';
import './local-asr';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const until = async (done: () => unknown) => { for (let i = 0; i < 2400 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 25)); return !!done(); };
await until(() => state.quit || state.dialogs.length || state.sent.some((m: any) => m.channel === 'desk:settings'));
const { setEarlyOn } = await import('../../../shared/foundation/early-features');
const { companion } = await import('../../../electron/wiring/brain-wiring');
const { proactiveSpeechGate, specialDay, momentsChatTurn, momentsReplyDone, momentsSpokenTurn } = await import('../../../electron/wiring/initiative-wiring').then(async wiring => ({ ...await import('../../../electron/wiring/initiative-moments-wiring'), ...wiring }));
const { proactiveChatFor } = await import('../../../electron/wiring/proactive-chat-wiring');
const { createWatchFactsTurn } = await import('../../../electron/wiring/watch-facts-turn-wiring');
const said = await import('../../../electron/wiring/said-words-wiring');
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const claude = globalThis as { __standInReply?: (prompt: string) => string; __softHeartsClaudeCalls?: { prompt: string }[] };
const streamed = (id: string) => state.sent.filter((m: any) => m.channel === 'desk:stream' && m.window === 'controls' && m.args[0]?.id === id).map((m: any) => m.args[0]);
let turns = 0;
/** The user types `text`, she answers `reply`: what she read and what the window got. */
async function chat(text: string, reply: string) {
  const id = `said-turn-${++turns}`, from = claude.__softHeartsClaudeCalls!.length;
  claude.__standInReply = () => reply;
  await call('chat', { id, messages: [{ role: 'user', content: text }], attachments: [], sentAt: Date.now() });
  await until(() => streamed(id).some((e: any) => e.type === 'done' || e.type === 'error'));
  return { id, prompt: claude.__softHeartsClaudeCalls!.slice(from).map(one => one.prompt).join('\n'), shown: streamed(id).filter((e: any) => e.type === 'delta').map((e: any) => e.text).join(''), end: streamed(id).at(-1)?.type };
}
const page = async (more: object = {}) => ((await call('herAlarms', { action: 'said-words', ...more })) as { saidWords?: { on: boolean; items: { id: string; words: string }[] } }).saidWords;
const words = async () => (await page())?.items.map(item => item.words);
const cards = await call('getCharacterCards') as { cards: { id: string }[]; activeId: string };
const report: Record<string, any> = {};
try {
  const profile = await call('getUserProfile') as any;
  report.recording = profile.enabled === true || (await call('setUserProfileEnabled', { scopeId: profile.scopeId, generation: profile.generation, revision: profile.revision, enabled: true }) as any).enabled;
  const ownWords = proactiveChatFor(() => ({ companion, characterCards: { getActive: () => ({ id: cards.activeId }) as never } })), judge = proactiveChatFor(() => ({ companion, characterCards: { getActive: () => ({ id: cards.activeId }) as never } }), undefined, 'judge');

  // ---- the switch off, as shipped
  report.off = { chat: await chat('陪我待会儿，不用说话', '好。⟪said|keep⟫'), page: await page(), spoken: momentsSpokenTurn({ id: 'early', owner: cards.activeId }) };

  // ---- typed chat
  setEarlyOn(['said-words']);
  report.before = ownWords();
  report.typed = { first: await chat('陪我待会儿，不用说话', '好。⟪said|keep|ask=40m⟫'), words: await words(), held: said.ownAskHeld(cards.activeId), next: await chat('在吗', '在。') };
  report.own = { her: ownWords(), judge: judge(), kept: said.saidForOwnWords(cards.activeId) };
  report.markOnly = await chat('那句过去了', '⟪said|done=9⟫');

  report.spoken = [cards.activeId, null].map(owner => momentsSpokenTurn({ id: 'early', owner }));

  // ---- a call: two sentences, each kept once
  await call('setVoiceCall', true);
  const captured = (await call('openVoiceCapture') as { captureSessionId: string }).captureSessionId;
  const spokenEnds = () => state.sent.filter((m: any) => m.channel === 'desk:voice-conversation' && m.window === 'controls' && m.args[0]?.type === 'terminal');
  const sayAloud = async (line: string, reply: string) => {
    const ends = spokenEnds().length, from = claude.__softHeartsClaudeCalls!.length; claude.__standInReply = () => reply;
    await call('signalVoiceCapture', captured, { say: line });
    await until(() => claude.__softHeartsClaudeCalls!.length > from);
    await until(() => spokenEnds().length > ends);
    return claude.__softHeartsClaudeCalls!.slice(from).map(one => one.prompt).join('\n');
  };
  const heard = await sayAloud('今天别提工作', '嗯。⟪said|keep|only=别提工作⟫');
  report.call = { prompt: heard, words: await words(), next: await sayAloud('你在忙什么', '画画。⟪said|keep|only=别提工作⟫'), after: await words() };
  await call('setVoiceCall', false);

  // ---- somebody else's turn, a visitor's turn
  const other = cards.cards.find(card => card.id !== cards.activeId)!.id, mine = companion.currentScope(), hers = { ...mine, characterId: other };
  await companion.memory.beginTurn(hers, { id: 'to-other', userText: '这几天别太晚睡', at: Date.now() });
  report.other = { read: momentsChatTurn('这几天别太晚睡', other, null, { id: 'to-other', scope: hers }), kept: (momentsReplyDone(['said|keep'], other, { id: 'to-other', scope: hers }), said.saidList(other).items.map(item => item.words)), mine: await words() };
  const guest = await chat('刚才那句', '嗯。'); // closes the turn before
  await companion.memory.beginTurn(mine, { id: 'guest', userText: '他说什么了', at: Date.now(), speaker: 'visitor' });
  report.visitor = { read: momentsChatTurn('他说什么了', cards.activeId, null, { id: 'guest', scope: mine }), kept: (momentsReplyDone(['said|keep'], cards.activeId, { id: 'guest', scope: mine }), await words()), end: guest.end };
  await companion.memory.finishTurn(mine, 'guest', 'stopped', Date.now());

  // ---- the user crosses one out while she is thinking of a line of her own
  const shown = (await page())!.items, on = (await call('getUserProfile') as any).scopeId;
  const refused = async (more: object) => page(more).then(() => 'taken', (error: Error) => error.message);
  report.wrongPage = [await refused({ strike: shown[0]!.id, page: 'another' }), await refused({ strike: shown[0]!.id }), await refused({ strike: 7, page: on }), (await words())!.length];
  let dropped = 0; const real = specialDay.dropLine.bind(specialDay); specialDay.dropLine = () => { dropped++; real(); };
  proactiveSpeechGate.setScope('said-test');
  const lease = proactiveSpeechGate.tryAcquire({ scope: 'said-test', opportunityId: 'said-line', expiresAt: Date.now() + 60_000 }, 'inner');
  const watch = createWatchFactsTurn(() => ({ speechScope: () => 's', companion, characterCards: { getActive: () => ({ id: cards.activeId }) } }) as never) as unknown as { ports: { identity(): string } };
  const watching = watch.ports.identity(), left = await page({ strike: shown[0]!.id, page: on });
  report.struck = { was: shown[0]!.words, left: left!.items.map(item => item.words), leased: !!lease, aborted: lease?.signal.aborted, commits: lease?.commit(), dropped, own: ownWords(), watch: watch.ports.identity() !== watching };
  report.next = (await chat('在吗', '在。')).prompt;
  // ---- 「允许记录」 off: nothing new is kept, what is there stays
  const now = await call('getUserProfile') as any;
  await call('setUserProfileEnabled', { scopeId: now.scopeId, generation: now.generation, revision: now.revision, enabled: false });
  const { userProfiles, reviewWriter } = await import('../../../electron/wiring/memory-profile-wiring'), profiles = userProfiles!;
  let looked = 0; const note = profiles.noteUserTurn.bind(profiles); profiles.noteUserTurn = () => { looked++; note(); };
  report.notRecording = { ...await chat('周末再说这件事', '好。⟪said|keep⟫'), words: await words() };
  // ---- and on again: what was said meanwhile (one is still being answered) is in the chat, and is not kept or written from
  await companion.memory.beginTurn(mine, { id: 'over', userText: '这句说完才打开', at: Date.now() });
  const off = await call('getUserProfile') as any;
  await call('setUserProfileEnabled', { scopeId: off.scopeId, generation: off.generation, revision: off.revision, enabled: true });
  momentsReplyDone(['said|keep'], cards.activeId, { id: 'over', scope: mine });
  await companion.memory.finishTurn(mine, 'over', 'stopped', Date.now());
  const all = companion.memory.conversationMessages(mine, 0, Date.now() + 1);
  report.onAgain = { looked, words: await words(), chat: all.map(one => one.content), written: profiles.withoutOffWords(all).map(one => one.content),
    talk: companion.memory.noteSegments(Date.now() + 1).map(one => (reviewWriter as unknown as { options: { talk(scope: typeof mine, id: string): { content: string }[] } }).options.talk(mine, one.id).map(line => line.content)) };
  // ---- the app quits: her list is written first
  const { flushHerDays } = await import('../../../electron/wiring/memory-cleanup-wiring'), store = said.saidStore()!, flush = store.flush.bind(store);
  let flushed = 0; store.flush = () => { flushed++; return flush(); };
  setEarlyOn([]);
  report.offAgain = (await chat('在吗', '在。')).prompt;
  await flushHerDays(); report.flushed = flushed;
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`SAID-WORDS-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));

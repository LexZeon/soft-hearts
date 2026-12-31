// Boots electron/main.ts under the stand-ins and deletes and rewrites, the way the pages and the user's own Claude do, what she has read
// (tests/read-gone-app.test.ts). Reports whom the chat processes were told about after each, and whether her reply under way went on. Made-up words only.
import './boot';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const until = async (done: () => unknown) => { for (let i = 0; i < 2400 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 25)); return !!done(); };
await until(() => state.quit || state.dialogs.length || state.sent.some((m: any) => m.channel === 'desk:settings'));
const brain = await import('../../../electron/wiring/brain-wiring');
const { userProfiles } = await import('../../../electron/wiring/memory-profile-wiring');
const { cardObjectNoteCall } = await import('../../../electron/wiring/card-objects-call-wiring');
const { characterCards } = await import('../../../electron/wiring/cards-ready-wiring');
const recycle = await import('../../../electron/wiring/memory-recycle-wiring');
const { createMemoryBridge } = await import('../../../electron/safety/agent-channel/memory-bridge');
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args) as Promise<any>;

const soon: (string | null)[] = []; let closed = 0;
const pool = brain.claudeChat as unknown as { forgetSoon(id: string | null): void; forgetNow(): void };
const realSoon = pool.forgetSoon.bind(pool), realNow = pool.forgetNow.bind(pool);
pool.forgetSoon = id => { soon.push(id); realSoon(id); };
pool.forgetNow = () => { closed++; realNow(); };
/** Runs one thing the user does: whom the chat processes were told about, whether they were then closed, and whether it was done. */
const report: Record<string, any> = {};
async function step(name: string, run: () => Promise<unknown>) {
  soon.length = 0; closed = 0;
  let done = 'done';
  try { await run(); } catch (error) { done = (error as Error).message; }
  report[name] = { told: [...new Set(soon)], closed: closed > 0, done };
}
try {
  const cards = await call('getCharacterCards') as { activeId: string };
  report.active = cards.activeId;
  const page = async (more: object) => { const { scopeId, generation, revision } = await call('getUserProfile'); return { scopeId, generation, revision, ...more }; };
  if (!(await call('getUserProfile')).enabled) await call('setUserProfileEnabled', await page({ enabled: true }));
  let said = 0;
  const remember = async (text: string) => {
    const id = `gone-${++said}`, ticket = userProfiles!.beginObservation(userProfiles!.acceptUserMessage({ requestId: id, messageId: `m-${id}`, source: 'text', acceptedAt: Date.now(), text })!)!;
    await userProfiles!.completeObservation(ticket, id, [{ kind: 'fact', quoteStart: 0, quoteEnd: text.length }]);
    return (await call('getUserProfile')).entries.find((entry: any) => entry.text === text).id as string;
  };
  const today = new Date().toISOString().slice(0, 10), streamed = (id: string) => state.sent.filter((m: any) => m.channel === 'desk:stream' && m.window === 'controls' && m.args[0]?.id === id).map((m: any) => m.args[0]);

  await step('look', () => call('getUserProfile'));
  const one = await remember('薄荷种在阳台上');
  await step('editUserProfile', async () => call('editUserProfile', await page({ id: one, edit: { text: '薄荷搬进屋里了', kind: 'fact' } })));
  await step('deleteUserProfile', async () => call('deleteUserProfile', await page({ id: one })));
  await userProfiles!.saveDiary(userProfiles!.diaryTicket()!, today, '今天说了薄荷的事');
  await step('editUserDiary', async () => call('editUserDiary', await page({ date: today, text: '今天说了别的' })));
  await step('deleteUserDiary', async () => call('deleteUserDiary', await page({ date: today })));
  const names = (await call('getUserProfile')).scopeId as string;
  await step('setRelationshipNickname', () => call('setRelationshipNickname', '小薄荷', names));
  await step('deleteNickname', () => call('setRelationshipNickname', null, names));
  await step('changeHerDay', () => call('changeHerDay', { kind: 'banned', characterId: 'someone-else', list: ['薄荷'] }));
  await step('herDayLook', () => call('changeHerDay', { kind: 'earlier', characterId: cards.activeId, show: true }));
  await step('editTextMemorial', () => call('editTextMemorial', { id: 'none' }).catch(() => undefined));
  await step('editMemory', () => call('editMemory', 'none', {}).catch(() => undefined));
  await step('restoreMovingMemory', () => call('restoreMovingMemory', 1).catch(() => undefined));
  await step('editUserReview', () => call('editUserReview', {}).catch(() => undefined));
  await step('clearListenRaw', () => call('clearListenRaw')); // nothing kept in a segment: a call was heard, or nothing
  await step('listenLook', () => call('getListenTogetherView'));
  await step('saidWordsLook', () => call('herAlarms', { action: 'said-words' }));
  await step('saidWordsStrike', () => call('herAlarms', { action: 'said-words', strike: 'none', page: names }));
  await step('secretSignalsLook', () => call('herAlarms', { action: 'secret-signals' }));
  await step('secretSignalForget', () => call('herAlarms', { action: 'secret-signals', forget: 'none', page: names }));
  await step('herAlarmsLook', () => call('herAlarms', { action: 'view' }));
  await step('herAlarmCancel', () => call('herAlarms', { action: 'cancel', id: 'none', page: names }));
  // a card with an object of her own (the shipped ones here have none): the page's edit of one of her notes on it
  const cardState = characterCards.publicState.bind(characterCards), relationship = brain.companion.relationship as unknown as { editObjectNote(): Promise<boolean> };
  characterCards.publicState = () => { const now = cardState(); return { ...now, cards: now.cards.map(card => ({ ...card, object: { entries: [] } })) } as never; };
  let changed = true; relationship.editObjectNote = async () => changed;
  await step('objectNoteEdit', () => cardObjectNoteCall({ action: 'object-note-edit', characterId: cards.activeId, id: 'n1', text: '改过的' } as never));
  changed = false;
  await step('objectNoteSame', () => cardObjectNoteCall({ action: 'object-note-edit', characterId: cards.activeId, id: 'n1', text: '改过的' } as never));
  characterCards.publicState = cardState;

  // ---- her reply under way: something is deleted, she says it to the end
  const two = await remember('我在窗台上养了一盆合成薄荷');
  const calls = (globalThis as { __softHeartsClaudeCalls?: unknown[] }).__softHeartsClaudeCalls!, from = calls.length;
  process.env.STAND_IN_REPLY_MS = '4000';
  await call('chat', { id: 'gone-turn', messages: [{ role: 'user', content: '窗台上的薄荷长得怎么样了' }], attachments: [], profile: await page({}), sentAt: Date.now() });
  const read = () => JSON.stringify(calls.slice(from)).includes('一盆合成薄荷');
  await until(read);
  await step('whileSheAnswers', async () => call('deleteUserProfile', await page({ id: two })));
  report.stillAnswering = !streamed('gone-turn').some((e: any) => e.type === 'done' || e.type === 'error');
  report.closedMeanwhile = closed;
  await until(() => streamed('gone-turn').some((e: any) => e.type === 'done' || e.type === 'error'));
  report.turn = { read: read(), text: streamed('gone-turn').filter((e: any) => e.type === 'delta').map((e: any) => e.text).join(''), end: streamed('gone-turn').at(-1)?.type };
  await new Promise(resolve => setTimeout(resolve, 600)); report.closedWhileReading = closed; // her voice has not read it yet
  await call('cancelReplySpeech', 'gone-turn', 'stop'); // the window: her voice is done with it
  await until(() => closed);
  report.closedAfter = closed;
  delete process.env.STAND_IN_REPLY_MS;

  // ---- the user's own Claude: delete_memories with the profile, and found back
  await remember('钥匙挂在门后');
  const recoverable = recycle.startRecycleBin(), bridge = createMemoryBridge(recycle.recycleBin!, recoverable); // as the ready chain hands it to the agent channel
  await until(() => recycle.recycleBin!.ready);
  await step('delete_memories', () => bridge.forget(cards.activeId, '她', ['profile'], () => {}));
  report.left = (await call('getUserProfile')).entries?.length ?? null;
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`READ-GONE-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));

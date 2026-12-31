// Boots electron/main.ts under the stand-ins, says one plan in a typed turn, then lands a segment note whose segment "began" three days
// earlier: the plan's day must come from the sentence (electron/wiring/memory-profile-wiring.ts hands the plan memory the archive's times;
// tests/upcoming-said-at.test.ts). Prints one line `PLAN-DAY-REPORT <json>`. Made-up words only.
import './boot';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const until = async (done: () => unknown) => { for (let i = 0; i < 2400 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 25)); return !!done(); };
await until(() => state.quit || state.dialogs.length || state.sent.some((m: any) => m.channel === 'desk:settings'));
const { companion } = await import('../../../electron/wiring/brain-wiring');
const wiring = await import('../../../electron/wiring/memory-profile-wiring');
const { resolveDue } = await import('../../../shared/behaviors/upcoming/due');
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const report: Record<string, any> = {};
try {
  const profile = await call('getUserProfile') as any;
  report.recording = profile.enabled === true || (await call('setUserProfileEnabled', { scopeId: profile.scopeId, generation: profile.generation, revision: profile.revision, enabled: true }) as any).enabled;
  (globalThis as { __standInReply?: () => string }).__standInReply = () => '好。';
  await call('chat', { id: 'plan-day-1', messages: [{ role: 'user', content: '我明天下午有个面试' }], attachments: [], sentAt: Date.now() });
  await until(() => state.sent.some((m: any) => m.channel === 'desk:stream' && m.args[0]?.id === 'plan-day-1' && m.args[0].type === 'done'));
  const scope = companion.memory.noteScope(companion.currentScope());
  const segment = companion.memory.noteSegments(Date.now()).find(one => one.scope === scope)!;
  wiring.upcoming!.hooks().noted({ recordId: segment.id, scope, at: segment.createdAt - 3 * 86_400_000, messages: companion.memory.noteSegment(segment.id, Date.now())!.messages,
    raw: JSON.stringify({ upcoming: [{ what: '去面试', when: '明天下午' }] }) });
  const book = (wiring.upcoming as unknown as { deps: { book: { list(): { dueAt: number }[] } } }).deps.book;
  await until(() => book.list().length);
  report.due = book.list().map(item => item.dueAt);
  report.expected = [resolveDue('明天下午', segment.createdAt)];
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`PLAN-DAY-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));

// Boots electron/main.ts under the stand-ins and goes the whole way of 寄放她这 in one app (tests/left-with-her-app.test.ts): the page's calls, typed chat, the
// recycle bin. Her replies are written here; every prompt she would have read, all that was sent to the windows and every file of the profile are searched for the
// letter's words. Prints one line `LEFT-REPORT <json>`. Made-up words only.
import './boot';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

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
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const claude = globalThis as { __standInReply?: (prompt: string) => string; __softHeartsClaudeCalls?: { prompt: string; systemPrompt?: string }[] };
const streamed = (id: string) => state.sent.filter((m: any) => m.channel === 'desk:stream' && m.window === 'controls' && m.args[0]?.id === id).map((m: any) => m.args[0]);
let turns = 0;
/** The user types `text`; what she read. */
async function chat(text: string): Promise<string> {
  const id = `left-turn-${++turns}`, from = claude.__softHeartsClaudeCalls!.length;
  claude.__standInReply = () => '嗯。';
  await call('chat', { id, messages: [{ role: 'user', content: text }], attachments: [], sentAt: Date.now() });
  await until(() => streamed(id).some((e: any) => e.type === 'done' || e.type === 'error'));
  await new Promise(resolve => setTimeout(resolve, 80));
  return claude.__softHeartsClaudeCalls!.slice(from).map(one => `${one.systemPrompt ?? ''}\n${one.prompt}`).join('\n');
}
const ROOT = process.env.SOFT_HEARTS_STAND_IN_ROOT!, files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(path.join(dir, item.name)) : [path.join(dir, item.name)]);
/** Where the words are now: which files, and how many of her prompts and of the messages sent to the windows. A file being written has its text in a `.tmp`
 *  beside it until it is renamed: looked at once none is on its way; one that stays is found like any other file. */
const where = async (words: string) => (await until(() => !files(ROOT).some(file => file.endsWith('.tmp'))), { files: files(ROOT).filter(file => { try { return readFileSync(file).includes(words); } catch { return false; } }).map(file => path.basename(file)),
  prompts: claude.__softHeartsClaudeCalls!.filter(one => `${one.systemPrompt ?? ''}${one.prompt}`.includes(words)).length, sent: state.sent.filter((m: any) => JSON.stringify(m.args).includes(words)).map((m: any) => m.channel) });
const A = '其实我今天很怕，谁都没说', B = '这封是给你看的四行字', report: Record<string, any> = {};
const cards = () => state.sent.filter((m: any) => /safety|crisis/u.test(m.channel)).length;
try {
  const who = companion.mood.get().characterId, ask = (request: object) => call('restoreHerFolderItem', { who, ...request }) as Promise<any>;
  report.off = { prompt: await chat('在吗'), left: 'left' in await call('getHerFolder') as unknown, tried: await ask({ left: 'seal', text: A }).then(view => 'left' in view, () => false), files: files(ROOT).some(file => file.includes('left-with-her')) };
  setEarlyOn(['left-with-her']);
  const a = (await ask({ left: 'seal', text: A })).left.items[0].id;
  report.sealed = { first: await chat('早'), next: await chat('在做什么'), where: await where(A) };
  report.read = { open: (await ask({ left: 'read', id: a })).left.open, told: await chat('嗯'), where: await where(A) };
  const b = (await ask({ left: 'seal', text: B })).left.items[0].id; await chat('好');
  await ask({ left: 'show', id: b });
  report.shown = { first: await chat('你看吧'), next: await chat('就这样'), where: await where(B) };
  report.thrown = await ask({ left: 'throw', id: a }).then(view => view.left.items.length, error => String(error.message));
  report.afterThrow = await chat('走了');
  if (typeof report.thrown === 'number') {
    const entries = (await call('getRecycleBin') as any).entries; report.entry = entries.find((one: any) => one.part === 'left-letter'); report.list = JSON.stringify(entries).includes('谁都没说');
    await call('restoreRecycleEntry', report.entry.id); report.back = (await call('getHerFolder') as any).left.items;
  }
  const before = cards(); await ask({ left: 'seal', text: '今天好累' }); report.quiet = cards() - before; await ask({ left: 'seal', text: '我不想活了' }); report.card = cards() - before;
  setEarlyOn([]); report.offAgain = await chat('在吗');
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`LEFT-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));

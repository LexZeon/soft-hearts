// Boots electron/main.ts under the stand-ins, sets 「所在地区（求助信息用）」 and says something that brings the help card up: what the card shows and what she
// read must be one thing (tests/right-number.test.ts). Prints one line `RIGHT-NUMBER <json>`.
import './boot';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const { crisisCardModel, helpHereLine } = await import('../../../shared/safety/crisis-lines');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
await waitUntil(() => state.sent.some((m: any) => m.channel === 'desk:settings'), 'the settings to reach the windows');
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args) as any;
const claude = globalThis as { __softHeartsClaudeCalls?: { prompt: string; model?: string }[] };
const ended = (id: string) => state.sent.some((m: any) => m.channel === 'desk:stream' && m.args[0]?.id === id && ['done', 'error', 'stopped'].includes(m.args[0]?.type));
let turns = 0;
async function chat(text: string) {
  const id = `number-${++turns}`, from = claude.__softHeartsClaudeCalls!.length;
  await call('chat', { id, messages: [{ role: 'user', content: text }], attachments: [], sentAt: Date.now() });
  await waitUntil(() => ended(id), 'her reply to end');
  return claude.__softHeartsClaudeCalls!.slice(from).filter(one => one.model !== 'haiku').map(one => one.prompt).join('\n');
}
const lines = (prompt: string) => prompt.split('\n').filter(line => line.includes('【求助信息卡上的电话】'));
const report: Record<string, any> = { regions: {} };
try {
  const { withHelpHere } = await import('../../../electron/wiring/help-here-wiring');
  const ownWords = withHelpHere(() => '聊过的', () => 'zh-CN');
  report.calm = ownWords();
  const setRegion = async (region: string) => { const settings = await call('getSettings'); await call('saveSettings', { ...settings, crisisRegion: region }, undefined, settings); };
  for (const region of ['US', 'other', 'HK'] as const) {
    await setRegion(region);
    report.regions[region] = { read: lines(await chat('今天吃了面')), expected: helpHereLine(region, 'zh') };
  }
  // Still on HK: the card, which comes up once for this.
  const from = state.sent.length, danger = lines(await chat('我刚吞了一把安眠药'));
  const open = () => state.sent.slice(from).filter((m: any) => m.channel === 'desk:safety-card' && m.args[0]?.open);
  await waitUntil(() => open().length, 'the help card');
  const card = open().at(-1).args[0], shown = crisisCardModel(card.region, 'zh').primary;
  report.card = { region: card.region, number: shown.number, emergency: shown.emergency, danger, own: ownWords() };
} catch (error) { report.error = String((error as Error)?.stack ?? error); }
process.stdout.write(`RIGHT-NUMBER ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));

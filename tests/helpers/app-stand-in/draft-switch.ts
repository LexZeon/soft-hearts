// Record only the isolated controls window's folder messages. The extra reads witness
// the host's recipient and MUST NOT be fed to the mounted page as a synthetic refresh.
import './boot';
import { until } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
await until(() => state.sent.some((m: any) => m.channel === 'desk:settings'), 'controls ready');
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const sender = controls.webContents;
const call = async (name: string, ...args: unknown[]) => state.handlers.get('desk:' + name)({ sender, senderFrame: sender.mainFrame }, ...args);
const { setEarlyOn } = await import('../../../shared/foundation/early-features');
setEarlyOn(['left-with-her']);
const roster = await call('getCharacterCards');
const first = await call('getHerFolder');
const one = roster.cards.find((c: any) => c.name === 'One').id;
async function change(id: string) {
  const from = state.sent.length;
  await call('switchCharacter', id);
  const current = await call('getHerFolder');
  const messages = state.sent.slice(from).filter((m: any) => m.window === 'controls');
  return {
    switched: messages.some((m: any) => m.channel === 'desk:characters' && m.args[0]?.activeId === id),
    fresh: current.left?.who === id,
    views: messages.filter((m: any) => m.channel === 'desk:her-folder').map((m: any) => m.args[0]),
  };
}
const away = await change(one);
const back = await change(roster.activeId);
const { companion } = await import('../../../electron/wiring/brain-wiring');
const { herFolder } = await import('../../../electron/wiring/initiative-together-wiring');
let reads = 0, blocked = false, restored = false;
const read = herFolder.view.bind(herFolder);
herFolder.view = () => { reads++; return read(); };
const context = companion.context.bind(companion);
companion.context = async (id, ...rest) => {
  if (id === one) { blocked = true; throw new Error('synthetic context failure'); }
  await context(id, ...rest);
  if (id === roster.activeId) restored = true;
};
const pushes = (from: number) => state.sent.slice(from).filter((m: any) => m.window === 'controls' && m.channel === 'desk:her-folder').length;
const start = state.sent.length;
const rejected = await call('switchCharacter', one).then(() => false, () => true);
companion.context = context;
const failed = { rejected, blocked, restored, stayed: (await call('getCharacterCards')).activeId === roster.activeId, reads, pushes: pushes(start) };
setEarlyOn([]);
reads = 0;
const switchedOff = state.sent.length;
await call('switchCharacter', one);
const off = { switched: (await call('getCharacterCards')).activeId === one, reads, pushes: pushes(switchedOff) };
const report = { first, off, failed, one, different: roster.activeId !== one && first.left?.who === roster.activeId, away, back };
process.stdout.write('DRAFT-SWITCH ' + JSON.stringify(report) + '\n', () => process.exit(process.exitCode ?? 0));

// Synthetic byte strings and the existing window stand-ins. No model parser or graphics backend is launched.
import './boot';
import { copyFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { until } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* optional stand-in services */ });
const electron = await import('electron') as unknown as { dialog: { showOpenDialog: unknown } };
await import('../../../electron/main');
const { CharacterCardStore } = await import('../../../electron/cards/character-cards');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
await until(() => state.sent.some((entry: any) => entry.channel === 'desk:settings'));
const callFrom = (win: any) => async (method: string, ...args: unknown[]) =>
  state.handlers.get(`desk:${method}`)!({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, ...args) as any;
const call = callFrom(state.windows.find((w: any) => w.role === 'controls'));
const hers = callFrom(state.windows.find((w: any) => w.role !== 'controls'));
const pick = async (file: string) => {
  electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  const { url } = await call('selectAsset', 'model');
  await hers('noteStageWork', false, { asked: url, on: url });
  return call('modelLoadOutcome', url);
};
const report: Record<string, unknown> = {};
try {
  const root = process.env.SOFT_HEARTS_STAND_IN_ROOT!;
  const a = path.join(root, 'fixture-a.pmx'), b = path.join(root, 'fixture-b.pmx'), next = path.join(root, 'fixture-c.pmx');
  writeFileSync(a, 'synthetic A'); writeFileSync(b, 'synthetic B');
  const first = await pick(b), linked = await call('getCharacterCards');
  const second = await pick(a), before = await call('getCharacterCards'), original = (await call('getSettings')).model.url;
  report.setup = first.state === 'shown' && second.state === 'shown' && linked.activeId !== before.activeId;
  renameSync(b, next);
  const adopt = CharacterCardStore.prototype.adoptModel;
  CharacterCardStore.prototype.adoptModel = function (decision, link) {
    if (decision.kind === 'bind' && decision.movedFrom) {
      report.race = true;
      copyFileSync(next, b); // the old location returned between planning and the write
    }
    return adopt.call(this, decision, link);
  };
  const offset = state.sent.length;
  report.refused = await pick(next).then(() => false, () => true);
  const after = await call('getCharacterCards');
  report.sameCard = after.activeId === before.activeId && after.cards.length === before.cards.length;
  report.sameModel = (await call('getSettings')).model.url === original;
  report.repaint = state.sent.slice(offset).some((entry: any) => entry.window !== 'controls' && entry.channel === 'desk:settings' && entry.args[0]?.model?.url === original);
} catch (error) { report.error = String(error); }
process.stdout.write(`MOVED-COMMIT ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));

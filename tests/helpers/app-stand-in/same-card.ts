// Boots electron/main.ts under the stand-ins and chooses the character who is already here, by each way a user or their Claude can
// (tests/activate-same-character.test.ts). What is counted: the messages that make a window start a new conversation view.
// Prints one line `SAME-CARD-REPORT <json>`.
import './boot';
import { copyFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.env.STAND_IN_REPLY_MS = '2500';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
await waitUntil(() => state.sent.some((m: any) => m.channel === 'desk:settings'));
await wait(300);
const controls = state.windows.find((w: any) => w.role === 'controls');
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args) as any;
const turnEnd = (id: string) => state.sent.find((m: any) => m.channel === 'desk:stream' && m.args[0]?.id === id && ['done', 'error', 'stopped'].includes(m.args[0]?.type))?.args[0].type;
const chat = (id: string) => call('chat', { id, messages: [{ role: 'user', content: '你好' }], attachments: [], sentAt: Date.now() });
/** How many times the windows were told to start the conversation view anew while `run` ran. */
const clears = async (run: () => Promise<unknown>) => {
  const from = state.sent.length;
  await run(); await wait(300);
  return state.sent.slice(from).filter((m: any) => m.channel === 'desk:vision-context-cleared' && !m.args[0]?.keepConversation || m.channel === 'desk:chat-reset').length;
};
const report: Record<string, any> = {};
try {
  const roster = await call('getCharacterCards') as { cards: { id: string }[]; activeId: string };
  const here = roster.activeId, other = roster.cards.find(card => card.id !== here)!.id;
  await chat('first'); await waitUntil(() => turnEnd('first'));
  report.bundled = await clears(() => call('useBundledModel')); // she is on it already
  report.saidHere = (await call('activateCharacterCard', here) as { alreadyHere?: boolean }).alreadyHere === true;
  report.activate = await clears(() => call('activateCharacterCard', here));
  report.switch = await clears(() => call('switchCharacter', here));
  // While she is answering: her reply goes on, and nothing waits for it.
  report.whileTalking = await clears(async () => {
    // Held until both choices are made, however slow this computer is; a choice that waits for her line gets it after a minute, and is seen to have waited.
    let letGo = () => {}; const held = globalThis as { __standInReplyHeld?: Promise<void> };
    held.__standInReplyHeld = new Promise<void>(resolve => { letGo = resolve; }); const late = setTimeout(letGo, 60_000);
    void chat('second'); await wait(100);
    await call('switchCharacter', here); report.answeredWhileTalking = turnEnd('second') === undefined;
    await call('activateCharacterCard', here);
    clearTimeout(late); held.__standInReplyHeld = undefined; letGo();
    await waitUntil(() => turnEnd('second'));
  });
  report.reply = turnEnd('second');
  // While she is answering: another one is asked for (it waits for her line), then the user changes their mind back.
  let stayed = false;
  const cleared = await clears(async () => {
    void chat('third'); await wait(100);
    const waiting = call('switchCharacter', other); await wait(100);
    await call('switchCharacter', here); await waiting; await waitUntil(() => turnEnd('third'));
    stayed = (await call('getCharacterCards') as { activeId: string }).activeId === here;
  });
  report.changedMind = { cleared, stayed };
  const model = (await call('getSettings') as { model?: { path: string } }).model;
  const { dialog } = await import('electron') as unknown as { dialog: { showOpenDialog: unknown } };
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [model!.path] });
  report.sameModelFile = model ? await clears(async () => { report.sameModelSaid = (await call('bindCharacterModelFile', here) as { notice?: string }).notice ?? null; }) : 'no model'; // she stands in it: nothing to wait for
  report.other = await clears(() => call('switchCharacter', other)); // the control: a real switch is still seen
  report.active = (await call('getCharacterCards') as { activeId: string }).activeId === other;
  // The one here goes with a model file that is then moved away: she comes back without it, and choosing her again has nothing to bring.
  const copy = path.join(process.env.SOFT_HEARTS_STAND_IN_ROOT!, 'moved-model.pmx');
  copyFileSync(model!.path, copy);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [copy] });
  await call('createCharacterForCurrentModel'); // a card of one's own: a preinstalled one keeps her own model
  const mine = (await call('getCharacterCards') as { activeId: string }).activeId;
  const bound = call('bindCharacterModelFile', mine);
  await waitUntil(async () => (await call('getSettings')).model?.path === copy, 'the active card tries the selected file');
  const tried = (await call('getSettings')).model.url;
  const small = state.windows.find((w: any) => w.role !== 'controls');
  await state.handlers.get('desk:noteStageWork')!({ sender: small.webContents, senderFrame: small.webContents.mainFrame }, false, { asked: tried, on: tried });
  await bound;
  await call('switchCharacter', here); rmSync(copy); await call('switchCharacter', mine);
  const thatOne = (await call('getCharacterCards') as { activeId: string }).activeId === mine;
  report.modelGone = { cleared: await clears(() => call('switchCharacter', mine)), here: thatOne };
} catch (error) { report.error = String((error as Error)?.stack ?? error); }
process.stdout.write(`SAME-CARD-REPORT ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));

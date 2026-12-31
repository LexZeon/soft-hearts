// Boots electron/main.ts under the stand-ins and reads the settings the way her card and the user's own Claude do: through the handlers the
// app really registered (tests/channel-reads.test.ts). A fake handler that answers at once cannot show a real one that answers later.
// Prints one line `CHANNEL-READS <json>`.
import './boot';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const { AgentChannelHost } = await import('../../../electron/safety/agent-channel/host');
let channel: InstanceType<typeof AgentChannelHost> | null = null;
const init = AgentChannelHost.prototype.init;
AgentChannelHost.prototype.init = function () { channel = this; return init.call(this); };
await import('../../../electron/main');
const { AGENT_HOST_OPERATIONS } = await import('../../../electron/safety/agent-channel/bridge');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
await waitUntil(() => state.sent.some((m: any) => m.channel === 'desk:settings'), 'the settings to reach the windows');
await waitUntil(() => channel?.enabled, 'the internal channel to open');
const controls = state.windows.find((w: any) => w.role === 'controls'), sender = controls.webContents;
const raw = (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender, senderFrame: sender.mainFrame }, ...args);
const report: Record<string, any> = {};
try {
  // Every read of the channel's list: does its real handler answer at once?
  report.later = []; report.missing = [];
  for (const method of AGENT_HOST_OPERATIONS.filter(name => name.startsWith('get'))) {
    if (!state.handlers.has(`desk:${method}`)) { report.missing.push(method); continue; }
    const value = raw(method);
    if (typeof value?.then === 'function') { report.later.push(method); await Promise.resolve(value).catch(() => {}); }
  }
  // The user's own Claude: what it reads of each setting, and what it changes.
  const tool = async (name: string, args: unknown = {}) => { const answer = await channel!.registry.call(name, args as never) as any; return answer.ok ? answer.result : { error: answer.error?.message ?? 'refused' }; };
  const listed = await tool('list_settings');
  report.unknown = listed.settings.filter((item: any) => item.value === null).map((item: any) => item.id).sort();
  report.known = listed.settings.length - report.unknown.length;
  report.partsOff = (await tool('get_status')).partsOff;
  const hair = async () => (await raw('getModelPhysicsSettings')).hair.enabled as boolean, soft = async () => (await raw('getModelPhysicsSettings')).deform?.enabled as boolean | undefined;
  report.start = { hair: await hair(), soft: await soft() };
  report.claude = await tool('set_setting', { id: 'physics_hair', value: !report.start.hair }); report.claudeHair = await hair();
  report.undone = !(await tool('undo_last_action')).error; report.undoneHair = await hair();
  report.soft = await tool('set_setting', { id: 'soft_layer', value: !report.start.soft }); report.softNow = await soft();
  // Her card in the chat, tapped.
  const { chatSettings } = await import('../../../electron/wiring/brain-wiring');
  const card = chatSettings.offer(chatSettings.beginTurn('把你的头发物理关掉吧').ticket, sender.id, 'reply', JSON.stringify({ id: 'physics_hair', value: !report.start.hair }))!;
  const done = await raw('chooseChatSetting', { proposalId: card.proposalId, choiceId: card.choices.find(choice => choice.proposed)!.choiceId });
  report.card = { current: card.current, proposed: card.proposed, state: done.state, message: done.message, hair: await hair() };
} catch (error) { report.error = String((error as Error)?.stack ?? error); }
process.stdout.write(`CHANNEL-READS ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));

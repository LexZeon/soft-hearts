// I-246 step 3: what an edition shows of the features it could lack, its model names and who the channel says forwarded a call, read
// from the modules themselves (the module-level lists are built when they load, so another edition is seen in a child process:
// tests/helpers/edition-override-hook.mjs). tests/edition-lacks.test.ts compares the Claude edition and the made-up one.
//   node --import tests/helpers/edition-override-hook.mjs --import tsx tests/helpers/edition-lacks-probe.ts   JSON to stdout
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function probeEdition(): Promise<Record<string, any>> {
  const { EDITION, editionLacksText } = await import('../../shared/foundation/edition.mjs');
  const { CONTROL_NAVIGATION } = await import('../../src/settings/control-navigation-state');
  const { CAPABILITIES } = await import('../../shared/settings/capabilities');
  const { matchTakeMeThere } = await import('../../shared/initiative/take-me-there');
  const { controlPageRequest } = await import('../../electron/safety/agent-channel/tools/control-page');
  const { CHAT_MODEL_CHOICES, IMPLIED_CHAT_MODEL, chatModelArgument, chatModelLabel, claudeModelOrDefault } = await import('../../shared/brain/claude-model');
  const { INNER_LOOP_MODEL, PICTURE_MODEL } = await import('../../electron/initiative/inner-loop/model');
  const { AGENT_TOOLS, AGENT_SETTINGS } = await import('../../shared/safety/agent-channel');
  const shim = await import('../../scripts/soft-hearts-mcp.mjs');
  const { ClaudeTaskSwitch, registerClaudeTaskIpc } = await import('../../electron/safety/claude-tasks/ipc');
  const { DEFAULT_SETTINGS } = await import('../../shared/foundation/defaults');
  const { INTERCONNECT_DEFAULT } = await import('../../electron/safety/agent-channel/interconnect');
  const { channelLinkFor } = await import('../../electron/safety/agent-channel/link-slot');

  const entry = (id: string) => { const found = CAPABILITIES.find(item => item.id === id); return found && { level: found.level, channel: !!found.channel, description: found.description }; };
  const page = (args: unknown) => { try { return { page: controlPageRequest(args).page }; } catch (error) { return { refused: (error as Error).message }; } };

  // The task switch with a file that says "on" (a profile copied from elsewhere), and with none.
  const dir = mkdtempSync(path.join(tmpdir(), 'sh-lacks-probe-'));
  let switchOn: boolean, switchFresh: boolean;
  try {
    switchFresh = await new ClaudeTaskSwitch(dir).load();
    writeFileSync(path.join(dir, 'claude-tasks.json'), JSON.stringify({ version: 1, enabled: true }));
    switchOn = await new ClaudeTaskSwitch(dir).load();
  } catch (error) { rmSync(dir, { recursive: true, force: true }); throw error; }
  // The task handlers with a service that would record anything it is asked to do.
  const used: string[] = [];
  const service = new Proxy({}, { get: (_target, name) => (...args: unknown[]) => { used.push(String(name)); return name === 'capabilities' ? { enabled: true } : args; } });
  const handlers = new Map<string, (...args: any[]) => unknown>();
  registerClaudeTaskIpc((method, operation) => { handlers.set(method, operation); }, { service: service as never, toggle: new ClaudeTaskSwitch(path.join(dir, 'switch')),
    confirmEnable: async () => true, openTaskConfirmation: () => { used.push('openTaskConfirmation'); }, broadcast: () => {} });
  const call = async (method: string, ...args: unknown[]) => { try { return { value: await handlers.get(method)?.(...args) }; } catch (error) { return { refused: (error as Error).message }; } };

  const tasks = { switchFresh, switchOn, methods: [...handlers.keys()].sort(), enabled: await call('claudeTasksEnabled'), capabilities: await call('codexTaskCapabilities'),
    list: await call('listCodexTasks'), start: await call('startCodexTask', { prompt: 'x', mode: 'read', workingDirectory: dir }), propose: await call('proposeCodexTask', 'x'),
    turnOn: await call('setClaudeTasksEnabled', true), used };
  rmSync(dir, { recursive: true, force: true });
  return {
    lacks: [...EDITION.lacks], said: { tasks: editionLacksText('tasks'), assistant: editionLacksText('assistant') },
    navigation: CONTROL_NAVIGATION.map(group => group.id),
    capabilities: { claude_tasks: entry('claude_tasks'), claude_assistant: entry('claude_assistant'), character_convert: entry('character_convert'), preview: entry('play_preview') },
    takeMeThere: { tasks: matchTakeMeThere('带我去 Claude 任务'), folder: matchTakeMeThere('带我去任务的工作目录'), assistant: matchTakeMeThere('带我去触摸手册'),
      screen: matchTakeMeThere('带我去打开屏幕共享') },
    controlPage: { tasks: page({ page: 'claude-tasks' }), assistant: page({ page: 'claude-assistant' }), convert: page({ item: 'character_convert' }), screen: page({ page: 'screen' }) },
    models: { choices: CHAT_MODEL_CHOICES.map(choice => [choice.value, choice.label]), implied: IMPLIED_CHAT_MODEL, empty: chatModelArgument(''), label: chatModelLabel(''),
      offered: (Object.keys(EDITION.agents[EDITION.slots.chat].models.choices) as string[]).map(name => claudeModelOrDefault(name)), small: INNER_LOOP_MODEL, picture: PICTURE_MODEL },
    channel: { catalogSaysClaude: /\bClaude\b/.test(JSON.stringify([AGENT_TOOLS, AGENT_SETTINGS])), shimSaysClaude: /\bClaude\b/.test(JSON.stringify(shim.toolList(shim.loadToolCatalog()))),
      undoTitle: /^撤回 \S+ 最近一次/.exec(AGENT_TOOLS.find(tool => tool.name === 'undo_last_action')?.description ?? '')?.[0], link: channelLinkFor().mode },
    tasks,
    defaults: { settings: DEFAULT_SETTINGS, interconnect: INTERCONNECT_DEFAULT },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(await probeEdition()) + '\n');
  setTimeout(() => process.exit(0), 50);
}

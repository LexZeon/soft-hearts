// I-246 shared pieces: what the pieces made shared in this batch say under whichever edition file this process loaded (another edition is
// seen in a child process: tests/helpers/edition-override-hook.mjs). tests/edition-shared-pieces.test.ts compares the Claude edition with
// a made-up one (tests/fixtures/edition-direct.json, "Mumi").
//   node --import tests/helpers/edition-override-hook.mjs --import tsx tests/helpers/edition-shared-pieces-probe.ts   JSON to stdout
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function probeSharedPieces(): Promise<Record<string, any>> {
  const { EDITION, SLOT_AGENTS } = await import('../../shared/foundation/edition.mjs');
  const { CHAT_AGENT_IS_WRITTEN } = await import('../../shared/foundation/assistant-name');
  const { describeOutage } = await import('../../shared/brain/chat-availability');
  const { channelSetupHints } = await import('../../src/safety/agent-channel-hints');
  const { CONTROL_NAVIGATION } = await import('../../src/settings/control-navigation-state');
  const { CONTROL_ROOTS } = await import('../../scripts/lib/control-navigation.mjs');
  const { smokeChatStandIn } = await import('../../scripts/lib/smoke-stand-in.mjs');
  const { chatModelTakesPictures, VisionProviderSupport } = await import('../../electron/senses/vision-support');
  const { findAgentProgram } = await import('../../electron/brain/agent-program');
  const { channelLinkFor } = await import('../../electron/safety/agent-channel/link-slot');
  const { channelSetupWanted } = await import('../../electron/safety/agent-channel/setup-file');
  const { agentKeyWanted } = await import('../../src/settings/AgentKeyPanel');
  const { createChatAgentKey } = await import('../../electron/brain/agent-key');

  const chat = SLOT_AGENTS.chat;
  const home = 'D:\\homes\\one', files = new Set([`C:\\tools\\${chat.command}.exe`]);
  const io = { stat: async (file: string) => { if (files.has(file)) return { isFile: () => true }; throw new Error('missing'); },
    access: async (file: string) => { if (!files.has(file)) throw new Error('missing'); } };
  const found = await findAgentProgram(chat, { platform: 'win32', env: { USERPROFILE: home, PATH: 'C:\\tools' }, home, io });
  let standIn: string;
  try { standIn = (await smokeChatStandIn()).script; } catch (error) { standIn = `refused: ${(error as Error).message}`; }
  const dir = mkdtempSync(path.join(tmpdir(), 'sh-shared-pieces-probe-'));
  let keyStatus: unknown;
  try {
    keyStatus = await createChatAgentKey({ directory: dir, secret: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }, packaged: true }).status();
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return {
    edition: EDITION.id,
    names: {
      written: CHAT_AGENT_IS_WRITTEN,
      loginHint: describeOutage({ kind: 'login-expired' }).hint,
      installHint: describeOutage({ kind: 'not-found' }).hint,
      channelHints: channelSetupHints(),
    },
    pages: CONTROL_NAVIGATION.map(group => group.id),
    smokePages: [...CONTROL_ROOTS],
    smokeStandIn: standIn,
    pictures: {
      chatModel: await new VisionProviderSupport().supports({ kind: 'claude', baseUrl: '', model: '' }, new AbortController().signal),
      [chat.models.chat]: chatModelTakesPictures(chat.models.chat),
      [chat.models.small]: chatModelTakesPictures(chat.models.small),
      opus: chatModelTakesPictures('opus'),
    },
    program: found,
    channel: { mode: channelLinkFor().mode, writesSetupFile: channelSetupWanted(channelLinkFor().mode) },
    key: { panel: agentKeyWanted(chat), status: keyStatus },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(await probeSharedPieces()));
}

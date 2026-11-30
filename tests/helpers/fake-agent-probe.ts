// I-246 step 4: the app's chat and small calls under a made-up edition whose chat and small-call slots are plugged into an in-process
// direct block (tests/fixtures/edition-direct.json, tests/helpers/direct-chat-block.ts). Run in a child process with the edition hook:
//   node --import tests/helpers/edition-override-hook.mjs --import tsx tests/helpers/fake-agent-probe.ts   JSON to stdout
// with SOFT_HEARTS_TEST_EDITION_FILE pointing at the fixture. tests/fake-agent-chat.test.ts reads what it prints. Nothing here starts a
// process: every model call reaches the stand-in endpoint or nothing.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function probeFakeAgent(): Promise<Record<string, unknown>> {
  const { EDITION } = await import('../../shared/foundation/edition.mjs');
  const brain = await import('../../electron/brain');
  const { chatSlots, pluggedChatEngine } = await import('../../electron/wiring/chat-slot-wiring');
  const { CompanionService } = await import('../../electron/brain/companion');
  const { ChatAvailability } = await import('../../electron/brain/chat-availability');
  const { INNER_LOOP_MODEL, decideWithClaude, quickLineWithClaude } = await import('../../electron/initiative/inner-loop/model');
  const { reactionsWantWarmLine } = await import('../../electron/mood/reactions/wiring');
  const { directChatBlock, DIRECT_SCENE } = await import('./direct-chat-block');

  // The edition's own block, provided the way an edition's build would: for its chat and its small calls.
  const world = directChatBlock(EDITION.slots.chat);
  brain.provideSmallCalls({ agent: EDITION.slots.smallCalls, pictures: false, keepsWarm: false, slot: world.slot });
  const usage: { call: string; known: boolean; inputTokens?: number | null }[] = [];
  const stopUsage = brain.observeTurnUsage(report => usage.push({ call: report.call, known: report.usage !== null, ...(report.usage ? { inputTokens: report.usage.inputTokens } : {}) }));

  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-fake-agent-'));
  const availability = new ChatAvailability({ line: () => null, cardKey: () => 'gene' });
  const engine = pluggedChatEngine({ availability, provider: () => ({ kind: 'claude', model: EDITION.agents[EDITION.slots.chat].models.chat }) }, EDITION,
    new Map([...chatSlots(), [world.slot.agent, world.slot]]));
  const service = new CompanionService(directory, () => {});
  const out: Record<string, unknown> = { edition: EDITION.id, chatAgent: EDITION.slots.chat, engineActive: engine.active };
  try {
    await service.load();
    await service.context('gene', { kind: 'claude', baseUrl: 'https://mumi.invalid/v1', model: '' }, '角色名称：Gene');
    let count = 0;
    /** One chat turn the way the app's chat turn runs it (tests/chat-refusal-fallback.test.ts): stream through the engine, finish once. */
    const say = async (text: string) => {
      const id = `turn-${++count}`;
      const shown: string[] = [];
      const turn = await service.begin(id, text, '角色名称：Gene', (type: string, piece: string) => { if (type === 'delta') shown.push(piece); });
      let error: unknown = null;
      try {
        await engine.stream({ kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: `角色名称：Gene\n\n${text}`, replyId: id }, new AbortController().signal, turn.push);
        await turn.finish('complete');
      } catch (failure) { error = failure; await turn.finish('error'); }
      await turn.finish('complete'); // a late second finish changes nothing
      const record = service.memory.read(turn.scope, turn.recordId, { messageLimit: 100 })!;
      const messages = record.messages.map(message => [message.role, message.content, message.status]);
      return { shown, error: error ? { message: (error as Error).message, unsafe: (error as { unsafe?: unknown }).unsafe === true } : null,
        messages: messages.slice(-2), total: messages.length, records: service.memory.list(turn.scope).total };
    };
    out.reply = await say(`${DIRECT_SCENE}reply`);
    out.second = await say('今天还好吗');
    out.toolsAtStart = await say(`${DIRECT_SCENE}tools-at-start`);
    out.wantsTool = await say(`${DIRECT_SCENE}wants-tool`);
    // Small calls: the inner loop's decision and a quick judgement go to the same endpoint, with the edition's small model.
    const signal = new AbortController().signal;
    out.quick = (await quickLineWithClaude('这句话要不要反应？', '只输出一个 JSON 对象。', signal)).text;
    out.decide = (await decideWithClaude('现在要不要动？', signal)).text;
    try { await quickLineWithClaude('看看这张图', '只输出一个 JSON 对象。', signal, undefined, ['data:image/png;base64,iVBORw0KGgo=']); out.picture = 'answered'; }
    catch (error) { out.picture = (error as Error).message; }
    out.smallModel = INNER_LOOP_MODEL;
    out.reactionsWarm = reactionsWantWarmLine({});
    out.keepsWarm = brain.smallCallsKeepWarm();
    out.requests = world.endpoint.requests.map(request => ({ model: request.model, system: request.system.slice(0, 40), keys: Object.keys(request).sort(),
      last: request.messages.at(-1)?.content.slice(-24) ?? '', images: request.messages.some(message => !!message.images?.length) }));
    out.usage = usage;
    out.available = availability.view().state;
  } finally {
    stopUsage();
    engine.dispose();
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  probeFakeAgent().then(result => { process.stdout.write(JSON.stringify(result)); process.exit(0); }, error => { process.stderr.write(String(error?.stack ?? error)); process.exit(1); });
}

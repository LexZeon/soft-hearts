// c650-19: a made-up edition whose small calls run on a block of its own runner that cannot see (tests/small-call.test.ts starts this
// with tests/helpers/edition-override-hook.mjs). JSON to stdout: what the runner got, and what a call with a picture was told.
import { EDITION } from '../../shared/foundation/edition.mjs';
import { provideSmallCalls, smallCall } from '../../electron/brain/small-call';
import { observeTurnUsage } from '../../electron/brain/turn-usage';

const ran: string[] = [], known: boolean[] = [];
observeTurnUsage(report => { known.push(report.usage !== null); });
provideSmallCalls({ agent: EDITION.slots.smallCalls, pictures: false, keepsWarm: false,
  run: async (task, _signal, emit) => { ran.push(task.prompt); emit('delta', '好'); return { inputTokens: 1, outputTokens: 1, cacheCreationInputTokens: 0, cacheReadInputTokens: 0, costUsd: 0 }; } });
const ask = (prompt: string, imageDataUrls: string[] = []) => smallCall({ kind: 'chat', model: 'mumi-small', workingDirectory: '', writable: false, prompt, imageDataUrls }, new AbortController().signal, () => {});
void (async () => {
  await ask('只有字');
  const refused = await ask('看图', ['data:image/png;base64,iVBORw0KGgo=']).then(() => 'answered', error => (error as Error).message);
  process.stdout.write(JSON.stringify({ ran, refused, known }));
})();

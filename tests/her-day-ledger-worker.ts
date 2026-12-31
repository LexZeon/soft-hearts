// One side of the ledger race in tests/her-day-judge-review2-ledger.test.ts: waits until a shared start time, then reserves one chat
// call in the given batch of the given ledger file and prints whether it got it. Only ever pointed at a temporary file by the test.
import { reserve } from '../scripts/her-day/lib/ledger';

const [file, name, startAt, chat] = process.argv.slice(2);
while (Date.now() < Number(startAt)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
try { console.log(JSON.stringify({ ok: reserve('chat', 'race', { name, limits: { small: 0, chat: Number(chat) } }, file) })); } catch (error) { console.log(JSON.stringify({ error: String((error as Error).message) })); }

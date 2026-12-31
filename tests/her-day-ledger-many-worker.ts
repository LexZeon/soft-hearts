// One side of the ledger tests in tests/her-day-judge-review3-ledger.test.ts: waits for a shared start time, then asks for `times` chat
// calls of one batch and prints how many were let through. Only ever pointed at a temporary file by the test.
import { reserve } from '../scripts/her-day/lib/ledger';

const [file, name, startAt, chat, times] = process.argv.slice(2);
while (Date.now() < Number(startAt)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
let yes = 0;
try {
  for (let i = 0; i < Number(times); i++) if (reserve('chat', `many${i}`, { name, limits: { small: 0, chat: Number(chat) } }, file)) yes++;
  console.log(JSON.stringify({ yes }));
} catch (error) { console.log(JSON.stringify({ yes, error: String((error as Error).message) })); }

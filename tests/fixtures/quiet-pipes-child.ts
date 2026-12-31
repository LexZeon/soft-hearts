// Child of tests/foundation-quiet-pipes.test.ts: keeps writing to its standard output after the parent stopped reading it.
// With "guard" as its argument it first calls quietBrokenPipes; without, the first failed write is an uncaught exception (exit code 1).
// It tells the parent it is ready on standard error (which stays open), then writes for a bounded time and exits 0.
import { quietBrokenPipes, swallowedPipeErrors } from '../../electron/foundation/quiet-pipes';

if (process.argv[2] === 'guard') quietBrokenPipes();
process.stderr.write('ready\n');
let rounds = 0;
const timer = setInterval(() => {
  rounds += 1;
  process.stdout.write(`line ${rounds}\n`);
  if (rounds < 40) return;
  clearInterval(timer);
  process.stderr.write(`done swallowed=${swallowedPipeErrors() > 0}\n`);
}, 25);

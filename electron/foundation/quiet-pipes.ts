// The app's own console output must never take the app down.
//
// When whoever started the app with piped output (a script, a test harness, another agent's controller) exits first, the next console
// write fails with EPIPE. With no listener on the stream that is an uncaught exception, and Electron puts "A JavaScript error occurred
// in the main process" over her, a blocking dialog on the user's desktop (seen by the open edition's install check on 2026-12-04, and
// the same class as the dialog a test launch left behind on 11-30). A console line nobody can read is not worth that: the write error
// is swallowed and counted. Node keeps process.stdout / process.stderr usable after an error (they are never really destroyed), so the
// listener stays for the life of the process and every later failed write ends here too.
//
// Called first thing by the trunk's first wiring call (electron/wiring/startup-wait-wiring.ts takeStartupLock). No module-level side
// effects.

interface ErrorSource { on(event: 'error', listener: (error: unknown) => void): unknown }

const quiet = new WeakSet<object>();
let swallowed = 0;

/** From now on a failed write to these console streams is swallowed (one listener per stream, however often this is called). */
export function quietBrokenPipes(streams: readonly ErrorSource[] = [process.stdout, process.stderr]): void {
  for (const stream of streams) {
    if (quiet.has(stream)) continue;
    quiet.add(stream);
    stream.on('error', () => { swallowed += 1; });
  }
}

/** How many console write errors were swallowed so far (diagnostics and tests). */
export const swallowedPipeErrors = (): number => swallowed;

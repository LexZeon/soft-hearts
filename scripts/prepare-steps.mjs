// The checks of a candidate, one after another (update-desktop.mjs prepare). The first failing step ends the run, except among the batches of unit
// tests: every batch runs, then all that failed is said at once. On 2026-12-23 two builds in a row stopped at a different test of the same batch, a
// quarter of an hour each, and nobody knew yet what the batches behind it would say.
const isUnit = label => label.startsWith('unit tests');

/** `run(script, args)`: resolves to the step's output, rejects when it failed. `unitOutput(output)`: once per unit batch that passed; may throw. */
export async function runSteps(steps, { run, unitOutput = () => {}, say = console.log }) {
  const failed = [];
  for (const [label, script, args] of steps) {
    if (failed.length && !isUnit(label)) break;
    say(`Checking ${label}...`);
    try { const output = await run(script, args); if (isUnit(label)) unitOutput(output); }
    catch (error) { if (!isUnit(label)) throw error; failed.push({ label, error }); say(`${label}: failed; the other batches still run.`); }
  }
  if (failed.length) throw new Error(failed.map(({ label, error }) => `${label}: ${error?.message ?? error}`).join('\n\n'), { cause: failed[0].error });
}

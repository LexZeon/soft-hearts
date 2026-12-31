// Probe (not a test): dumps every case at 60 and 30 fps as JSON, for before/after comparison (docs/claude/2026-12-15-codex-t1066-pending-beats.md).
import { writeFileSync } from 'node:fs';
import { PENDING_BEAT_CASES, runPendingBeats, tiltStart } from './pending-beats-world';

const out: Record<string, unknown> = {};
for (const fps of [60, 30]) {
  const start = tiltStart(runPendingBeats('none', fps));
  for (const mode of PENDING_BEAT_CASES) out[`${mode}@${fps}`] = runPendingBeats(mode, fps, start);
}
writeFileSync(process.argv[2], JSON.stringify(out));
console.log('wrote', Object.keys(out).length);
process.exit(0); // some imported module keeps a timer: the probe ends here

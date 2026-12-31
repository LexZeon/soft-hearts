// 表演层 step 1: what differs between a run's frame hashes and the recorded off golden (write-off-golden.ts --check). Every difference is
// reported: a frame, a length, a scene missing from the run or not in the golden (DeepSeek C-578 item 9: --check printed and still exited 0,
// and a shorter run read as "same"). Pure.
export function goldenDiffs(run: Readonly<Record<string, readonly string[]>>, golden: Readonly<Record<string, readonly string[]>>): string[] {
  const out: string[] = [];
  for (const [key, hashes] of Object.entries(run)) {
    const was = golden[key];
    if (!was) { out.push(`${key} not in the golden`); continue; }
    const first = hashes.findIndex((h, i) => h !== was[i]);
    if (first >= 0) out.push(`${key} differs from frame ${first}`);
    else if (hashes.length !== was.length) out.push(`${key} has ${hashes.length} frames, the golden ${was.length}`);
  }
  for (const key of Object.keys(golden)) if (!(key in run)) out.push(`${key} missing`);
  return out;
}

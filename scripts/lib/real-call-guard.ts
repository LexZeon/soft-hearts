// Command-line guard for the experiment scripts that can spend the user's Claude quota (docs/claude/2026-11-26-dev-script-guards.md).
// Before: the run was REAL unless `--fake` was typed, so a missing or misspelled `--fake` ("--fkae") quietly became a real call that used
// quota and sent a private chat snapshot to the model, and any unknown option was silently ignored.
// Now: the run is FAKE by default; a real one needs `--really-call-claude` (hard to type by accident), and an option the script does not
// know stops the run before anything is read or sent.
export const REAL_CALL_FLAG = '--really-call-claude';

export interface CliSpec {
  /** Options that take a value (`--out <dir>`), without the dashes. */
  readonly values: readonly string[];
  /** Options without a value, without the dashes. `fake` is always allowed; `really-call-claude` is added by the guard. */
  readonly flags: readonly string[];
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** Throws a plain sentence for the first option that is not in the spec (with the closest known one when it looks like a typo). */
export function assertKnownArgs(argv: readonly string[], spec: CliSpec): void {
  const values = new Set(spec.values), flags = new Set([...spec.flags, 'fake', REAL_CALL_FLAG.slice(2)]);
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (!token.startsWith('--')) throw new Error(`多出来一个参数 "${token}"（每个选项都以 -- 开头，带值的选项后面跟一个值）。`);
    const name = token.slice(2);
    if (values.has(name)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`${token} 后面要跟一个值。`);
      i++;
      continue;
    }
    if (flags.has(name)) continue;
    const near = [...values, ...flags].map(known => ({ known, d: distance(name, known) })).sort((a, b) => a.d - b.d)[0];
    throw new Error(`不认识的参数 ${token}${near && near.d <= 3 ? `，是不是想写 --${near.known}？` : '。'}没有开始，也没有调用任何东西。`);
  }
}

/** True when this run is fake (the default). Throws when both `--fake` and the real-call flag are given. */
export function isFakeRun(argv: readonly string[]): boolean {
  const real = argv.includes(REAL_CALL_FLAG);
  if (real && argv.includes('--fake')) throw new Error(`--fake 和 ${REAL_CALL_FLAG} 不能一起写。`);
  return !real;
}

/** The two checks every guarded script starts with: known options only, then fake unless the real flag is there. */
export function startRun(argv: readonly string[], spec: CliSpec): { fake: boolean } {
  assertKnownArgs(argv, spec);
  return { fake: isFakeRun(argv) };
}

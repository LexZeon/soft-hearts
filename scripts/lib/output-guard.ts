// A dev script must never write its output over something it was told to only read (a chat snapshot, a model file).
// 2026-11-26: `--save` of scripts/lib/i139-draft-replay.ts could be the snapshot's own files, and a face-shot sheet's `out` could be the
// model it was drawn from. One check, used by both.
import path from 'node:path';

const fold = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;

/** True when `inner` is `outer` itself or inside it. */
function within(outer: string, inner: string): boolean {
  const rel = path.relative(fold(outer), fold(inner));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Throws a plain sentence when `output` is, contains or lies inside any of the read-only paths. */
export function assertNotOverwriting(output: string, readOnly: readonly { label: string; path: string }[]): void {
  const out = path.resolve(output);
  for (const item of readOnly) {
    if (!item.path) continue;
    const protectedPath = path.resolve(item.path);
    if (within(protectedPath, out) || within(out, protectedPath)) throw new Error(`输出位置 ${out} 和只读的${item.label}（${protectedPath}）重叠，会覆盖它。换一个别处的输出位置；没有写任何东西。`);
  }
}

/**
 * Numbers for finger ownership round 3 (docs/claude/2026-12-20-finger-ownership.md「第三轮」; Codex T-1910, T-1920): a bone hung straight on the
 * wrist, alone, with a finger joint's name, while that finger's own chain is elsewhere in the hand. Two parts:
 *  - T-1874's 26 groups (tests/helpers/same-wrist-groups.ts): which bone each reader takes for the joint, by the exact name (the clip players)
 *    and by the exact name then the alias (the arm reach's lookup), both bone orders;
 *  - T-1910's thumbs (tests/helpers/off-chain-thumbs.ts) and the variants of Codex T-1920, the stray listed after and before the real thumb: whether
 *    the arm reach builds the right hand and why not, the thumb rows it drives, and a V sign at 30 and 60 frames a second (the peak local turn
 *    in degrees and the frames written, of the real middle and of the stray).
 * Uses only APIs that existed before the round, so the same file runs on an older checkout:
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/finger-ownership-r3-probe.ts
 *
 * Synthetic skeletons only; nothing is read from disk or written.
 */
import { HandOwnership } from '../../shared/foundation/hand-ownership';
import { sameWristGroups } from '../../tests/helpers/same-wrist-groups';
import { THUMB_KINDS, thumbRig, thumbVsign } from '../../tests/helpers/off-chain-thumbs';

const groups: Record<string, { exact: string; alias: string }> = {};
const tally = { exact: { A: 0, B: 0, '-': 0 }, alias: { A: 0, B: 0, '-': 0 } } as Record<'exact' | 'alias', Record<'A' | 'B' | '-', number>>;
for (const g of sameWristGroups()) {
  const read = (aliases: boolean) => {
    const seen = [g.bones, [...g.bones].reverse()].map(bones => { const bone = new HandOwnership(bones).finger(g.target, aliases).bone; return bone === g.a ? 'A' : bone === g.b ? 'B' : bone ? '?' : '-'; });
    return seen[0] === seen[1] ? seen[0] : `${seen[0]}/${seen[1]}`;
  };
  groups[g.label] = { exact: read(false), alias: read(true) };
  for (const way of ['exact', 'alias'] as const) { const got = groups[g.label][way] as 'A' | 'B' | '-'; if (got in tally[way]) tally[way][got]++; }
}

const thumbs: Record<string, unknown> = {};
for (const start of [0, 1] as const) for (const kind of THUMB_KINDS) for (const strayFirst of [false, true]) {
  const run = (fps: number) => thumbVsign(thumbRig(start, kind, strayFirst), fps);
  const r30 = run(30), r60 = run(60);
  thumbs[`${start === 0 ? '012' : '123'} ${kind}${strayFirst ? ' (stray first)' : ''}`] = { 30: r30, 60: r60 };
}

console.log(JSON.stringify({ tally, groups, thumbs }, null, 1));

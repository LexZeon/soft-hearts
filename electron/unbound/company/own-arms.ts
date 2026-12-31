/**
 * 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md; Codex T-1242, T-1244, T-1253): the arm report of someone else on the full-screen stage,
 * from her own page, for her own turn's line (electron/unbound/beat-situation.ts speakerArms).
 *
 * Before this her page's report never arrived: it was sent before she was shown (the sense bridge takes facts only from the window she is
 * shown in), and her instance's senses port refused every fact. Now exactly one fact opens, and only this narrowly:
 *  - only the kind 'arm-reach' (every other fact of hers stays refused, as before: `withOwnArmFacts`);
 *  - only through her own instance's port (the stage checks the port is the one made for this entry: `CompanyStage.takeOwnArms`);
 *  - only while she is out, not leaving, with a window;
 *  - only for the model this entry shows (`report.modelUrl` equal to hers);
 *  - kept on this entry and this window only (`OwnArmsSlot`), never in the shared notes the first one's turn reads: a new entry starts empty,
 *    a window gone forgets it, and two reports that disagree within one entry make it unknown until she comes out again (no generation to
 *    tell which is newer).
 * A hint, never a lock: what her page plays is not touched.
 */
import { parseArmAbilityReport, type ArmAbilityReport } from '../../../shared/unbound/arm-ability';
import type { UnboundMoodPorts } from '../mood-bridge';

/** The report kept on one entry: the window it came from, and the report (null: two reports disagreed, not known until she comes out again). */
export interface OwnArmsSlot { win: unknown; report: ArmAbilityReport | null }
/** What of one entry this reads and writes. */
export interface OwnArmsEntry { modelUrl?: string; win: unknown; arms?: OwnArmsSlot }

/** Takes her page's report onto this entry; false when it is not hers to take (another model, no window, not a report, a disagreement). */
export function keepOwnArms(entry: OwnArmsEntry, value: unknown): boolean {
  const report = parseArmAbilityReport(value);
  if (!report || !entry.win || !entry.modelUrl || report.modelUrl !== entry.modelUrl) return false;
  const kept = entry.arms;
  if (kept && kept.win === entry.win) {
    if (!kept.report) return false; // already not known for this entry
    if (JSON.stringify(kept.report) !== JSON.stringify(report)) { kept.report = null; return false; }
    return true;
  }
  entry.arms = { win: entry.win, report };
  return true;
}

/**
 * c600 (Codex T-1314): two reports of her own that disagreed within this entry (kept.report null on the window she is in now): not known for this
 * entry, and the hint must not fall back to the shared record or add any restriction until her next entry.
 */
export function ownArmsConflict(entry: OwnArmsEntry): boolean {
  const kept = entry.arms;
  return !!kept && !kept.report && !!entry.win && kept.win === entry.win;
}

/** The report of this entry for the model it shows, from the window she is in now; null otherwise. */
export function ownArmsNow(entry: OwnArmsEntry): ArmAbilityReport | null {
  const kept = entry.arms;
  if (!kept || !kept.report || !entry.win || kept.win !== entry.win || !entry.modelUrl) return null;
  return kept.report.modelUrl === entry.modelUrl ? kept.report : null;
}

/**
 * Her instance's mood ports with exactly one fact opened: 'arm-reach' goes to `take` (her entry), every other kind to her own senses port as
 * before (which refuses them). No senses port: unchanged (nothing is taken).
 */
export function withOwnArmFacts(mood: UnboundMoodPorts | undefined, take: (value: unknown) => boolean): UnboundMoodPorts | undefined {
  if (!mood?.senses) return mood;
  return { ...mood, senses: () => {
    const ports = mood.senses!();
    if (!ports) return ports;
    return { ...ports, fact: (kind, value) => kind === 'arm-reach' ? take(value) === true : ports.fact(kind, value) };
  } };
}

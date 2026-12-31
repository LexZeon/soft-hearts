/**
 * 2026-12-15 (Codex T-1086, docs/claude/2026-12-15-arm-gesture-capability.md): what the stage tells the page when a model's arms are known (a
 * model loaded: what each hand can carry, per gesture pose; cleared: null). The page keeps it, the check-up page's 「能做手势」 row says which
 * gestures this model cannot do, and the host hears it for her turn's line (noteJournalFact 'arm-reach'; never the journal). Pulled out of
 * stage-wiring.ts so a test can call it.
 */
import type { ArmAbilityReport } from '../../shared/unbound/arm-ability';

export function modelArmsLink(deps: { keep(report: ArmAbilityReport | null): void; panel(): { setArms(report: ArmAbilityReport | null): void } | null | undefined;
  tell(report: ArmAbilityReport): void }): (report: ArmAbilityReport | null) => void {
  return report => {
    deps.keep(report);
    try { deps.panel()?.setArms(report); } catch { /* the page repaints on its next change */ }
    if (report) try { deps.tell(report); } catch { /* the host may be going; the next load tells again */ }
  };
}

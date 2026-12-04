/**
 * Whether the soft layer can swell her cheeks on the current model, as the host remembers it (docs/claude/2026-12-01-deform-puff.md): the stage
 * says which tool found its parts (SoftReport), the app's settings say whether the layer and the puff are on. Both must hold; the layer off, the
 * puff off, or no cheeks found is the same as today (the cheek-puff action of a model without the shape is 「缺」). Pure.
 */
import type { DeformSettings } from './deform-settings';
import type { SoftReport } from './deform-page';

/** The stage looked at this model and the puff found its place (cheeks and head). */
export function softPuffFound(report: SoftReport | null | undefined): boolean {
  return !!report && report.model && report.looked && report.supported && report.status.some(entry => entry.tool === 'puff' && entry.usable);
}
/** Found, and the layer's switch and the puff's switch are both on. */
export function softPuffReady(report: SoftReport | null | undefined, settings: DeformSettings | null | undefined): boolean {
  return softPuffFound(report) && settings?.enabled === true && settings.tools.puff.enabled === true;
}

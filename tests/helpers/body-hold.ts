/**
 * I-279: a body ledger for host tests (shared/behaviors/body-hold), with the states that live elsewhere read from the test's own state.
 * `bodyOf({ game: () => state.playing })` is what the old `playing` port of the life host and the close moments was.
 */
import { BodyHoldLedger, type BodyProbeKind, type BodyStartRow } from '../../shared/actions';

export function bodyOf(probes: Partial<Record<BodyProbeKind, () => boolean>> = {}, journal?: (row: BodyStartRow) => void): BodyHoldLedger {
  const body = new BodyHoldLedger(journal ? { journal } : {});
  for (const [kind, read] of Object.entries(probes) as [BodyProbeKind, () => boolean][]) body.probe(kind, read);
  return body;
}

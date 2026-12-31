// I-279: her body's one ledger for the app
// (shared/behaviors/body-hold). Every host whose big action holds her body gets this same object: the hand reach (牵手), her walks and
// her peeks, kisses and hugs in full-screen, 猜拳 and 递东西. States that live elsewhere are read through probes the wiring files
// register where they live (asleep and a rub here from the inner loop and the mood; a pull from the companion window and from her
// full-screen life). A start the table turns away (or makes wait, or that something gives way to) is one 'body-start' journal row.
// Made on first use; no module-level side effects (tests/wiring-skeleton.test.ts).
import { BodyHoldLedger, type BodyProbeKind, type BodyStartRow } from '../../shared/actions';

let ledger: BodyHoldLedger | null = null;
let journalPort: ((row: BodyStartRow) => void) | null = null;

/** The app's one ledger (made on first use). */
export function bodyHold(): BodyHoldLedger {
  return ledger ??= new BodyHoldLedger({ journal: row => { try { journalPort?.(row); } catch { /* the journal never holds her body */ } } });
}

/** Where a 'body-start' row goes (the initiative wiring connects the journal once it has it). */
export function connectBodyJournal(write: (row: BodyStartRow) => void): void { journalPort = write; }

/** A state read where it lives (several readers of a kind: any one holding is enough). `yield`: how it gives way through its own path. Returns the way to take it out. */
export function bodyProbe(kind: BodyProbeKind, read: () => boolean, giveWay?: () => void): () => void { return bodyHold().probe(kind, read, giveWay); }

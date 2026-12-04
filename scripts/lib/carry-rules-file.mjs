// I-246 fourth shared batch: where an edition keeps the carry rules (I-255 带她过去, scripts/experience/carry-her-over-plan.mjs reads
// them; scripts/dev/data-map-table.ts --write-rules writes them). The rules come from the edition's data map, which names its own rows
// and folders (the assistant's label, the components folder, deep's Harness sessions), so every edition branch had to regenerate the
// shared file and it always counted as a changed main file. The Claude edition keeps scripts/experience/carry-her-over-rules.json;
// another edition keeps its own in scripts/editions/<id>/ (which edition-thin allows). A missing file stops the carry (loadRules
// throws): nothing is carried by another edition's rules. Plain JavaScript in a kept folder, so the public export's data-map-table.ts
// can import it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDITION } from '../../shared/foundation/edition.mjs';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The rules file of an edition. Throws for an id that is not edition-id-shaped (it becomes part of a path). */
export function rulesFileFor(edition = EDITION) {
  if (edition?.id === 'claude') return path.join(SCRIPTS, 'experience', 'carry-her-over-rules.json');
  if (typeof edition?.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(edition.id)) throw Error('The edition id is not readable; no carry rules.');
  return path.join(SCRIPTS, 'editions', edition.id, 'carry-her-over-rules.json');
}

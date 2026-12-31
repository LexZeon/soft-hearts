/** I-314 不高兴和惊讶一眼看得出: shipped off, opened early in the owner's edition (I-307 register, `negative-looks`). Off, every frame is the one it was. */
import { earlyOn } from '../../foundation/early-features';
import { NEGATIVE_LOOKS } from './knobs';

let override: boolean | null = null;
/** A trial, the pictures or a test sets it; null: as this edition has it. */
export function setNegativeLooksOn(value: boolean | null): void { override = value; }
export const negativeLooksOn = (): boolean => override ?? (NEGATIVE_LOOKS.enabled || earlyOn('negative-looks'));

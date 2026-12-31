/**
 * I-279: the companion window (小窗) asks the same table. Its page holds what holds her there (a game, an offer, her hand reach, your drag of
 * the window): those are read here as the table's rows, so a reach and an in-place kiss / hug there follow the rules of full-screen. Her
 * reach's source is not on the page: 'hands' (the two reach rows answer every column the window asks the same way). Pure.
 */
import { BODY_HOLDS, bodyStart, type BodyAnswer, type BodyHoldRow, type BodySource, type BodyStart } from './table';

export interface WindowBodyOn { pulled?: boolean; game?: boolean; give?: boolean; hand?: boolean }

/** The window's holders as rows, in table order. */
export function windowBodyRows(on: WindowBodyOn): BodyHoldRow[] {
  const rows = new Set<BodyHoldRow>();
  if (on.pulled) rows.add('pull');
  if (on.game) rows.add('game');
  if (on.give) rows.add('give');
  if (on.hand) rows.add('hands');
  return BODY_HOLDS.filter(row => rows.has(row));
}

/** The table's answer for a start in the window. */
export function windowBodyStart(on: WindowBodyOn, start: BodyStart, source: BodySource): BodyAnswer { return bodyStart(windowBodyRows(on), start, source); }

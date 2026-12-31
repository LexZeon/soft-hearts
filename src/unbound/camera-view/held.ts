/**
 * A preset picked while a moment of hers holds her close waits until she stands where she stands (edit.ts). The moment itself ends some seconds after
 * that (she comes to rest, unseen): measured, five seconds with nothing left to see. So: she is on her way back and has arrived.
 */
interface Place { xM: number; depthM: number }
/** Metres from her place that count as there. */
const THERE_M = 0.06;
export function heldClose(active: boolean, phase: string | null, at: Place | null, home: Place | null): boolean {
  return active && !(phase === 'settle' && !!at && !!home && Math.hypot(at.xM - home.xM, at.depthM - home.depthM) < THERE_M);
}

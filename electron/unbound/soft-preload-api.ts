/** The soft layer's settings page, full-screen's part (docs/claude/2026-12-01-deform-page.md): the page gets 「试一下」 and says what its stage can do. Nothing else. */
import { UNBOUND_EVENTS, UNBOUND_REQUESTS } from '../../shared/unbound/scene';
import type { SoftReport, SoftTry } from '../../shared/stage';

export interface UnboundSoftApi {
  onSoftTry(callback: (request: SoftTry) => void): () => void;
  /** Says what the stage can do; the answer says whether a page asked lately (only then does the stage look at its model). */
  softReport(report: SoftReport): Promise<boolean>;
}
export const UNBOUND_SOFT_API_KEYS = Object.freeze(['onSoftTry', 'softReport'] as const);

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;
type Subscribe = <T>(channel: string, callback: (value: T) => void) => () => void;

export function createUnboundSoftApi(invoke: Invoke, subscribe: Subscribe): UnboundSoftApi {
  return {
    onSoftTry: callback => subscribe(UNBOUND_EVENTS.softTry, callback),
    softReport: report => invoke(UNBOUND_REQUESTS.softReport, report) as Promise<boolean>,
  };
}

// 她的一天 (I-287 step 1f): the app's side of 「她的世界」 generation: which model and which one-shot call the writer uses, and the gate it waits behind.
// The call is the diary's own adapter (generateDiaryWithClaude: one tool-free headless process, the saved chat model), so there is no new kind of session.
// The gate is the same one the notebook and the plan memory use (memory-profile-wiring.ts noteGate): the user is mid-turn, she is speaking or hearing, another
// model call is running. The writer owns no timer: memory-her-day-wiring.ts calls its tick from the clock's her-day entry.
import { generateDiaryWithClaude } from '../memory';
import type { HerDayHost } from '../memory/her-day/host';
import { WorldWriter, type WorldWriterEvent } from '../memory/her-day/world-writer';

/** What the app lends the writer (memory-profile-wiring.ts hands it in; read when used, because the gate is built after the unit starts). */
export interface WorldCalls {
  /** The chat model as saved, or null when chat is not Claude. */
  model(): string | null;
  gate(): { userBusy(): boolean; modelBusy(): boolean; lastActivityAt(): number | null | undefined };
  /** Numbers and closed words only. */
  report?(event: WorldWriterEvent): void;
}

// (The parameter is called `day`, not `host`: the wiring golden reads an identifier called host as a registrar being handed on.)
export function createWorldWriter(day: HerDayHost, calls: WorldCalls): WorldWriter {
  return new WorldWriter({
    host: day, model: () => calls.model(), generate: (request, signal) => generateDiaryWithClaude(request, signal),
    userBusy: () => calls.gate().userBusy(), modelBusy: () => calls.gate().modelBusy(),
    lastActivityAt: () => { const at = calls.gate().lastActivityAt(); return typeof at === 'number' && Number.isFinite(at) ? at : null; },
    ...(calls.report ? { report: calls.report } : {}),
  });
}

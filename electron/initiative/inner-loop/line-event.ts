/** Her inner-loop line as the companion window is offered it (desk:vision-initiative, shared/senses/vision-runtime.ts). */
import type { VisionInitiativeEvent } from '../../../shared/senses';
import type { InnerLoopMessage } from './inner-loop';

/** `held`: her full-screen bubble already has it; `meeting`: shown, never read; `soft`: read quietly (a touch at night, shared/behaviors/touch-response/night.ts). */
export function innerLineEvent(message: InnerLoopMessage, soft: boolean, held: { held?: true } | undefined, meeting: boolean): VisionInitiativeEvent {
  const { unbilled, ...line } = message as InnerLoopMessage & { unbilled?: true }; // the mark rides on the event, beside `soft`
  return { type: 'offer', message: line, ...(unbilled ? { unbilled } : {}), ...held, ...(meeting ? { silent: true as const } : {}), ...(soft ? { soft: true as const } : {}) };
}

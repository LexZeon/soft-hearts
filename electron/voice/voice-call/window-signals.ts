/**
 * What only the call's own window can say about the call, and the host then goes by: words the user had begun as her voice began (`onWay`,
 * src/voice/voice-call/on-the-way.ts), and whether its microphone is heard (`hearing`, so the other window says the same). The rules of who may say it, apart from the wiring so a test reaches them.
 * No sound and no words come this way, and nothing of it is written down.
 */
export interface CallWindowPorts {
  /** The signal comes from the capture that is open now, from its own window, and that capture is current. */
  own(): boolean;
  readonly call: { readonly on: boolean; readonly addOn: { onWay(value: unknown): boolean }; hearing(on: unknown, her?: unknown): boolean };
}

/** Whether the host took it; null: it is not one of these signals. */
export function callWindowSignal(signal: unknown, ports: CallWindowPorts): boolean | null {
  if (!signal || typeof signal !== 'object') return null;
  if ('onWay' in signal) return ports.own() && ports.call.on && ports.call.addOn.onWay(signal.onWay);
  if ('hearing' in signal) return ports.own() && ports.call.on && ports.call.hearing(signal.hearing, (signal as { her?: unknown }).her);
  return null;
}

/** The microphone's part of the call's view: said to be on its way until the call's window heard it, and while no capture is open. `speakerAsleep`: it waits for the speaker. */
export const micHeard = (call: { readonly hears: boolean }, capture: unknown, speakerAsleep = false): { micWaiting?: true; speakerAsleep?: true } => call.hears && capture ? {} : { micWaiting: true, ...(speakerAsleep ? { speakerAsleep: true as const } : {}) };

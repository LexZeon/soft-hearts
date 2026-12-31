/**
 * Unbound v1 step 2: the small light near her while a sense is in use (docs/claude/2026-11-15-unbound-v1-step2-typing.md). The
 * companion window shows its own light for the face check; out in Unbound the user must still always see when the camera, the
 * microphone, the screen or the computer's sound is being used. This only decides what is lit and what the hover says.
 */
export interface UnboundSenses { camera: boolean; microphone: boolean; screen: boolean; audio: boolean; /** The computer's sound is on and none of it comes in (shared/senses soundLost). */ audioLost?: true }
export type SenseKey = 'camera' | 'microphone' | 'screen' | 'audio';
export const NO_SENSES: Readonly<UnboundSenses> = Object.freeze({ camera: false, microphone: false, screen: false, audio: false });

export interface RuntimeFacts {
  voiceInput?: boolean; screenSharing?: boolean; cameraSharing?: boolean; cameraLocal?: boolean; cameraImages?: boolean; cameraHeld?: boolean; locked?: boolean;
}

/**
 * What is really in use. The camera counts when something reads it: the local pose sensing, or the picture sending unless the user
 * said "别看" (then no frame is taken). Neither it nor the microphone while the user has the screen locked. Everything else is its own switch, as the host reports it.
 */
export function sensesFrom(runtime: RuntimeFacts, systemAudioActive: boolean): UnboundSenses {
  const awake = runtime.locked !== true, camera = awake && runtime.cameraSharing === true && (runtime.cameraLocal === true || runtime.cameraImages !== true || runtime.cameraHeld !== true);
  return { camera, microphone: awake && runtime.voiceInput === true, screen: runtime.screenSharing === true, audio: systemAudioActive === true };
}

export function sameSenses(a: UnboundSenses | null | undefined, b: UnboundSenses | null | undefined): boolean {
  const x = a ?? NO_SENSES, y = b ?? NO_SENSES;
  return x.camera === y.camera && x.microphone === y.microphone && x.screen === y.screen && x.audio === y.audio && x.audioLost === y.audioLost;
}

export const anySense = (senses: UnboundSenses | null | undefined): boolean => !!senses && (senses.camera || senses.microphone || senses.screen || senses.audio);

export const SENSE_LABELS: Readonly<Record<SenseKey, string>> = Object.freeze({ camera: '摄像头', microphone: '麦克风', screen: '屏幕', audio: '电脑的声音' });

/** The hover text: one line per sense that is on, and how to turn it off. Empty when nothing is on. */
export function senseLines(senses: UnboundSenses | null | undefined): string[] {
  if (!senses || !anySense(senses)) return [];
  const on = (Object.keys(SENSE_LABELS) as (SenseKey)[]).filter(key => senses[key]).map(key => `${SENSE_LABELS[key]}开着`);
  // 2026-12-21: each has its own switch in the panel a right click on her opens (「◉」 in the input box too), and what the user turns off stays off.
  return [...on, '想关哪一样，右键点她。'];
}

/** What the dots' hover says: every sense in the dots' order, which colour it is (its key) and whether it is on. */
export function senseLegend(senses: UnboundSenses | null | undefined): { key: SenseKey; label: string; on: boolean; state: string }[] {
  return (Object.keys(SENSE_LABELS) as SenseKey[]).map(key => {
    const on = senses?.[key] === true;
    return { key, label: SENSE_LABELS[key], on, state: !on ? '关着' : key === 'audio' && senses?.audioLost ? '开着，听不到' : '开着' };
  });
}

/** Which senses the light shows, in a fixed order (for the dots). */
export function litSenses(senses: UnboundSenses | null | undefined): (SenseKey)[] {
  return senses ? (Object.keys(SENSE_LABELS) as (SenseKey)[]).filter(key => senses[key]) : [];
}

export function parseSenses(value: unknown): UnboundSenses | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const keys = ['camera', 'microphone', 'screen', 'audio'] as const;
  if (!keys.every(key => typeof raw[key] === 'boolean')) return null;
  return { camera: raw.camera as boolean, microphone: raw.microphone as boolean, screen: raw.screen as boolean, audio: raw.audio as boolean, ...(raw.audioLost === true ? { audioLost: true as const } : {}) };
}

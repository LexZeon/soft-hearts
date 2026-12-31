// I-286 step 4: the system voice's shadow, host side (README.md). The wiring is electron/wiring/voice-shadow-wiring.ts.
export { SystemShadowHost, type ShadowTiming, type SystemShadowHostOptions } from './host';
export { MacShadowEngine, WindowsShadowEngine, parseSayVoices, parseWav, platformShadowEngine, type ShadowEngine, type ShadowSound, type ShadowVoice } from './engine';
export { SHADOW_SCRIPT } from './script';

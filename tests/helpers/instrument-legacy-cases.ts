// I-296: the texts, moods and pitches the older instruments are fingerprinted with (scripts/dev/instrument-legacy-golden.ts).
export interface LegacyCase { id: string; instrument: string; text: string; tone?: { rate: number; pitch: number }; pitch?: number }
const TEXTS: Record<string, string> = {
  zh: '你回来啦！今天过得怎么样？嗯……我刚才在窗边看云，有一朵像你的杯子。',
  en: "Oh, you're back! How was your day? Hmm... I was watching the clouds.",
  ja: 'おかえりなさーい。きょうは、どうだった？',
};
const TONES: Record<string, { rate: number; pitch: number } | undefined> = { calm: undefined, happy: { rate: 0.8, pitch: 0.8 }, sad: { rate: -0.8, pitch: -0.8 } };
export const LEGACY_CASES: LegacyCase[] = [];
for (const instrument of ['square', 'hum', 'ocarina']) for (const [t, text] of Object.entries(TEXTS)) for (const [m, tone] of Object.entries(TONES))
  LEGACY_CASES.push({ id: `${instrument}-${t}-${m}`, instrument, text, tone, pitch: m === 'sad' ? -3 : undefined });

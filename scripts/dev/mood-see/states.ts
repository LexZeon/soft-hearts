/**
 * The eight states the photo booth puts her in, and the numbers (levels: 50 = at this card's own baseline, as her own rules read them;
 * shared/foundation/mood.ts moodLevel). They are the strength one or a few ordinary moments give, a few points past where her rules start
 * calling her that; nothing is near 0 or 100, except boredom, which in the real records mostly sits at the top after an hour alone.
 *
 *   by: 'command'  the app's own developer test command (shared/foundation/mood-presets.ts holds the numbers and keeps its context for ten minutes)
 *   by: 'saved'    her saved mood in the throw-away profile, written while the app is closed (nothing in the app sets boredom or a mixed shy state)
 */
import type { MoodValues } from '../../../shared/foundation/mood';

export interface SeeState {
  id: string; name: string; by: 'command' | 'saved';
  command?: string;
  levels?: Partial<MoodValues>; boredom?: number;
  /** One harsh line through her own mood engine (tests/helpers/hurt-scene.ts), so the hurt (I-263) is there as in the edition the user lives with. */
  hurt?: 'cross';
  /** In the pictures (false: measured only). */
  shown: boolean;
  /** What the numbers are, for the record. */
  note: string;
}
export const SEE_STATES: readonly SeeState[] = Object.freeze([
  { id: 'calm', name: '平静', by: 'command', command: '测试：恢复心情', shown: true, note: '五个数在基线，B 0、M 0' },
  { id: 'happy', name: '开心', by: 'command', command: '测试：开心', shown: true, note: 'D70 E60 O55 C40，情境 positive' },
  { id: 'sad', name: '难过', by: 'command', command: '测试：难过', shown: true, note: 'D35 O45 E40，M 70' },
  { id: 'upset', name: '不满', by: 'saved', hurt: 'cross', shown: true, note: '一句冲她来的重话过她自己的引擎（D-6 O-6 E-6 N+6 C+6，情境 offense），委屈开着' },
  { id: 'longing', name: '想念你', by: 'command', command: '测试：想念', shown: true, note: 'O60 E45 D45，M 45' },
  { id: 'sleepy', name: '困', by: 'command', command: '测试：困了', shown: true, note: 'A、F 0.64（明显困倦），五个数在基线' },
  { id: 'bored', name: '无聊', by: 'saved', boredom: 90, shown: true, note: 'B 90，五个数在基线' },
  { id: 'shy', name: '紧张害羞', by: 'saved', levels: { O: 64, N: 70, C: 63, D: 57 }, shown: true, note: 'O64 N70 C63 D57（被夸得有点慌）' },
  { id: 'upset-plain', name: '不满（不带委屈）', by: 'command', command: '测试：不满', shown: false, note: 'C70 N70 D30 O40 E35，情境 offense；只量不出图' },
]);
export const SEE_MODELS = ['one', 'gene', 'mumi'] as const;
export type SeeModel = typeof SEE_MODELS[number];

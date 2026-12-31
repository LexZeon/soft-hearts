/**
 * 每轮【此刻的感知】后面补的短句（shared/brain/turn-awareness.ts）：困意阶段、上一句没读出来、问歌/视频但听不到看不到。
 * electron/main.ts 只在那一行后面接一次 `line(...)`，其余都在这里，可以单独测试。读不到的来源一律当作"没有这一句"，不影响聊天。
 */
import type { LastReplyReading } from '../voice';
import { MediaExplainTold, turnAwarenessText } from '../../shared/brain/turn-awareness';

export interface TurnAwarenessSources {
  /** The active character's mood host: how tired she is (MoodHost.tiredNow: her fatigue phase, or just woken); none, or undefined, while unknown. */
  mood(): { tiredNow(): unknown } | null | undefined;
  characterId(): string | null;
  reading: Pick<LastReplyReading, 'take'>;
  now?(): number;
}

export function createTurnAwareness(sources: TurnAwarenessSources) {
  const told = new MediaExplainTold();
  const safely = <T>(read: () => T, fallback: T): T => { try { return read(); } catch { return fallback; } };
  return {
    /**
     * The sentences to put right after this turn's perception line ('' = none). Call once per turn: the unread-reply note is
     * taken (told once), so the retry path reuses the string instead of calling again. `visitor`: it stays for the user's own next turn, and
     * what is explained to a guest is not remembered as told. `other`: someone else on stage answers: her own unread note, no tiredness (only
     * the desktop companion's is kept), and what was explained is counted for her apart.
     */
    line({ visitor, other, ...input }: { text: unknown; listening: boolean; screenSharing: boolean; scope: string; visitor?: boolean; other?: string }): string {
      return safely(() => turnAwarenessText({ ...input, scope: other ? `${input.scope}|${other}` : input.scope, phase: other ? undefined : safely(() => sources.mood()?.tiredNow(), undefined),
        unread: visitor ? null : safely(() => sources.reading.take(other ?? sources.characterId()), null), now: safely(() => sources.now?.() ?? Date.now(), Date.now()) }, visitor ? new MediaExplainTold() : told), '');
    },
  };
}

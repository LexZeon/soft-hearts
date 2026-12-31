// I-195: what her own alarms may wait for, read from the same signals the moments use (and nothing else): the user at the computer a long stretch,
// a return, something on the screen while watching together, a kiss or a hug. Nothing runs with the switch off. The first-today and late-night events
// come from the moment itself (host.ts, where it is made), and host.ts tells every time out of a full-screen program. Its tick calls this once a second.
import type { AlarmEvent } from '../../../shared/behaviors/alarms/interface';
import type { ScreenMomentEvent } from '../../../shared/behaviors/moments/interface';
import type { MomentHostPorts } from './ports';

const ALARM_OF_SCREEN: Readonly<Partial<Record<ScreenMomentEvent, AlarmEvent>>> = { error: 'screen-error', 'game-over': 'game-over', win: 'win', 'download-done': 'download-done', 'video-end': 'video-end' };

export class MomentAlarmEvents {
  private lastScreenAt = -Infinity;
  private readonly closeSeen = new WeakSet<object>();
  private closeStarted = false;

  constructor(private readonly ports: MomentHostPorts) {}

  /** `screen`: what was just seen while watching together, read only when the alarms are listening. */
  tick(characterId: string, now: number, active: boolean, backMinutes: number | null, screen: () => { event: ScreenMomentEvent; at: number } | null): void {
    const alarms = this.ports.alarms;
    if (!alarms) return;
    const read = <T>(get: () => T, fallback: T): T => { try { return get(); } catch { return fallback; } };
    const visitor = read(() => this.ports.visitor?.() === true, false);
    alarms.tick(active && !visitor, now);
    // Switched off, or someone else there (their return, hug and sitting are not the user's): the next first look only takes stock.
    if (!alarms.on || visitor) { this.closeStarted = false; return; }
    if (backMinutes !== null) alarms.event('back');
    const seen = screen();
    if (seen && seen.at !== this.lastScreenAt) { this.lastScreenAt = seen.at; const word = ALARM_OF_SCREEN[seen.event]; if (word) alarms.event(word); }
    const recent = read(() => this.ports.closeMoments?.() ?? [], []);
    for (const note of recent) {
      if (!note || typeof note !== 'object' || this.closeSeen.has(note)) continue;
      this.closeSeen.add(note);
      if (this.closeStarted && (note.kind === 'kiss' || note.kind === 'hug')) alarms.event(note.kind, note.characterId); // the first look only takes stock: older ones are not "now"
    }
    this.closeStarted = true;
  }
}

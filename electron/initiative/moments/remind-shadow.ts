// I-309: the user's reminders, old and new side by side (shared/behaviors/alarms/compare.ts). The old way (MomentHost.chatTurn) runs unchanged and
// is the only thing that notes or cancels. This adds the list as it was before the words were read and, once her reply is done, keeps which numbers
// each way took. One list per reply; a new turn drops the old one. Nothing here touches the store but to read it.
import type { CancelCompareRow } from '../../../shared/behaviors/alarms/interface';
import { cancelCompare, remindListLine, remindNumbers } from '../../../shared/behaviors/alarms/compare';
import type { ReminderStore } from './reminder-store';

export interface RemindShadowPorts {
  reminders?: ReminderStore;
  characterId(): string | null;
  clock?(): number;
  /** The card she is on reads English. */
  english?(): boolean;
  compare?(row: CancelCompareRow): void;
}

export class RemindShadow {
  private shown: { characterId: string; count: number; old: number[] } | null = null;

  /** `answered`: her reply to the latest typed message is complete. */
  constructor(private readonly ports: RemindShadowPorts, private readonly answered: () => void = () => {}) {}

  /** The chat turn: `old` is the old way, run exactly once; its line comes back with the list after it. `owner`: whose turn (null: the desktop one). */
  turn(owner: string | null, old: () => string): string {
    this.shown = null;
    let characterId: string | null = null, before: ReturnType<ReminderStore['waiting']> = [];
    try { characterId = this.ports.characterId(); if (characterId && (!owner || owner === characterId)) before = this.ports.reminders?.theUsers() ?? []; } catch { before = []; }
    const line = old();
    try {
      if (!characterId || !before.length) return line;
      const still = new Set(this.ports.reminders!.theUsers().map(item => item.id));
      this.shown = { characterId, count: before.length, old: before.flatMap((item, i) => still.has(item.id) ? [] : [i + 1]) };
      const list = remindListLine(before, (this.ports.clock ?? Date.now)(), this.ports.english?.() === true);
      return [line, list].filter(Boolean).join('\n');
    } catch { return line; }
  }

  /** Her completed reply's marks: compared and kept as numbers. Nothing is cancelled here. */
  reply(bodies: readonly string[] | undefined, owner: string | null): void {
    this.answered();
    const shown = this.shown;
    if (!shown || (owner && owner !== shown.characterId)) return;
    this.shown = null;
    const row = cancelCompare(shown.characterId, 'reminder', shown.old, remindNumbers(bodies, shown.count));
    try { if (row) this.ports.compare?.(row); } catch { /* the journal never changes what she does */ }
  }
}

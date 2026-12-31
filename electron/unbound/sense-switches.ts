/**
 * 2026-12-21: the on/off of each sense in the full-screen panel (docs/claude/2026-12-21-panel-switches.md). One click goes through the
 * user's own switch paths (electron/safety/agent-channel/bridge.ts PerceptionSwitches), so consent, missing components and records are
 * those of any other click, and it counts as the user's hand (electron/senses/switch-hand.ts): an off here stays off. The answer is what
 * the switches read afterwards, with the reason when it did not open. Names and closed words only.
 */
import type { PerceptionSwitches } from '../safety';
import type { SwitchNote } from '../senses';
import { SENSE_ROW_ITEMS, SENSE_ROWS, senseRowOf, type SenseRow, type SenseSwitchLook, type SenseWhy } from '../../shared/unbound/sense-switches';
import { bundleFactsFrom, bundleSwitch, type BundleFacts, type BundleItem } from './permission-bundle';

export interface SenseSwitchesPorts {
  /** Null until the control window registered the switches. */
  switches(): Pick<PerceptionSwitches, 'read' | 'set'> | null;
  /** What the user turned off out here (the permission bundle keeps it). */
  turnedOff(): readonly BundleItem[];
  /** The user said "别看": no picture is taken though the switch is on. */
  cameraHeld(): boolean;
  /** The computer's sound is switched on but its capture failed. */
  soundLost(): boolean;
  /** This row's device was asked for and is not open yet (electron/senses/audio-capture-host.ts opening). */
  opening?(row: SenseRow): boolean;
  /** Every switch that went through the host paths (electron/senses/switch-hand.ts onSwitched). */
  heard(listener: (note: SwitchNote) => void): () => void;
}
const ITEMS: Readonly<Record<SenseRow, readonly BundleItem[]>> = SENSE_ROW_ITEMS;
const REFUSALS: Readonly<Record<string, SenseWhy>> = Object.freeze({ 'needs-component': 'needs-component', preparing: 'preparing', unavailable: 'unavailable', 'not-local': 'no-words' });

export class SenseSwitches {
  private readonly why = new Map<SenseRow, SenseWhy>();
  /** One number per row; a newer click (or the user's off from anywhere) makes the older click's remaining steps stop. */
  private readonly turn: Record<SenseRow, number> = { microphone: 0, camera: 0, screen: 0, audio: 0 };
  private readonly stop: () => void;
  constructor(private readonly ports: SenseSwitchesPorts) { this.stop = ports.heard(note => this.heard(note)); }
  dispose(): void { this.stop(); }

  private heard(note: SwitchNote): void {
    const row = senseRowOf(note.item);
    if (!row || (note.by === 'watch' && note.refused)) return; // 一起看 did not get its words: its own row says so (input-watch.ts)
    if (note.by === 'page-failed' && !note.asked) this.why.set(row, note.lost ?? 'device');
    else if (note.asked && note.refused) this.why.set(row, REFUSALS[note.refused] ?? 'failed');
    else if (note.asked && note.on && this.why.get(row) !== undefined && note.item !== 'images') this.why.delete(row);
    if (note.by === 'user' && !note.asked) { this.why.delete(row); this.turn[row]++; }
  }

  private read(): BundleFacts | null { try { const switches = this.ports.switches(); return switches ? bundleFactsFrom(switches.read()) : null; } catch { return null; } }

  /** Null when the switches cannot be read (the panel then says so instead of showing something). */
  look(): SenseSwitchLook[] | null {
    const facts = this.read();
    if (!facts) return null;
    const off = this.ports.turnedOff();
    return SENSE_ROWS.map(row => {
      const items = ITEMS[row], on = items.some(item => facts[item]);
      return { row, on, byYou: !on && items.some(item => off.includes(item)), why: this.reason(row, on, facts), ...(on && this.ports.opening?.(row) ? { opening: true as const } : {}) };
    });
  }
  private reason(row: SenseRow, on: boolean, facts: BundleFacts): SenseWhy | null {
    const kept = this.why.get(row) ?? null;
    // Off: the sound opens even without the words, so what the words miss is never why it is off (2026-12-21).
    if (!on) return row === 'audio' && kept && kept !== 'device' ? 'failed' : kept;
    if (row === 'camera') {
      if (facts.images && this.ports.cameraHeld()) return 'held';
      if (!facts.camera) return kept && kept !== 'device' && kept !== 'failed' ? kept : 'pictures-only'; // why the pose part is missing, when a component is the reason
      return facts.images ? null : 'no-pictures';
    }
    // Nothing arriving comes before missing words: "only the rhythm" would say the rhythm still works.
    if (row === 'audio') return this.ports.soundLost() ? 'no-sound' : kept && kept !== 'device' && kept !== 'failed' ? 'no-words' : null;
    return null;
  }

  /** One click: this row on or off. Answers with every row as it reads afterwards. */
  async set(row: SenseRow, on: boolean): Promise<SenseSwitchLook[] | null> {
    const switches = this.ports.switches();
    if (!switches) return null;
    const turn = ++this.turn[row];
    this.why.delete(row);
    try {
      if (!on) {
        // The camera's two switches in one step, so nothing reads a frame between them.
        if (row === 'camera') await switches.set('camera', false, [], () => {});
        else for (const item of ITEMS[row]) { const { kind, purposes } = bundleSwitch(item, false); await switches.set(kind, false, purposes, () => {}); }
        return this.look();
      }
      for (const item of ITEMS[row]) {
        const { kind, purposes } = bundleSwitch(item, true);
        await switches.set(kind, true, purposes, () => { if (this.turn[row] !== turn) throw new Error('a newer click'); });
      }
    } catch { /* what it reads says the rest */ }
    if (this.turn[row] !== turn) return this.look(); // a newer click (or the user's off) has the row now: this one has nothing to say about it
    const facts = this.read();
    if (facts && !ITEMS[row].some(item => facts[item]) && !this.why.has(row)) this.why.set(row, 'failed');
    return this.look();
  }
}

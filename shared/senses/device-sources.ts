/**
 * I-190: the microphone and camera sources, as one store both windows (and the Unbound input box) read and write: the I-177 lists in this
 * profile's local storage (shared/voice/call-device-storage.ts). Choosing a microphone moves it to the top of the 「说」 list, so calls and
 * every other use of the microphone follow it; the camera has its own list in the same place. A `storage` event tells the other windows.
 *
 * Names only, owner names stripped; nothing here sends anything anywhere (no IPC). A window that cannot read the names (the Unbound input
 * box: it never gets the microphone) lists the names the companion window last saw plugged in. Browser objects come in as ports.
 */
import { CALL_DEVICES_STORAGE_KEY, localCallDeviceStorage, namesKnown, pickByPriority, stripDeviceName, type CallDeviceStorage, type DeviceInfo } from '../voice';
import { deviceMenu, promote, type SourceMenuModel } from './source-picker';
import { uiCopy } from '../foundation/ui-language';

type LiveMic = { deviceId: string; groupId: string };
type PickChange = { before: string[]; after: string[]; token: string; prior?: string };
type Change = (restore?: () => boolean) => void;
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Storage events arrive after the fact. Keep the actual before/after pair, not the last order this window happened to read. */
export function microphonePick(oldValue: string | null, newValue: string | null): PickChange | undefined {
  const read = (value: string | null) => localCallDeviceStorage({ getItem: () => value, setItem() {} }).load();
  const old = read(oldValue), next = read(newValue);
  if (next.micPick && next.micPick !== old.micPick)
    return { before: old.prefs.inputOrder, after: next.prefs.inputOrder, token: next.micPick, prior: old.micPick };
  return undefined;
}

// The live track, never a guess based on priority or on a cached default. A group can have several inputs.
function liveName(devices: DeviceInfo[], mic: LiveMic | null | undefined): string {
  if (!mic?.deviceId || !mic.groupId) return '';
  const group = devices.filter(d => d.kind === 'audioinput' && d.groupId === mic.groupId);
  if (!group.some(d => d.deviceId === mic.deviceId)) return '';
  const real = group.filter(d => !virtual(d.deviceId) && (virtual(mic.deviceId) || d.deviceId === mic.deviceId));
  return real.length === 1 ? stripDeviceName(real[0].label).slice(0, 80) : '';
}

export type DeviceSourceKind = 'microphone' | 'camera';
export interface DeviceSourcePorts {
  /** The page's devices (microphones and cameras; names are blank until the page was once given one). */
  enumerate(): Promise<DeviceInfo[]>;
  storage: CallDeviceStorage;
  /** Another window changed the stored lists. Returns how to stop listening. */
  watch(callback: (change?: PickChange) => void): () => void;
  /** A device was plugged in or out. */
  deviceChange(callback: () => void): () => void;
  /** This window's opening is the app's: what was read before it says nothing about what is plugged in now. */
  startsRun?: boolean;
}
export interface DeviceReading { microphones: string[]; cameras: string[]; known: Record<DeviceSourceKind, boolean>; listed: Record<DeviceSourceKind, boolean>; devices: DeviceInfo[] }

const KIND = { microphone: 'audioinput', camera: 'videoinput' } as const;
const virtual = (id: string) => id === 'default' || id === 'communications';
function namesOf(devices: readonly DeviceInfo[], kind: DeviceInfo['kind']): string[] {
  return [...new Set(devices.filter(d => d.kind === kind && !virtual(d.deviceId)).map(d => stripDeviceName(d.label)).filter(Boolean))].slice(0, 24);
}

/** The browser's own pieces; null-safe outside a page (tests pass their own ports). */
export function browserDeviceSourcePorts(): DeviceSourcePorts {
  const media = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  const page = typeof window === 'undefined' ? undefined : window;
  return {
    // The companion window is the first of the app's and stays; the control window and the Unbound input box come later.
    startsRun: typeof location !== 'undefined' && new URLSearchParams(location.search).has('pet'), // no-pet-ok: the companion window's address
    enumerate: async () => {
      const list = await media?.enumerateDevices?.() ?? [];
      return list.filter(d => d.kind === 'audioinput' || d.kind === 'audiooutput' || d.kind === 'videoinput')
        .map(d => ({ kind: d.kind as DeviceInfo['kind'], deviceId: d.deviceId, groupId: d.groupId, label: d.label }));
    },
    storage: localCallDeviceStorage(),
    watch: callback => {
      const listener = (event: StorageEvent) => {
        if (event.key !== CALL_DEVICES_STORAGE_KEY && event.key !== null) return;
        callback(microphonePick(event.oldValue, event.newValue));
      };
      page?.addEventListener('storage', listener);
      return () => page?.removeEventListener('storage', listener);
    },
    deviceChange: callback => {
      media?.addEventListener?.('devicechange', callback);
      return () => media?.removeEventListener?.('devicechange', callback);
    },
  };
}

export class DeviceSources {
  private readonly listeners = new Set<Change>();
  private live?: () => LiveMic | null | undefined;
  observeMicrophone(read: () => LiveMic | null | undefined): void { this.live = read; }
  /** Only a real failure reported by the capture owner can undo a menu pick. False also means idle, busy or unchanged. */
  followMicrophone(reselect: (failed?: () => void) => Promise<boolean> | undefined, tell: (line: string) => void): () => void {
    return this.onChange(restore => {
      void reselect(restore ? () => {
        if (restore()) tell(uiCopy('麦克风没换成，已恢复之前的选择。'));
      } : undefined)?.catch(() => false);
    });
  }
  /** A pick that failed after a newer one had replaced it: should the newer one fail too, go back past both. */
  private lost?: { token: string; before: string[] };
  private readonly stops: Array<() => void> = [];
  constructor(private readonly ports: DeviceSourcePorts = browserDeviceSourcePorts()) {
    if (ports.startsRun) { const state = ports.storage.load(); if (state.pluggedRead) { delete state.pluggedRead; ports.storage.save(state); } }
    try { this.stops.push(ports.watch(change => this.emit(change))); } catch { /* no storage events here */ }
    try { this.stops.push(ports.deviceChange(() => { void this.read().then(() => this.emit(), () => {}); })); } catch { /* no device events here */ }
  }

  /** What is plugged in now. With names readable, they are written down for the windows that cannot read them. */
  async read(): Promise<DeviceReading> {
    let devices: DeviceInfo[] = [];
    try { devices = await this.ports.enumerate(); } catch { devices = []; }
    const state = this.ports.storage.load();
    // Each kind's names are blank until the page had one of that kind once; then the last names seen stay (never an empty list over a known one).
    // The outputs' names, readable from the start since 2026-12-24, say nothing about either.
    const known = { microphone: namesKnown(devices, 'audioinput'), camera: namesKnown(devices, 'videoinput') };
    const next = { microphones: known.microphone ? namesOf(devices, 'audioinput') : state.plugged?.microphones ?? [], cameras: known.camera ? namesOf(devices, 'videoinput') : state.plugged?.cameras ?? [] };
    const listed = { microphone: known.microphone || state.pluggedRead?.microphone === true, camera: known.camera || state.pluggedRead?.camera === true };
    const marks = { ...(listed.microphone ? { microphone: true as const } : {}), ...(listed.camera ? { camera: true as const } : {}) };
    if ((known.microphone || known.camera) && JSON.stringify([next, marks]) !== JSON.stringify([state.plugged ?? null, state.pluggedRead ?? {}])) {
      state.plugged = next; state.pluggedRead = marks; this.ports.storage.save(state);
    }
    return { ...next, known, listed, devices };
  }

  /** The stored priority list of one kind (empty: the system default). */
  order(kind: DeviceSourceKind): string[] {
    const prefs = this.ports.storage.load().prefs;
    return kind === 'microphone' ? prefs.inputOrder : prefs.cameraOrder ?? [];
  }

  /** The preference needs no open microphone. Only the owning window can add the current device. */
  async menu(kind: DeviceSourceKind): Promise<SourceMenuModel> {
    const reading = await this.read();
    const order = this.order(kind);
    const menu = deviceMenu(kind, order, kind === 'microphone' ? reading.microphones : reading.cameras, reading.known[kind], reading.listed[kind]);
    if (kind === 'microphone') {
      const name = liveName(reading.devices, this.live?.());
      if (name && name !== order[0]) menu.notes = [...menu.notes ?? [], uiCopy('现在用的是：{0}', name)];
    }
    return menu;
  }

  /** The user chose: that name first in its list (null: the list is emptied, the system default). Only this profile's storage changes. */
  choose(kind: DeviceSourceKind, name: string | null): void {
    const state = this.ports.storage.load();
    let change: PickChange | undefined;
    if (kind === 'microphone') {
      change = { before: [...state.prefs.inputOrder], after: promote(state.prefs.inputOrder, name), token: crypto.randomUUID(), prior: state.micPick };
      state.micPick = change.token;
      state.prefs.inputOrder = change.after;
    }
    else { const order = promote(state.prefs.cameraOrder ?? [], name); if (order.length) state.prefs.cameraOrder = order; else delete state.prefs.cameraOrder; }
    this.ports.storage.save(state);
    this.emit(change);
  }

  /** The camera to open: the highest plugged-in entry of the camera list, or null (the system default, as before). */
  async cameraDeviceId(): Promise<string | null> {
    const order = this.order('camera');
    if (!order.length) return null;
    try { return pickByPriority(order, await this.ports.enumerate(), KIND.camera); } catch { return null; }
  }

  /** Something changed (a choice here, a choice in another window, a device plugged in or out). */
  onChange(callback: Change): () => void { this.listeners.add(callback); return () => { this.listeners.delete(callback); }; }

  dispose(): void { for (const stop of this.stops.splice(0)) { try { stop(); } catch { /* gone */ } } this.listeners.clear(); }

  private emit(change?: PickChange): void {
    const restore = change ? () => {
      const current = this.ports.storage.load();
      const before = this.lost && this.lost.token === change.prior ? this.lost.before : change.before;
      if (current.micPick !== change.token || !same(current.prefs.inputOrder, change.after)) { this.lost = { token: change.token, before }; return false; }
      current.prefs.inputOrder = [...before];
      delete current.micPick;
      this.ports.storage.save(current);
      this.emit();
      return true;
    } : undefined;
    for (const listener of [...this.listeners]) { try { listener(restore); } catch { /* one listener's trouble is its own */ } }
  }
}

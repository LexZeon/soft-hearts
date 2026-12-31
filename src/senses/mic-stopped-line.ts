/**
 * A device that stopped by itself, said where it can be read: the camera pulled out, or (first of the two)
 * why the microphone stopped when the system's default one changed. The window that held it may be the companion window, which shows no
 * failure notices (the user, 2026-11-02), so it tells the control window through this profile's storage. There the line stays under
 * 「语音输入」 until the microphone is on again, and a notice says it once. Its 「查看问题详情」 goes then too (docs/claude/2026-12-29-small-walk.md).
 */
import { MIC_DEFAULT_CHANGED } from '../../shared/senses/audio-capture';
import { CAMERA_GONE } from '../../shared/foundation/camera-gone-text';
import { uiText } from '../foundation/ui-language';

type Running = { voiceInput: boolean; cameraSharing?: boolean; cameraImages?: boolean };
/** One sentence that is passed on, the key the other window reads it under, and when the device counts as back. */
export interface StoppedKind { key: string; id: string; line: string; on(state: Running): boolean }
export const MIC_STOPPED: StoppedKind = { key: 'softhearts.micDefaultChanged', id: 'mic-stopped-line', line: MIC_DEFAULT_CHANGED, on: state => state.voiceInput };
/** Back is 「发图片」 itself: 「姿势识别」 may hold `cameraSharing` on by its own. */
export const CAMERA_STOPPED: StoppedKind = { key: 'softhearts.cameraGone', id: 'camera-stopped-line', line: CAMERA_GONE, on: state => state.cameraSharing === true && state.cameraImages === true };

/** The camera went away: its details may be taken back once it is on again. */
export const cameraGone = (failure: string): 'camera' | undefined => /摄像头已断开|The camera disconnected/i.test(failure) ? 'camera' : undefined;

/** The microphone went or would not open: over once voice input is on again, so its details may be taken back. */
export const micGone = (failure: string): 'mic' | undefined =>
  /系统默认的麦克风换了|default microphone changed|麦克风已断开|没有找到麦克风|No microphone was found|麦克风打不开|microphone would not open/i.test(failure) ? 'mic' : undefined;

export interface MicStoppedPorts {
  /** Where the line stands (null: a window that shows none). */
  line: { textContent: string | null; hidden: boolean } | null;
  toast(text: string): void;
  onRuntime(callback: (state: Running) => void): void;
  storage: Pick<Storage, 'setItem'>;
  /** The browser's `storage` event: written by another window. */
  onStorage(callback: (event: { key: string | null; newValue: string | null }) => void): void;
  /** The device went from off to on. */
  mended?(): void;
}

/** Returns what the window that held the device hands each of its failures to: only the kind's own sentence is passed on. */
export function micStoppedNotice(ports: MicStoppedPorts, kind: StoppedKind = MIC_STOPPED): (failure: string) => void {
  const show = () => {
    if (ports.line) { ports.line.textContent = uiText(kind.line); ports.line.hidden = false; }
  };
  ports.onStorage(event => { if (event.key === kind.key && event.newValue && ports.line) { show(); ports.toast(uiText(kind.line)); } });
  let listening: boolean | undefined;
  ports.onRuntime(state => {
    const on = kind.on(state);
    if (on && ports.line) ports.line.hidden = true;
    if (on && listening === false) ports.mended?.();
    listening = on;
  });
  let told = 0;
  return failure => {
    if (failure !== uiText(kind.line)) return;
    show();
    try { ports.storage.setItem(kind.key, `${Date.now()}.${++told}`); } catch { /* no storage here: the other window is not told */ }
  };
}

/** The control window's line, after `anchor` (the voice input's status line, or the camera's two switches). */
export function browserMicStoppedNotice(anchor: HTMLElement | null, toast: (text: string) => void, onRuntime: MicStoppedPorts['onRuntime'], mended?: () => void, kind: StoppedKind = MIC_STOPPED): (failure: string) => void {
  let line: HTMLElement | null = null;
  if (anchor) {
    line = anchor.ownerDocument.createElement('output');
    line.id = kind.id; line.className = 'hint'; line.hidden = true;
    anchor.after(line);
  }
  return micStoppedNotice({ line, toast, onRuntime, mended, storage: localStorage, onStorage: callback => window.addEventListener('storage', callback) }, kind);
}
export const browserCameraStoppedNotice = (anchor: HTMLElement | null, toast: (text: string) => void, onRuntime: MicStoppedPorts['onRuntime'], mended?: () => void): (failure: string) => void =>
  browserMicStoppedNotice(anchor, toast, onRuntime, mended, CAMERA_STOPPED);

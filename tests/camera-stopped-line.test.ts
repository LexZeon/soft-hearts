// A camera pulled out closes the switch and the line under the box; nothing said why. The companion window says no failure notices (the
// user, 2026-11-02), so the control window is told, the way it is told why the microphone stopped (tests/mic-stopped-line.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERA_STOPPED, cameraGone, micStoppedNotice, type MicStoppedPorts } from '../src/senses/mic-stopped-line';
import { CAMERA_GONE } from '../shared/foundation/camera-gone-text';
import { conciseFailure } from '../src/settings/notice-policy';
import { setUiLanguage, uiText } from '../src/foundation/ui-language';
import { anything, importStubbed } from './helpers/stubbed-wiring';

type State = { voiceInput: boolean; cameraSharing?: boolean; cameraImages?: boolean };
function windows() {
  const listeners = new Map<object, ((event: { key: string; newValue: string | null }) => void)>();
  const open = (shows: boolean) => {
    const id = {}, line = { textContent: '', hidden: true }, toasts: string[] = [], mended: number[] = [];
    let runtime: (state: State) => void = () => {};
    const ports: MicStoppedPorts = {
      line: shows ? line : null, toast: text => toasts.push(text), onRuntime: callback => { runtime = callback; },
      storage: { setItem(key, value) { for (const [other, listener] of listeners) if (other !== id) listener({ key, newValue: value }); } },
      onStorage: callback => { listeners.set(id, callback); },
      mended: () => { mended.push(1); },
    };
    return { line, toasts, mended, tell: micStoppedNotice(ports, CAMERA_STOPPED), runtime: (state: State) => runtime(state) };
  };
  return { open };
}

test('the control window shows that the camera disconnected, until 「发图片」 is on again; the companion window says nothing', () => {
  const w = windows(), companion = w.open(false), controls = w.open(true);
  companion.tell(CAMERA_GONE);
  assert.deepEqual([controls.line.textContent, controls.line.hidden, controls.toasts], [CAMERA_GONE, false, [CAMERA_GONE]]);
  assert.deepEqual([companion.line.textContent, companion.toasts], ['', []]);
  controls.runtime({ voiceInput: true, cameraSharing: false, cameraImages: false }); assert.equal(controls.line.hidden, false);
  controls.runtime({ voiceInput: false, cameraSharing: true, cameraImages: false }); assert.equal(controls.line.hidden, false, 'the pose recognition alone is not the camera back');
  controls.runtime({ voiceInput: false, cameraSharing: true, cameraImages: true }); assert.equal(controls.line.hidden, true);
  assert.equal(controls.mended.length, 1);
});

test('another failure of the camera is not told as a disconnection', () => {
  const controls = windows().open(true);
  controls.tell('no camera'); controls.tell('麦克风已断开');
  assert.equal(controls.line.hidden, true); assert.equal(cameraGone('no camera'), undefined);
});

test('the toast of the window that hears of it says the same words, in both languages, not 「操作没有完成」', () => {
  try {
    for (const language of ['zh-CN', 'en'] as const) {
      setUiLanguage(language);
      assert.equal(conciseFailure(`Error: ${uiText(CAMERA_GONE)}`), uiText(CAMERA_GONE));
      assert.equal(cameraGone(uiText(CAMERA_GONE)), 'camera');
    }
    assert.doesNotMatch(uiText(CAMERA_GONE), /[\u4e00-\u9fff]/u);
  } finally { setUiLanguage('zh-CN'); }
});

test('the window that held the camera hands its failure to the control window\'s line', async () => {
  const told: string[] = [], notified: unknown[][] = [];
  let onError: ((message: string, feature: string) => void) | null = null;
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop: anything() }), document: anything(), HTMLTextAreaElement: class {} });
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: {
    isPet: true, // no-pet-ok: the window-kind flag the wiring imports
    cameraGone, notify: (...args: unknown[]) => { notified.push(args); },
    browserCameraStoppedNotice: () => (failure: string) => { told.push(failure); },
    AudioReadingClient: class { init() {} }, CallControls: class { advisor = null; init() {} },
    MediaInput: class { constructor(options: { onError(message: string, feature: string): void }) { onError = options.onError; } },
  } });
  await wiring.startVoiceInput();
  (onError as unknown as (message: string, feature: string) => void)(CAMERA_GONE, 'cameraSharing');
  assert.deepEqual(told, [CAMERA_GONE]);
  assert.equal(notified[0][3], 'camera', 'mended when the camera is on again');
});

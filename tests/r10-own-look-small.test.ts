// R10 (2026-12-22, docs/claude/2026-12-22-look-small-only.md): a look she starts herself only ever hands her the small picture. Every path by
// which such a look starts is fed a full-size picture here: her proactive topic (screen and camera, through the real engine) and the two screen looks that were already
// small (屏幕只读大概 and 你现在方便吗 both take screenCaptures.glance). Not here: 和她一起看 (electron/senses/watch-notes/), a mode the
// user agreed to on its own, whose pictures are 768 wide; and her own look at you (I-085), which the user confirmed with a clear picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { captureProactiveFrames } from '../electron/senses/proactive-capture';
import { smallPictureOnly } from '../electron/senses/own-accord-frames';
import { ProactiveVision } from '../electron/senses/proactive-vision';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { screenCaptures, type ScreenCapturePorts } from '../electron/senses/screen-capture';
import { visionTopicPersonaTail } from '../shared/senses/vision-topic-prompt';
import type { MoodView } from '../shared/mood';
import { createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot } from '../shared/foundation/mood';
import type { Attachment } from '../shared/foundation/chat';
import { jpegOf } from './helpers/jpeg-of';

const SMALL_SCREEN = jpegOf(320, 200, 'screen'), SMALL_CAMERA = jpegOf(320, 240, 'camera');
const FULL_SCREEN = jpegOf(1600, 1000, 'screen'), FULL_CAMERA = jpegOf(1280, 720, 'camera');
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };

test('only a small, readable JPEG passes', () => {
  assert.equal(smallPictureOnly(SMALL_SCREEN), SMALL_SCREEN);
  assert.equal(smallPictureOnly(SMALL_CAMERA), SMALL_CAMERA);
  assert.equal(smallPictureOnly(jpegOf(180, 240)), jpegOf(180, 240));
  for (const big of [FULL_SCREEN, FULL_CAMERA, jpegOf(321, 200), jpegOf(320, 241), jpegOf(200, 320)]) assert.equal(smallPictureOnly(big), null);
  for (const odd of [null, undefined, '', 'data:image/jpeg;base64,AAAA', SMALL_SCREEN.replace('jpeg', 'png')]) assert.equal(smallPictureOnly(odd), null);
});

async function proactive(screen: string, camera: string): Promise<Attachment[] | null> {
  let now = 1_000_000, given: Attachment[] | null = null;
  const gate = new ProactiveSpeechGate(() => now); gate.setScope('scope');
  const vision = new ProactiveVision({ gate, clock: () => now, current: () => true,
    capture: signal => captureProactiveFrames({ screenOn: () => true, smallScreen: async () => screen,
      media: { sharesCameraFrames: () => true, state: { cameraOwner: 'pet' } }, smallCamera: async () => ({ source: 'camera', dataUrl: camera }) }, signal), // no-pet-ok: the companion window's owner key, as the media state names it
    generate: async attachments => { given = attachments; return '那边看起来挺安静的。'; },
    offer: () => true, present: async () => true, presentationCurrent: () => true, archive: async () => {} });
  await vision.start('scope', { id: 'cue', kind: 'speech', until: now + 30_000 }, true);
  vision.dispose(); gate.dispose();
  return given;
}

test('her proactive topic: a full-size screen or camera picture never reaches the model', async () => {
  assert.equal(await proactive(FULL_SCREEN, FULL_CAMERA), null, 'nothing small: nothing is said from a picture');
  assert.deepEqual(await proactive(FULL_SCREEN, SMALL_CAMERA), [{ source: 'camera', dataUrl: SMALL_CAMERA }]);
  assert.deepEqual(await proactive(SMALL_SCREEN, FULL_CAMERA), [{ source: 'screen', dataUrl: SMALL_SCREEN }]);
  assert.deepEqual(await proactive(SMALL_SCREEN, SMALL_CAMERA), [{ source: 'screen', dataUrl: SMALL_SCREEN }, { source: 'camera', dataUrl: SMALL_CAMERA }]);
});

test('the screen glance (屏幕只读大概, 你现在方便吗): asked at 320×200 and shrunk when the system hands back more', async () => {
  const asked: unknown[] = [];
  const image = (width: number, height: number): any => ({ isEmpty: () => false, getSize: () => ({ width, height }),
    resize: (size: { width: number; height: number }) => image(size.width, size.height),
    toJPEG: () => Buffer.from(jpegOf(width, height).split(',')[1], 'base64') });
  const captures = screenCaptures({
    media: { state: { screenSharing: true }, openings: { screen: 1 } }, companion: () => ({}), onScreen: () => true, displayOf: () => ({ id: 1 }),
    capturer: { getSources: async (options: { thumbnailSize: unknown }) => { asked.push(options.thumbnailSize); return [{ display_id: '1', thumbnail: image(2560, 1440) }]; } },
    visualSelf: () => ({}), intervalSeconds: () => 10,
  } as unknown as ScreenCapturePorts);
  const picture = await captures.glance(new AbortController().signal);
  assert.deepEqual(asked, [{ width: 320, height: 200 }]);
  assert.equal(smallPictureOnly(picture), picture);
});

test('what she is told about that look: her own side, the mood of it', () => {
  const tail = visionTopicPersonaTail('M', ['screen', 'camera'], '');
  assert.match(tail, /我自己想搭话/u);
  assert.match(tail, /气氛/u);
  assert.doesNotMatch(tail, /不要|不得|禁止/u);
});

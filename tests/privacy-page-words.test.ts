// What the privacy page promises is what happens (docs/claude/2026-12-25-small-leftovers-words.md, item 3). Since I-166 every message
// carries a small picture from each sense that is on, so no switch or status line may still say ordinary messages carry none.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CAMERA_BOTH_HINT, CAMERA_IMAGES_HINT } from '../src/senses/CameraSharingPanel';
import { SCREEN_LOOK_HINT } from '../src/senses/ScreenSharingOptions';
import { whatIsOnWords } from '../src/senses/what-is-on-words';
import { CAPABILITIES } from '../shared/settings';
import { TRAY_TIPS } from '../electron/senses/pose/tray';
import AGENT_CATALOG from '../shared/safety/agent-channel-catalog.json';
import { SEE_AND_SAY } from '../shared/senses/see-and-say/knobs';

const AGENT_SETTINGS = (AGENT_CATALOG as unknown as { settings: { id: string }[] }).settings;
const page = readFileSync('src/settings/layout.ts', 'utf8');
const RUNTIME = { voiceInput: false, screenSharing: false, cameraSharing: false };
const status = [{ screenSharing: true }, { cameraSharing: true, cameraImages: true }, { cameraSharing: true, cameraLocal: true }, {}].map(on => whatIsOnWords({ runtime: { ...RUNTIME, ...on } }).card).join('\n');
const NONE = /不附图|才附图|叫她看才看清楚|自动截图|一次性调用/u;

test('with a small picture on every message, nothing on the privacy page says there is none', () => {
  assert.equal(SEE_AND_SAY.smallFramesEveryTurn, true, 'these words are for a picture on every message: change them with the knob');
  const manual = CAPABILITIES.filter(spec => spec.id === 'camera_images').map(spec => spec.description);
  assert.equal(manual.length, 1);
  for (const text of [page, status, CAMERA_IMAGES_HINT, CAMERA_BOTH_HINT, SCREEN_LOOK_HINT, ...manual]) assert.doesNotMatch(text, NONE);
  for (const text of [CAMERA_IMAGES_HINT, CAMERA_BOTH_HINT, SCREEN_LOOK_HINT]) assert.match(text, /很小的(摄像头图|屏幕图|图)/u);
  assert.match(status, /屏幕图[\s\S]*很小的图/u);
});

test('the privacy card says what stays on this computer after sharing is off', () => {
  const card = page.split('\n').find(line => line.includes('id="privacy-card"')) ?? '';
  assert.match(card, /30 分钟/u);
});

test('no line claims a picture goes only when asked: the tray, the status line (watching together takes clear ones too), her own look switched off', () => {
  assert.doesNotMatch(TRAY_TIPS.images, /叫她看时/u);
  assert.doesNotMatch(status, /才看/u);
  const own = AGENT_SETTINGS.find(spec => spec.id === 'self_look');
  assert.ok(own);
  assert.doesNotMatch(JSON.stringify(own), /才看|发完一句她也会/u);
});

test('what Claude is said to receive includes a snapshot attached by hand (it goes with sharing off too)', () => {
  const data = page.split('\n').find(line => line.includes('id="privacy-data"')) ?? '';
  assert.match(data, /聊天时，Claude 会收到[^。]*快照/u);
});

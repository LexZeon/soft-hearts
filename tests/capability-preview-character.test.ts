import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowCapabilityPreviews, type WindowCapabilityContext } from '../src/unbound/window-mode/window-capability';
import { card } from './helpers/window-face-fixture';
import { CapabilityPreviews } from '../src/stage/capability-preview';

// C-520 (Codex T-768, T-772): 试一下 belongs to the character who was showing it, not only to the model mesh. Two characters on one model
// share the mesh, so a trial of A must end the frame B takes over, for every trial, with no flag.
const ctx = (characterId: string | undefined): WindowCapabilityContext => ({ ready: true, characterId, card: card(['tears', 'blush']),
  faceBlocked: false, mouthBlocked: false, lids: true, mouth: true, mood: true, blush: true, head: true, headOwned: false, drowsy: true, tears: true, free: true });

const run = (p: WindowCapabilityPreviews, mesh: object, seconds: number, who: string) => { let out = p.frame(0, mesh, who); for (let i = 0; i < seconds * 10; i++) out = p.frame(0.1, mesh, who); return out; };

test('a trial of A on a shared mesh ends when B takes over (tears and blush), and B can start her own', () => {
  const previews = new WindowCapabilityPreviews(), mesh = {};
  assert.equal(previews.start('tears', mesh, ctx('a')), true);
  assert.equal(previews.start('blush', mesh, ctx('a')), true);
  assert.ok(run(previews, mesh, 0.6, 'a').tears > 0.5);
  const frame = previews.frame(0.01, mesh, 'b');
  assert.equal(frame.tears, 0); assert.equal(frame.blush, 0); assert.equal(previews.active, false);
  assert.equal(previews.start('tears', mesh, ctx('b')), true, 'B starts a fresh trial from its first moment');
  assert.equal(previews.frame(0.0, mesh, 'b').tearsMs, 0);
});

test('the same character keeps her trial; a later refresh of the same id does not cut it', () => {
  const previews = new WindowCapabilityPreviews(), mesh = {};
  previews.start('tears', mesh, ctx('a'));
  assert.ok(run(previews, mesh, 1.1, 'a').tearsMs > 1000);
});

test('a trial started before any character is known is not cut when the character first arrives', () => {
  const previews = new WindowCapabilityPreviews(), mesh = {};
  previews.start('blush', mesh, ctx(undefined));
  assert.ok(previews.frame(0.5, mesh, 'a').blush > 0);
});

test('CapabilityPreviews: starting under another character drops the old trial too', () => {
  const p = new CapabilityPreviews(), mesh = {};
  p.start('tears', 0, mesh, 0, 'a');
  assert.equal(p.start('tears', 0.2, mesh, 0, 'b'), true);
});

// DeepSeek c530 item 4: start() asked "already showing?" before the new character's scope was applied, so a click on the same 试一下 between a
// character change and the next frame was swallowed (true, nothing started) and the next frame then cleared A's trial: nothing played.
test('a click on the same 试一下 after a character change, before any frame, plays for the new character', () => {
  const previews = new WindowCapabilityPreviews(), mesh = {};
  assert.equal(previews.start('tears', mesh, ctx('a')), true);
  assert.ok(run(previews, mesh, 0.6, 'a').tears > 0.5);
  assert.equal(previews.start('tears', mesh, ctx('b')), true); // B takes the mesh, the click comes before B's first frame
  const frame = previews.frame(0.01, mesh, 'b');
  assert.ok(frame.tearsMs > 0 && frame.tearsMs < 50, 'a fresh trial for B from its first moment, not A\'s leftover and not nothing');
  assert.ok(run(previews, mesh, 0.6, 'b').tears > 0.5, 'and it plays');
});

test('the same click on the same character while it shows is still swallowed (it keeps going); a model change before the click starts it fresh', () => {
  const previews = new WindowCapabilityPreviews(), mesh = {};
  previews.start('tears', mesh, ctx('a'));
  assert.equal(previews.start('tears', mesh, ctx('a')), true);
  assert.ok(run(previews, mesh, 0.6, 'a').tearsMs > 500, 'not restarted');
  const other = {};
  assert.equal(previews.start('tears', other, ctx('a')), true);
  assert.ok(previews.frame(0.01, other, 'a').tearsMs < 50, 'the old model\'s trial did not carry over');
});

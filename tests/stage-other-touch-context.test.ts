// Review of DeepSeek c614 (docs/claude/2026-12-20-one-wrist-one-owner.md 第四轮): someone on the full-screen stage beside the desktop companion.
// Her view named no context (no mood token, no conversation, no revision), so her own page took none of them: her face did not follow her
// mood, and no pat and no pinch on her ever began. Now her view names it like the first one's, and a touch on her belongs to the context it
// began in, on both sides. The real CompanionService, MoodHost, StageMoods, StageTouchMood (stageMoodPages, as the wiring uses it) and full-screen touch.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import { stageMoodPages } from '../electron/mood/stage-touch';
import { HerOutTouch } from '../src/unbound/her/out-touch';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import type { TouchFeedback } from '../src/mood';
import type { MoodInput, MoodView } from '../shared/mood';
import type { ProviderConfig } from '../shared/foundation/settings';
import { touchSurface } from './helpers/touch-dom';
import { syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

/** gene is the companion, aoi is on stage beside her; the page is aoi's own. */
async function stagePage(t: TestContext, run: (p: Awaited<ReturnType<typeof make>>) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stage-other-')), p = await make(t, directory);
  try { await run(p); } finally { p.touch.dispose(); await flush(); t.mock.timers.reset(); await p.service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
async function make(t: TestContext, directory: string) {
  const service = new CompanionService(directory, () => {});
  await service.load(); wireConversationKey(service); await service.context('gene', provider, 'G'); service.stage(['aoi']);
  const relayed: MoodView[] = [], listeners = new Set<(view: MoodView) => void>();
  const pages = stageMoodPages(() => service, (id, view) => { if (id !== 'aoi') return; relayed.push(view as MoodView); for (const tell of listeners) tell(structuredClone(view) as MoodView); });
  const mood = { get: () => pages.view('aoi'), interaction: (input: unknown) => pages.interaction('aoi', input) };
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: Date.now() });
  const taken: MoodInput[] = [], contact: (TouchFeedback | null)[] = [], notices: string[] = [], face = new WindowFace(); face.attach(syntheticRig());
  const { surface, pointer } = touchSurface(() => Date.now());
  const touch = new HerOutTouch(surface, { getMood: async () => structuredClone(mood.get()) as MoodView, onMood: tell => { listeners.add(tell); return () => { listeners.delete(tell); }; },
    moodInteraction: async input => { const answer = structuredClone(mood.interaction(input)) as MoodView; taken.push(input); return answer; } }, {
    region: () => ({ x: 700, y: 200, radius: 40, referenceWidth: 80, mouthX: 700, mouthY: 260, mouthRadius: 20, cheeks: [{ side: 'left', x: 670, y: 245, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 80 }] }),
    canTouch: () => true, view: view => { if (view) face.setMood(view); }, contact: feedback => { contact.push(feedback); face.setContact(feedback ? { ...EMPTY_CONTACT, ...feedback } as never : { ...EMPTY_CONTACT }); }, notice: message => { notices.push(message); } });
  touch.start(); await flush();
  let since = 0;
  return { service, touch, taken, contact, notices, relayed, pointer, face, mood,
    phase: () => service.moodOf('aoi')!.snapshot.phase, O: () => service.moodOf('aoi')!.snapshot.values.O,
    /** Frames of 20 ms; her mood is told once a second. */
    async run(seconds: number, each: (at: number) => void = () => {}) {
      for (let i = 0; i < seconds * 50; i++) { each(Date.now() / 1000); t.mock.timers.tick(20); if ((since += 20) >= 1000) { since = 0; service.stageMoods.tick(); } await flush(); face.frame(0.02, { shown: true, adjusting: false, voiced: false, speaking: false }); }
    } };
}
const sessions = (inputs: readonly MoodInput[]) => [...new Set(inputs.map(input => input.sessionId))];

test('her page takes her mood, and a pat on her counts for her (not for the companion)', async t => {
  await stagePage(t, async p => {
    assert.equal(p.touch.mood?.characterId, 'aoi', 'the first read is taken');
    const before = p.O(), companion = p.service.mood.get().snapshot.values.O;
    await p.run(2.5, at => p.pointer('pointermove', 700 + 14 * Math.sin(at * 7), 195));
    assert.equal(p.phase(), 'rua'); assert.ok(p.O() > before, `closer to you: ${before} -> ${p.O()}`);
    assert.ok(p.contact.some(feedback => feedback?.contact), 'her face and head answer the hand');
    p.pointer('pointerleave', 0, 0); await p.run(0.5);
    assert.equal(p.phase(), 'idle'); assert.deepEqual(p.notices, []);
    assert.ok(Math.abs(p.service.mood.get().snapshot.values.O - companion) < 0.5, 'the control: the companion was not patted');
    // A held cheek too.
    p.pointer('pointerdown', 670, 245, { buttons: 1 }); await p.run(0.6, at => p.pointer('pointermove', 670 + 12 * Math.sin(at * 5), 245, { buttons: 1 }));
    assert.equal(p.phase(), 'cheek'); p.pointer('pointerup', 670, 245); await p.run(0.5);
    assert.equal(p.taken.filter(input => input.type === 'cheek').length, 1); assert.equal(p.phase(), 'idle');
  });
});

test('every view of hers names her token and conversation, each at a later revision; the active one\'s is the companion\'s own', async t => {
  await stagePage(t, async p => {
    const a = p.service.moodOf('aoi')!, b = p.service.moodOf('aoi')!;
    assert.ok(a.token && a.conversation && a.token === b.token && a.conversation === b.conversation); assert.ok(b.revision! > a.revision!);
    assert.notEqual(a.conversation, p.service.mood.get().conversation);
    assert.equal(p.service.moodOf('gene')!.token, p.service.mood.get().token);
    p.service.stage([]); assert.equal(p.service.moodOf('aoi')?.token, undefined, 'off the stage: no context to touch her in');
    p.service.stage(['aoi']); assert.notEqual(p.service.moodOf('aoi')!.token, a.token, 'another stay is another context');
  });
});

test('her conversation is over while she is patted: the hand goes on as a new pat, and nothing of the old one is taken', async t => {
  await stagePage(t, async p => {
    const turn = await p.service.begin('a1', '你好', 'A', () => {}, { characterId: 'aoi' }); turn.push('delta', '嗯嗯。'); await turn.finish('complete');
    const stroke = (at: number) => p.pointer('pointermove', 700 + 14 * Math.sin(at * 7), 195);
    await p.run(1.5, stroke);
    const [old] = sessions(p.taken), was = p.service.moodOf('aoi')!.conversation, from = p.contact.length;
    await p.service.memory.forgetScope({ characterId: 'aoi', providerScope: memoryProviderScope(provider) }, async () => {});
    const now = p.service.moodOf('aoi')!; assert.notEqual(now.conversation, was, 'fixture: another conversation');
    assert.throws(() => p.mood.interaction({ token: now.token, conversation: was, sessionId: old, type: 'rua', id: 'late', activeMs: 200 }), /已失效/u);
    const told = p.relayed.length; await p.run(1.5, stroke);
    assert.equal(p.relayed[told].snapshot.phase, 'idle', 'the old pat has ended at the host when her page hears of the change');
    assert.equal(sessions(p.taken).length, 2, 'one new pat'); assert.equal(p.phase(), 'rua');
    assert.ok(p.contact.slice(from).every(feedback => feedback?.contact), 'she never feels the hand let go');
    p.pointer('pointerleave', 0, 0); await p.run(0.5); assert.equal(p.phase(), 'idle');
  });
});

test('she leaves the stage with a hand on her: she is not left being patted by nobody', async t => {
  await stagePage(t, async p => {
    await p.run(0.5, at => p.pointer('pointermove', 700 + 14 * Math.sin(at * 7), 195)); assert.equal(p.phase(), 'rua', 'fixture');
    p.service.stage([]); assert.equal(p.phase(), 'idle');
    p.service.stage(['aoi']); assert.equal(p.phase(), 'idle');
  });
});

test('a picture dragged over her is not hers (her host takes no snack): her mouth stays shut and nothing is sent', async t => {
  await stagePage(t, async p => {
    const file = { name: 'cake.png', type: 'image/png', size: 1000 };
    await p.run(0.9, () => p.pointer('dragover', 700, 260, { dataTransfer: { types: ['Files'], files: [file] } }));
    p.pointer('drop', 700, 260, { dataTransfer: { types: ['Files'], files: [file] } }); await p.run(0.2);
    assert.deepEqual(p.taken, []); assert.deepEqual(p.notices, []); assert.equal(p.contact.some(feedback => feedback?.feeding), false);
  });
});

// A half line on its way home is kept until her small window says it has it (docs/claude/2026-12-30-fullscreen-call.md): the three places
// that carry that receipt, each the real wiring file with everything around it stood in for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import * as catchUp from '../electron/brain/page-catch-up';
import { VoiceDraftInput } from '../src/voice/VoiceDraftInput';
import { homeLines } from '../electron/unbound/draft-home';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Stands in for anything: every property, call and `new` gives another one. */
function any(given: Record<string, unknown> = {}): any {
  const made = new Map<string | symbol, unknown>(Object.entries(given));
  return new Proxy(function () {}, {
    get: (_t, key) => made.has(key) ? made.get(key) : key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? function* () {} : (made.set(key, any()), made.get(key)),
    set: (_t, key, value) => { made.set(key, value); return true; }, apply: () => any(), construct: () => any(),
  });
}
function load(file: string, modules: Record<string, unknown>, globals: Record<string, unknown> = {}): any {
  const module = { exports: {} }, names = Object.keys(globals);
  const code = transformSync(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  new Function('require', 'module', 'exports', ...names, code)((name: string) => modules[name] ?? any(), module, module.exports, ...names.map(name => globals[name]));
  return module.exports;
}
const [line] = homeLines([{ text: '半句' }], null);

test('her small window says it has the half line once it is in its box, and says nothing for other words given back', async () => {
  let heard!: (event: unknown) => void;
  const took: string[] = [], box = { value: '' };
  const desktop = any({ onVoiceConversation: (run: typeof heard) => { heard = run; }, tookHalfLine: async (id: string) => { took.push(id); } });
  const wiring = load('src/wiring/voice-chat-wiring.ts', {
    '../voice': any({ VoiceDraftInput, unsentSentenceNotice: () => '' }),
    '../brain': any({ chatRefill: { run: (go: () => void) => go() } }),
    './shell-wiring': any({ isPet: true, windowKind: 'pet', $: (id: string) => id === 'chat-input' ? box : any() }), // no-pet-ok: the existing window kind names
  }, { window: any({ desktop }), document: any() });
  await wiring.startVoiceInput();
  heard(line);
  assert.equal(box.value, '半句');
  assert.deepEqual(took, [line!.groupId]);
  heard({ ...line, epoch: 'a-call', groupId: 'left' });
  assert.equal(took.length, 1);
});

test('what the full screen hands home is kept for the small window before it is sent', () => {
  let typing: any;
  const done: unknown[][] = [];
  const wiring = load('electron/wiring/unbound-wiring.ts', {
    './parts-wiring': any({ startUnitSync: (_part: string, _unit: string, run: () => void) => run() }),
    './page-life-wiring': any({ keepHalfLine: (draft: unknown) => done.push(['keep', draft]) }),
    './shell-wiring': any({ broadcast: (channel: string, value: unknown) => done.push([channel, value]) }),
    '../unbound/typing-wiring': any({ createUnboundTyping: (given: unknown) => { typing = given; return any(); } }),
  });
  wiring.wireUnbound(any());
  wiring.startUnbound(any());
  done.length = 0;
  typing.home([line]);
  assert.deepEqual(done, [['keep', line], ['desk:voice-conversation', line]]);
});

test('only her small window\'s own page may say it has a half line; until then a page that reads again gets it', () => {
  const handlers = new Map<string, (sender: number, value: unknown) => void>(), sent: unknown[] = [];
  const page = (id: number) => ({ isDestroyed: () => false, webContents: { id, isCrashed: () => false, send: (_channel: string, value: unknown) => sent.push(value) } });
  const wiring = load('electron/wiring/page-life-wiring.ts', { '../brain/page-catch-up': catchUp }, { setTimeout: (run: () => void) => { run(); return any(); } });
  wiring.registerPageLife({ scopedHost: (name: string, run: never) => { handlers.set(name, run); } });
  wiring.watchPages(page(9), page(5), async () => {});
  const read = () => { sent.length = 0; wiring.tellMissed('pet'); return [...sent]; }; // no-pet-ok: the existing window kind value
  wiring.keepHalfLine(line);
  assert.deepEqual(read(), [line]);
  handlers.get('tookHalfLine')!(9, line!.groupId);
  assert.deepEqual(read(), [line], 'another window\'s word is not taken');
  handlers.get('tookHalfLine')!(5, line!.groupId);
  assert.deepEqual(read(), []);
});

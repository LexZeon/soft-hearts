// A spoken sentence that was not handled stays in the chat until the user closes it, and does not stand in the way of the next call
// (docs/claude/2026-12-30-kept-words.md). The wiring runs as it is, over stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { VoiceDraftInput } from '../src/voice/VoiceDraftInput';

test('kept originals do not gate the next call, none is dropped, and closing one removes only that one', async () => {
  const shown: any[] = [];
  const element = (tag: string): any => {
    const made: any = { tag, style: {}, kids: [] as any[], value: '', isConnected: false, setAttribute() {}, focus() {}, select() {},
      append(...kids: any[]) { made.kids.push(...kids); }, remove() { shown.splice(shown.indexOf(made), 1); } };
    return made;
  };
  const place = { isConnected: true, append: (root: unknown) => { shown.push(root); } };
  const input = { value: '打到一半的话', parentElement: { querySelector: () => place }, after() {} };
  let options: any;
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop: anything() }), document: Object.assign(anything(), { createElement: element }), HTMLTextAreaElement: class {} });
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: { VoiceDraftInput,
    $: (id: string) => id === 'chat-input' ? input : anything(), windowKind: 'controls', isPet: false, uiText: (line: string) => line, // no-pet-ok: the window-kind flag the wiring imports
    AudioReadingClient: class { init() {} }, CallControls: class { advisor = null; init() {} },
    MediaInput: class { constructor(given: unknown) { options = given; } },
  } });
  await wiring.startVoiceInput();
  for (let n = 1; n <= 7; n++) wiring.receiveVoiceConversation({ type: 'draft', owner: 'controls', epoch: 'e' + n, groupId: 'g', text: '原话' + n });
  assert.equal(options.canStartVoice?.() ?? true, true, 'a call can be started with originals still kept');
  const texts = () => shown.map(root => root.kids.find((kid: any) => kid.tag === 'textarea').value);
  assert.deepEqual(texts(), [1, 2, 3, 4, 5, 6, 7].map(n => '原话' + n), 'every one is kept');
  assert.equal(input.value, '打到一半的话');
  shown[1].kids.filter((kid: any) => kid.tag === 'button')[1].onclick();
  assert.deepEqual(texts(), [1, 3, 4, 5, 6, 7].map(n => '原话' + n));
});

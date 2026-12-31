// docs/claude/2026-12-25-reply-tail.md: after a dozen messages from the control window the small window's talk bar still stood over her
// feet, because only its own box counted as "a first message was sent". The plan's words: no message sent yet in this profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallWindow } from './helpers/i259-small-window';

type Heard = (event: Record<string, unknown>) => void;
function open(t: Parameters<typeof smallWindow>[0]) {
  const heard: { chat: Heard[]; voice: Heard[] } = { chat: [], voice: [] };
  const w = smallWindow(t, { onChatStarted: (callback: Heard) => { heard.chat.push(callback); return () => {}; }, onVoiceConversation: (callback: Heard) => { heard.voice.push(callback); return () => {}; } });
  const bar = () => (w.byId('chat-input') as unknown as HTMLTextAreaElement).placeholder;
  return { bar, say: (kind: 'chat' | 'voice', event: Record<string, unknown>) => heard[kind].forEach(callback => callback(event)) };
}

test('a message from the control window ends the first-time bar; reading a line aloud again does not', t => {
  const { bar, say } = open(t);
  assert.equal(bar(), '在这里和她说话');
  say('chat', { id: 'r0', owner: 'controls', messages: [], readoutControl: true });
  assert.equal(bar(), '在这里和她说话');
  say('chat', { id: 'r1', owner: 'controls', messages: [{ role: 'user', content: '你好' }] });
  assert.equal(bar(), '和她说话…');
});

test('a line said in a call ends it too', t => {
  const { bar, say } = open(t);
  say('voice', { type: 'fault' });
  assert.equal(bar(), '在这里和她说话');
  say('voice', { type: 'row', text: '你好' });
  assert.equal(bar(), '和她说话…');
});

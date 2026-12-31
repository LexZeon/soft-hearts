// Three small ones from the walk before the new build (2026-12-30): a voice notice while she can already speak, 「需要处理」
// left on the green bar after a retry worked, and English naming a switch by a name the switch does not carry.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { testBrowser } from './helpers/test-browser';
import { smallChatPage } from './helpers/small-chat-page';
import { needsVoiceSetup } from '../src/voice/voice-setup-issue';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { t, setUiLanguage } from '../shared/foundation/ui-language';

test('the "voice needs a service" notice is only for a voice that cannot speak without one', () => {
  const config = { ...DEFAULT_TTS_CONFIG, introduced: false };
  assert.equal(needsVoiceSetup({ ...config, provider: 'instrument' }), false);
  assert.equal(needsVoiceSetup({ ...config, provider: 'system' }), false);
  assert.equal(needsVoiceSetup({ ...config, provider: 'bailian', apiKey: '', apiHost: '' }), true);
  assert.equal(needsVoiceSetup({ ...config, provider: 'fish', fishApiKey: '' }), true);
  assert.equal(needsVoiceSetup({ ...config, provider: 'fish', fishApiKey: 'k' }), false);
  const wiring = fs.readFileSync(path.join(import.meta.dirname, '../src/wiring/control-window-wiring.ts'), 'utf8');
  assert.match(wiring, /needsSetup: \(\) => needsVoiceSetup\(speakingTtsConfig\(\)\)/);
});

test('English calls the recording switch by the name written on it', () => {
  setUiLanguage('en');
  try {
    assert.match(t('上次聊的这会儿没有显示在这里（「允许记录」开着时才显示）。接着说就好。'), /"Profile recording"/);
    assert.match(t('允许记录：已开启'), /^Profile recording/);
  } finally { setUiLanguage('zh-CN'); }
  for (const folder of ['shared', 'src', 'electron'])
    for (const file of fs.readdirSync(path.join(import.meta.dirname, '..', folder), { recursive: true }) as string[])
      if (file.endsWith('.ts')) assert.doesNotMatch(fs.readFileSync(path.join(import.meta.dirname, '..', folder, file), 'utf8'), /Allow recording/, file);
});

const browser = await testBrowser();
after(async () => { await browser?.close(); });
const SETUP = `
import { ChatAvailabilityNotice } from '../src/brain/ChatAvailabilityNotice';
const w = window as any;
w.notice = () => { const root = document.createElement('section'); root.id = 'note'; root.className = 'chat-availability'; document.body.append(root);
  new ChatAvailabilityNotice(root, { get: async () => ({ state: 'ok' }) as any, changed: (callback: any) => { w.tell = callback; return () => {}; } } as any); };
`;
const open = browser ? await smallChatPage(SETUP) : null;

test('the green "chat is back" bar carries no 「需要处理」, and the next failure does again', { skip: browser ? false : 'no headless browser on this machine' }, async () => {
  const page = await open!(browser!, 500, 600);
  try {
    await page.evaluate('window.notice()');
    const label = page.locator('#note strong');
    await page.evaluate(() => (window as any).tell({ state: 'ok', recovered: { line: null } }));
    assert.equal(await label.isVisible(), false);
    await page.evaluate(() => (window as any).tell({ state: 'unavailable', kind: 'network' }));
    assert.equal(await label.isVisible(), true);
  } finally { await page.close(); }
});

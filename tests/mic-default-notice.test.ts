// The browser and every device here come from two-name-mic. No OS device or permission is requested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentUiLanguage, setUiLanguage } from '../src/foundation/ui-language';
import { conciseFailure } from '../src/settings/notice-policy';
import { DEVICES, microphone, pause } from './helpers/two-name-mic';

const reason = { 'zh-CN': '系统默认的麦克风换了，收音已停止。要用新的，请再打开一次麦克风。', en: "Your system's default microphone changed, so listening stopped. Turn the microphone back on to use the new one." };
const cases = ['listed', 'returned', 'unknown', 'name-only', 'other-id', 'missing', 'ambiguous', 'named'] as const;

for (const how of cases) for (const language of (['listed', 'returned'].includes(how) ? ['zh-CN', 'en'] as const : ['zh-CN'] as const)) {
  test('microphone stops once with a precise reason: ' + how + ' / ' + language, async () => {
    const saved = currentUiLanguage();
    const w = microphone();
    setUiLanguage(language);
    try {
      if (how === 'named') w.pick.device = 'mic-1';
      await w.start();
      await w.run(800, w.streams);
      const main = w.open().find(s => s.echo)!;
      assert.ok(main, 'microphone reached the initial working state');
      main.track.label = 'old';
      const before = w.asked.length;
      const media = navigator.mediaDevices;
      if (how === 'listed' || how === 'missing' || how === 'ambiguous') {
        const replacement = { ...DEVICES[0], groupId: 'other' };
        const list = how === 'missing' ? [DEVICES[2]] : how === 'listed' ? [replacement] : [replacement, { ...replacement, groupId: '' }];
        media.enumerateDevices = async () => list as MediaDeviceInfo[];
      } else {
        const get = media.getUserMedia;
        media.getUserMedia = async options => {
          const stream = await get(options), track = stream.getAudioTracks()[0], config = track.getSettings();
          Object.defineProperty(track, 'label', { value: how === 'name-only' ? 'renamed' : 'old' });
          track.getSettings = () => ({
            ...config, deviceId: how === 'other-id' ? 'usb' : config.deviceId,
            groupId: how === 'unknown' ? '' : how === 'name-only' ? config.groupId : 'other',
          });
          return stream;
        };
      }
      w.end(main);
      await pause(265);
      assert.deepEqual([w.open(), w.acks, w.errors.length], [[], ['ready', 'lost'], 1]);
      // The host is told too: a call that ends for this says the same cause and next step on its last line.
      assert.equal(w.whys.at(-1), how === 'listed' || how === 'returned' ? 'changed' : undefined);
      if (how === 'listed' || how === 'missing' || how === 'ambiguous') assert.equal(w.asked.length, before);
      else assert.ok(w.asked.length > before, 'did not exercise the returning track');
      if (how === 'listed' || how === 'returned') {
        assert.equal(w.errors[0], reason[language], 'original message');
        assert.equal(conciseFailure(w.errors[0]), reason[language], 'the user should still see the cause and the next step');
      } else assert.match(w.errors[0], /^麦克风已断开/, 'do not invent a default change for an uncertain or named device');
    } finally { setUiLanguage(saved); await w.done(); }
  });
}

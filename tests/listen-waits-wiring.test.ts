// The short waits of the old 「一起听」 path run on the running clock (electron/senses/listen-waits.ts; docs/claude/2026-12-25-night-holes.md):
// the computer's clock put back must not make a wait last until it catches up. The real listening part (electron/wiring/senses-listen-wiring.ts)
// runs with its imports stood in, so what it hands to the recognizer, the pause guard and the comment's deadline is what is asked here.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { audioReadingSources } from '../shared/voice/audio-reading-toggles';
import { PauseGuard, PAUSE_MAX_MS } from '../electron/senses/pause-guard';
import { ListenWaits, LISTEN_WAITS } from '../electron/senses/listen-waits';
import { anything, importStubbed } from './helpers/stubbed-wiring';

const HOUR = 3_600_000;
const clock = { run: 1_000, wall: 1_800_000_000_000 };
const heard = { suspended: [] as boolean[], options: null as any, busy: false, answer: async () => 'words' as unknown, whileAnswering: () => {} };
const readingPauses: [string, boolean][] = [];
const surface = { waitForPresentation: async () => true, isPresentationCurrent: () => true };
let part: any;

async function listening(t: TestContext): Promise<any> {
  t.mock.method(performance, 'now', () => clock.run);
  t.mock.method(Date, 'now', () => clock.wall);
  if (part) return part;
  const wiring = await importStubbed('electron/wiring/senses-listen-wiring.ts', { with: {
    PauseGuard, ListenWaits, userInputUntil: 0, audioReadingSources,
    asrTask: null, readingInputSpeech: false, // nothing else is being recognized, nobody is talking
    AudioReadingHostBroker: class { getView() {} clear() {} setPaused(source: string, paused: boolean) { readingPauses.push([source, paused]); } }, // nothing is being read
    AmbientAsrRoute: class { ready() { return true; } transcribe() { return heard.answer(); } },
    AmbientAudioRuntime: class {
      busy = false;
      constructor(options: unknown) { heard.options = options; }
      setSuspended(value: boolean) { heard.suspended.push(value); }
      currentSession() { return { owner: 7, sessionId: 's' }; }
    },
    ListenTogether: class {
      load = async () => {}; start() {}
      comments() {
        return { clear() {}, awaitingPresentation: () => ({ offer: { text: 'line' }, signal: new AbortController().signal }),
          acknowledge: async (_sender: number, id: string) => { heard.whileAnswering(); return { id, text: 'line', createdAt: 0 }; } };
      }
    },
  } });
  const needs = Object.assign(anything(), { replySpeechBusy: () => heard.busy, speechScope: () => 'here', replySurface: () => surface,
    mutate: (work: () => unknown) => work(), pending: new Map() });
  wiring.keepLookForListen(anything()); // 看's part hands these in before
  wiring.keepVoiceForListen({ busy: false, foregroundBusy: false }); // and 语音输入 its recognizer
  part = wiring.wireListen(needs);
  await part.provides.initAmbientAudio();
  return part;
}

test('after a recognition that failed the next one waits five seconds of running time, whatever the computer clock says', async t => {
  await listening(t);
  const { canDispatch, transcribe } = heard.options;
  assert.equal(canDispatch(), true);
  heard.answer = async () => { throw Error('no'); };
  await assert.rejects(transcribe({}, new ArrayBuffer(0), new AbortController().signal));
  clock.run += LISTEN_WAITS.afterFailureMs - 1; clock.wall += LISTEN_WAITS.afterFailureMs - 1;
  assert.equal(canDispatch(), false);
  clock.run += 1; clock.wall -= HOUR;
  assert.equal(canDispatch(), true, 'the clock was put back an hour');
  heard.answer = async () => 'words';
  await transcribe({}, new ArrayBuffer(0), new AbortController().signal);
  clock.run += LISTEN_WAITS.betweenMs - 1;
  assert.equal(canDispatch(), false);
  clock.run += 1; clock.wall -= HOUR;
  assert.equal(canDispatch(), true);
  // A cancelled one holds nothing back beyond the usual pace; a sleep (the wall clock alone went on) counts.
  heard.answer = async () => { throw Error('cancelled'); };
  const gone = new AbortController(); gone.abort();
  await assert.rejects(transcribe({}, new ArrayBuffer(0), gone.signal));
  clock.wall += LISTEN_WAITS.betweenMs;
  assert.equal(canDispatch(), true);
});

test('her comment is let go after twenty seconds of running time, also with the computer clock put back meanwhile', async t => {
  const listen = await listening(t);
  let acknowledge!: (sender: number, id: string) => Promise<unknown>;
  listen.register({ host() {}, scopedHost(name: string, handler: typeof acknowledge) { if (name === 'acknowledgeAmbientComment') acknowledge = handler; } });
  heard.whileAnswering = () => { clock.run += 1_000; clock.wall -= HOUR; };
  assert.ok(await acknowledge(7, 'a'), 'in time: it is shown');
  heard.whileAnswering = () => { clock.run += LISTEN_WAITS.commentMs + 1; clock.wall -= HOUR; };
  assert.equal(await acknowledge(7, 'b'), null, 'too late, whatever the clock says');
});

test('a pause that outlasts speaking is let go after its ten minutes even if the computer clock was put back', async t => {
  const listen = await listening(t);
  heard.busy = true; heard.suspended.length = 0;
  listen.provides.suspendAmbientSpeech();
  clock.run += PAUSE_MAX_MS; clock.wall -= HOUR;
  listen.provides.suspendAmbientSpeech();
  assert.deepEqual(heard.suspended, [true, false]);
  heard.busy = false;
});

test('the same for 「读取音频」: both of its sources are let go after ten minutes of running time', async t => {
  const listen = await listening(t);
  heard.busy = false; listen.provides.suspendAmbientSpeech(); // whatever was on before is over
  assert.deepEqual(listen.provides.readingPaused, { 'system-audio': false, microphone: false });
  heard.busy = true; readingPauses.length = 0;
  listen.provides.suspendAmbientSpeech();
  clock.run += PAUSE_MAX_MS; clock.wall -= HOUR;
  listen.provides.suspendAmbientSpeech();
  assert.deepEqual(readingPauses, [['system-audio', true], ['microphone', true], ['system-audio', false], ['microphone', false]]);
  heard.busy = false;
});

// Synthetic speaker spill. No devices, recognition engine, playback or stored samples.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, RATE, mic, wavSeconds } from './helpers/call-mic';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { hearClip, markClip, type HearClipNeeds } from '../electron/voice/voice-clip';
import type { VoiceAppCapture } from '../electron/voice/voice-chat-host-ports';

const cases = ['silence', 'steady', 'slow', 'restart', 'burst', 'tail', 'control'] as const;
type Scene = typeof cases[number];
const lines = ['今天的天气很好', '窗外的小树在摇'];

// A voiced harmonic source with syllabic modulation, two delayed paths and a deliberately
// changing residual gain. Units are seconds and approximate RMS. No live AEC is modelled.
function source(t: number, scene: Scene, end: number, resume: number): number {
  if (t < 0 || t >= end || scene === 'silence' || (t >= 1.6 && t < resume)) return 0;
  const second = t >= resume, u = second ? t - resume : t;
  const p = 2 * Math.PI * (second ? 213 : 179) * u + 1.8 * Math.sin(22 * u);
  const voice = (Math.sin(p) + 0.46 * Math.sin(2 * p) + 0.23 * Math.sin(3 * p)) * 1.25;
  const syllable = 0.76 + 0.24 * Math.sin(26 * u);
  const gain = scene === 'slow' ? Math.min(1, u / 1.15)
    : scene === 'burst' ? (u >= 1.3 && u < 1.46 ? 3 : 0.33)
    : scene === 'tail' && u > end - 0.16 ? 1.8 : 1;
  return voice * gain * syllable;
}

async function measure(scene: Scene, level: number, close: boolean, gapBlocks: number) {
  const step = CHUNK / RATE, restart = scene === 'restart' ? 25 + gapBlocks : Infinity;
  const end = 64, result = { scene, level, close, gapBlocks, sent: 0, ms: 0, asr: 0,
    marked: 0, barge: 0, held: 0, passed: 0, interrupted: 0, whileSpeaking: 0 };
  await mic(async m => {
    m.media.setCall(callKnobsFor('speakers'));
    const submit = window.desktop.submitVoicePcm.bind(window.desktop);
    let speaking = false, line = 0;
    const set = (on: boolean) => { speaking = on; m.media.setSpeaking(on); };
    // Match the currently announced line exactly, even for a late return. This is a
    // controlled recognizer assumption, not inferred content or an acoustic ASR score.
    const ports: HearClipNeeds['ports'] = {
      transcribe: async () => { result.asr++; return scene === 'control' ? '我有事情告诉你' : lines[line]!; },
      gate: {
        continuous: () => true, attentive: () => close, herVoice: () => speaking,
        herText: () => lines[line]!, herLines: () => lines.slice(0, line + 1).join('。'),
        interrupted: () => { result.interrupted++; },
      },
    };
    const needs: HearClipNeeds = {
      ports, current: () => true, left: () => undefined, tone() {},
      event(event) {
        if (event.type === 'held') {
          result.held++;
          if (!event.other) m.media.onWayHeld(event.echo === true, event.hers === true);
        }
      },
    };
    // hearClip only consumes the owner. Never construct/load real settings.
    const capture = { owner: 'controls' } as VoiceAppCapture;
    const tasks: Promise<void>[] = [];
    window.desktop.submitVoicePcm = async value => {
      const mark = markClip(ports, value.onWay);
      if (mark) result.marked++;
      if (speaking) result.whileSpeaking++;
      tasks.push(hearClip(needs, capture, value.wav, new AbortController().signal, mark)
        .then(text => { if (text) result.passed++; }));
      return submit(value);
    };
    m.feed(0, 10);
    for (let i = 0; i < end + 44; i++) {
      if (i === 0) set(true);
      if (i === 25 && scene === 'restart') set(false);
      if (i === restart) { line++; set(true); }
      if (i === end) set(false);
      const pcm = new Float32Array(CHUNK);
      for (let j = 0; j < CHUNK; j++) {
        const t = (i * CHUNK + j) / RATE;
        const direct = source(t - 0.044, scene, end * step, restart * step);
        const late = source(t - (scene === 'tail' ? 0.256 : 0.089), scene, end * step, restart * step);
        const user = scene === 'control' && t >= 1.35 && t < 2.25 ? 0.22 * Math.sin(2 * Math.PI * 313 * t) : 0;
        pcm[j] = level * (direct + 0.38 * late) + user;
      }
      m.feed(pcm);
      await m.settle();
      await Promise.all(tasks.splice(0));
    }
    await m.runTimers();
    await Promise.all(tasks);
    result.sent = m.submits.length;
    result.ms = Math.round(m.submits.reduce((s, wav) => s + wavSeconds(wav), 0) * 1000);
    result.barge = m.events.filter(type => type === 'barge-in').length;
  }, true, { listensOver: () => close });
  return result;
}

test('C863 speaker residuals through MediaInput and the host clip gate', async t => {
  const rows: Awaited<ReturnType<typeof measure>>[] = [];
  for (const scene of cases) for (const close of [false, true])
    for (const level of scene === 'silence' ? [0] : scene === 'control' ? [0.012] : [0.012, 0.035])
      for (const gap of scene === 'restart' ? [0, 2, 5] : [0]) {
        const row = await measure(scene, level, close, gap);
        rows.push(row);
        t.diagnostic('echo863 ' + JSON.stringify(row));
      }
  const negative = rows.filter(r => r.scene !== 'control');
  t.diagnostic('echo863 negatives ' + JSON.stringify({
    trials: negative.length, sentTrials: negative.filter(r => r.sent).length,
    submissions: negative.reduce((n, r) => n + r.sent, 0), recognitionCalls: negative.reduce((n, r) => n + r.asr, 0),
    passed: negative.reduce((n, r) => n + r.passed, 0), interruptions: negative.reduce((n, r) => n + r.interrupted, 0),
  }));
  assert.deepEqual(rows.filter(r => r.asr !== r.sent || r.held + r.passed !== r.asr), []);
  assert.deepEqual(rows.filter(r => r.scene === 'control' && !(r.asr && r.passed && r.interrupted)), []);
  assert.deepEqual(negative.filter(r => r.scene === 'silence' && (r.sent || r.barge)), []);
  // A suspect clip may go for a text check. Never equate that, or a duck, with a stop.
  assert.deepEqual(negative.filter(r => r.interrupted || r.passed), []);
});

// The speaker stays on throughout both bursts.
// Input is a residual at the mic, not the dry playback. Delay between the two paths is 11 ms.
test('C863 sparse strong speaker returns, including explicit non-speech', async t => {
  const failures: string[] = [], sentCases: string[] = [];
  const ms = CHUNK / RATE * 1000;
  for (const [a, gap, b] of [[2, 3, 2], [2, 8, 2], [1, 4, 2], [2, 10, 2]] as const)
    for (const close of [false, true]) for (const vad of ['absent', 'reject', 'voiced'] as const) {
      const row = { burstMs: [a * ms, b * ms], gapMs: gap * ms, close, vad, probes: 0, loudProbes: 0,
        sent: 0, marked: 0, duckRequests: 0, fakeAsr: 0, held: 0, passed: 0, interrupted: 0 };
      const start = 24, second = start + a + gap;
      await mic(async m => {
        m.media.setCall(callKnobsFor('speakers'));
        const submit = window.desktop.submitVoicePcm.bind(window.desktop);
        let speaking = false;
        const needs: HearClipNeeds = {
          ports: {
            transcribe: async () => { row.fakeAsr++; return lines[0]!; },
            gate: { continuous: () => true, attentive: () => close, herVoice: () => speaking,
              herText: () => lines[0]!, herLines: () => lines[0]!, interrupted: () => { row.interrupted++; } },
          },
          current: () => true, left: () => undefined, tone() {},
          event(e) {
            if (e.type === 'held') {
              row.held++;
              if (!e.other) m.media.onWayHeld(e.echo === true, e.hers === true);
            }
          },
        };
        const jobs: Promise<void>[] = [];
        window.desktop.submitVoicePcm = async value => {
          const mark = markClip(needs.ports, value.onWay);
          if (mark) row.marked++;
          jobs.push(hearClip(needs, { owner: 'controls' } as VoiceAppCapture, value.wav, new AbortController().signal, mark)
            .then(words => { if (words) row.passed++; }));
          return submit(value);
        };
        const carrier = (s: number) => source(s, 'steady', 10, 0);
        for (let i = -10; i < 120; i++) {
          if (i === 0 || i === 76) { speaking = i === 0; m.media.setSpeaking(speaking); }
          const strong = (i >= start && i < start + a) || (i >= second && i < second + b);
          const pcm = new Float32Array(CHUNK);
          if (speaking) for (let j = 0; j < CHUNK; j++) {
            const s = (i * CHUNK + j) / RATE;
            pcm[j] = (strong ? 0.16 : 0.003) * (carrier(s) + 0.22 * carrier(s - 0.011));
          }
          m.feed(pcm);
          await m.settle();
          await Promise.all(jobs.splice(0));
        }
        await m.runTimers();
        await Promise.all(jobs);
        row.sent = m.submits.length;
        row.duckRequests = m.events.filter(e => e === 'barge-in').length;
      }, true, { listensOver: () => close, ...(vad === 'absent' ? {} : { callVad: {
        ready: true, start() {}, stop() {},
        probe: async (pcm: Float32Array) => {
          row.probes++;
          const loud = pcm.some(x => Math.abs(x) > 0.04);
          if (loud) row.loudProbes++;
          return Array<number>(2).fill(vad === 'voiced' && loud ? 0.99 : 0.001);
        },
      } }) });
      const detail = JSON.stringify(row);
      t.diagnostic('sparse863 ' + detail);
      if (row.sent) sentCases.push(detail);
      if (row.sent !== row.fakeAsr || row.held + row.passed !== row.fakeAsr || row.interrupted || row.passed
        || (vad !== 'absent' && row.loudProbes !== a+b) || (vad === 'reject' && (row.sent || row.duckRequests))) failures.push(detail);
    }
  t.diagnostic('sparse863 submitted trials ' + sentCases.length + '/24');
  assert.deepEqual(failures, [], 'gate verdict, probe coverage or explicit VAD rejection');
  // Baseline sends four 192 ms cases to recognition. Do not add other delays.
  assert.ok(sentCases.length <= 4 && sentCases.every(s => JSON.parse(s).gapMs === 192), 'no increase over baseline');
});

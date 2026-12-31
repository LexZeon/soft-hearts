// 2026-12-26: random events over the real UnboundTyping + UnboundSayAcks + spokenToStage + hearClip + BoxLine, with an independent ledger:
// every sentence you said arrives once (at one of them, or back in the small window) unless you let it go yourself. Fixed seeds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setHandedLineGate, sayToStage, turnOwnerFor } from '../electron/brain/handed-line-gate';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { UnboundTyping } from '../electron/unbound/typing';
import { spokenToStage } from '../electron/voice/spoken-to-stage';
import { hearClip } from '../electron/voice/voice-clip';
import { BoxLine } from '../src/unbound/input-line';

const tick = () => new Promise<void>(r => setImmediate(r));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };

async function run(seed: number, steps: number, opts: Record<string, boolean>) {
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  let now = 0; const timers: { at: number; run(): void; dead?: boolean }[] = [];
  const setTimer = (run: () => void, ms: number) => { const t = { at: now + ms, run }; timers.push(t); return t; };
  const clearTimer = (t: any) => { t.dead = true; };
  const advance = async (ms: number) => { const end = now + ms; for (;;) { const due = timers.filter(t => !t.dead && t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; now = due.at; due.dead = true; due.run(); await flush(); } now = end; await flush(); };

  let state: 'unbound' | 'normal' = 'unbound', present = ['B', 'C'].filter(() => true), addressed: string | null = null;
  let voiceOn = true, replying = false, captureId = 0;
  const log: string[] = [];
  const sent = new Map<string, string[]>(), home = new Map<string, number>(), let_go = new Set<string>(), intended = new Map<string, string>();
  const wire: { line: number; text: string }[] = [];
  // the box: page state as src/unbound/input.ts keeps it
  let field = '', open = false, boxLine = new BoxLine(), boxTo: string | null = null;
  const tokens = (t: string) => t.match(/#\d+;/g) ?? [];
  const acks = new UnboundSayAcks({ now: () => now, setTimer, clearTimer, journal: () => {}, addressee: () => addressed, } as never);
  let typing!: UnboundTyping;
  typing = new UnboundTyping({ touch: () => true, state: () => state, window: () => ({ x: 0, y: 0, width: 800, height: 600 }), askHead: async () => null, said: () => {}, clock: () => now, acks, ackWaitMs: 50,
    addressee: { get: () => addressed, set: (id: string | null) => { if (id === null || present.includes(id)) addressed = id; } },
    shortcut: { register: () => true, unregister: () => {} },
    input: { open: (_r: unknown, _p: unknown, refill?: any) => { open = true; boxTo = addressed; field = boxLine.opened(field, refill, addressed ?? 'A'); }, close: () => { open = false; }, destroy: () => { open = false; field = ''; boxLine = new BoxLine(); } },
    say: (text: string, tag: any) => { if (tag) { acks.own(tag.line, addressed); wire.push({ line: tag.line, text }); } return 'sent'; } } as never);
  setHandedLineGate(Object.assign(acks, { speak: (t: string, to: string, h: () => void) => { void typing.spoken(t, to, h); } }) as never);
  const toStage = spokenToStage({ forName: () => false, addressee: () => turnOwnerFor(undefined), quiet: () => {}, replying: () => replying, say: sayToStage, wait: ms => new Promise(r => setTimer(r as never, ms)) });
  let n = 0;
  const pendingClips: (() => Promise<void>)[] = [];
  let sending = false; const byHand = new Set<string>(); const press = async () => { if (sending || !open || !field.trim()) return; sending = true; for (const t of tokens(field)) byHand.add(t); const text = field, at = boxLine.handed(text); const p = typing.submit(text, () => false); void p.then(res => { sending = false; boxLine.settled(); if (boxLine.opens !== at) return; if (res.ok || (!res.hint)) { field = ''; return; } boxLine.dropped(); }); };
  for (let step = 0; step < steps; step++) {
    const k = Math.floor(rnd() * 16);
    if (k === 0 && state === 'unbound') { const who = [null, ...present][Math.floor(rnd() * (present.length + 1))]; addressed = who; log.push('click ' + who); typing.click({ part: 'head', side: null, head: null } as never); }
    else if (k === 1) { if (present.length && rnd() < .5) { const g = present[Math.floor(rnd() * present.length)]; present = present.filter(x => x !== g); if (addressed === g) addressed = null; log.push('leave ' + g); } else { for (const g of ['B', 'C']) if (!present.includes(g)) { present.push(g); log.push('back ' + g); break; } } }
    else if (k === 2 && opts.exit && rnd() < .4) { if (state === 'unbound') { state = 'normal'; present = []; addressed = null; typing.modeChanged('normal'); log.push('exit'); } else { state = 'unbound'; present = ['B', 'C']; typing.modeChanged('unbound'); log.push('enter'); } }
    else if (k === 3 && open && opts.esc && rnd() < .5) { for (const t of tokens(field)) let_go.add(t); boxLine.letGo(); field = ''; typing.cancel(); log.push('esc'); }
    else if (k === 4 && opts.voiceoff && rnd() < .3) { voiceOn = !voiceOn; if (voiceOn) captureId++; log.push('voice ' + voiceOn); }
    else if (k === 5 || k === 6) { if (voiceOn) { const id = `#${++n};`, mine = captureId, stage = toStage('controls'); const meant = state === 'unbound' ? addressed ?? 'A' : 'A'; intended.set(id, meant); log.push(`say ${id} to ${meant}`);
        pendingClips.push(async () => { const current = () => voiceOn && captureId === mine; const res = await hearClip({ ports: { transcribe: async () => id + 'w' } as never, stage, current, left: () => undefined, tone: () => {},
          event: (e: any) => { if (e.type === 'draft') for (const t of tokens(e.text)) { home.set(t, (home.get(t) ?? 0) + 1); log.push('home ' + t); } } }, {} as never, new ArrayBuffer(0), new AbortController().signal);
          if (!current()) { let_go.add(id); log.push('discard ' + id); } else if (res) { sent.set(id, ['A']); log.push('A got ' + id); } }); } }
    else if (k === 7 || k === 8) { const c = pendingClips.shift(); if (c) await c(); }
    else if (k === 9) replying = !replying;
    else if (k === 10 || k === 11) { const w = wire.shift(); if (w) { if (!acks.open(w.line)) { log.push('refused ' + w.text); } else if (opts.drops && rnd() < .3) { log.push('drop ' + w.text); acks.ack({ line: w.line, result: 'dropped', why: 'busy' }); } else { const who = acks.ownerOf(w.line) ?? 'A'; for (const t of tokens(w.text)) sent.set(t, [...(sent.get(t) ?? []), who]); log.push(`${who} got ${w.text}`); acks.sent(w.line); } } }
    else if (k === 12) { log.push('enterkey ' + field); await press(); }
    else if (k === 13 && opts.blur) { if (open) { open = false; log.push('blur'); } }
    else await advance(100 + Math.floor(rnd() * 400));
    await flush();
  }
  // drain
  replying = false;
  for (let i = 0; i < 20; i++) { let c; while ((c = pendingClips.shift())) await c(); let w; while ((w = wire.shift())) if (acks.open(w.line)) { const who = acks.ownerOf(w.line) ?? 'A'; for (const t of tokens(w.text)) sent.set(t, [...(sent.get(t) ?? []), who]); log.push(`${who} got ${w.text}`); acks.sent(w.line); } await advance(200000); }
  if (state === 'unbound') { state = 'normal'; typing.modeChanged('normal'); log.push('final exit'); await advance(200000); }
  const bad: string[] = [];
  for (const [id, meant] of intended) {
    const got = sent.get(id) ?? [], h = home.get(id) ?? 0, total = got.length + h;
    if (total === 0 && !let_go.has(id)) bad.push(`${id} LOST${byHand.has(id) ? '-HAND' : ''} (meant ${meant})`);
    else if (total > 1) bad.push(`${id} TWICE sent=${got} home=${h}`);
  }
  setHandedLineGate(null);
  return { bad, log, count: intended.size };
}

const EVERYTHING = { drops: true, exit: true, voiceoff: true, esc: true, blur: true };
for (const [name, opts] of Object.entries<Record<string, boolean>>({ calm: {}, 'dropped sends': { drops: true }, 'leaving the full screen': { exit: true }, everything: EVERYTHING })) {
  test(`nothing you said is lost or said twice: ${name}`, async () => {
    let sentences = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const result = await run(seed, 250, opts); sentences += result.count;
      assert.deepEqual(result.bad, [], `seed ${seed}\n${result.log.join('\n')}`);
    }
    assert.ok(sentences > 2000, 'it did say something');
  });
}

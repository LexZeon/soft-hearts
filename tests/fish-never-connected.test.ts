// The line between "never left" and "may have arrived" is whether the connection was ever made, not the error's code
// (docs/claude/2026-12-24-review-c628-money.md, DeepSeek c628 finding 5). A failed TLS handshake used to be counted, twice with the retry;
// the very same codes after the words have left must stay counted. Real fetch against local TLS stand-ins; no real key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { neverSent } from '../electron/voice/fish-billing';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { fishVoiceSynthesizer } from '../electron/voice/fish-retry';
import { synthesizeFishSpeech, TtsError, validateTtsConfig } from '../electron/voice/tts';
import { throwawayCertificate } from './helpers/throwaway-certificate';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // this test process only: the stand-ins' certificate is made on the spot
const secret = throwawayCertificate();
type After = { after(run: () => unknown): void };

async function listen(t: After, connection: (socket: Socket) => void): Promise<number> {
  const sockets = new Set<Socket>();
  const server: Server = createServer(socket => { sockets.add(socket); socket.on('error', () => {}); connection(socket); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  return (server.address() as AddressInfo).port;
}
/** A TLS service that does `then` once it has the whole request (its words included). */
const service = (t: After, then: (tls: TLSSocket, raw: Socket) => void, arrived: { requests: number }) => listen(t, raw => {
  const tls = new TLSSocket(raw, { isServer: true, ...secret });
  let got = Buffer.alloc(0), done = false;
  tls.on('error', () => {});
  tls.on('data', data => { got = Buffer.concat([got, data]); if (!done && got.includes('嗯')) { done = true; arrived.requests++; then(tls, raw); } });
});
/** Between the two: the service's first flight is rewritten on its way back. */
const tampered = (t: After, port: number, rewrite: (firstFlight: Buffer) => Buffer) => listen(t, socket => {
  const up = connect(port, '127.0.0.1');
  up.on('error', () => {});
  t.after(() => up.destroy());
  let first = true;
  socket.pipe(up);
  up.on('data', data => { socket.write(first ? rewrite(data) : data); first = false; });
});

async function spend(t: After, port: number) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fish-unconnected-'));
  const budget = new FishBudget({ directory: () => directory, now: () => new Date('2026-12-24T10:00:00') });
  t.after(async () => { await budget.flush(); await rm(directory, { recursive: true, force: true }); });
  const causes: unknown[] = [];
  let sentence = 0; // the bytes one request bills
  const synth = fishVoiceSynthesizer(budget, (c, text, signal, emit, options) => synthesizeFishSpeech(c, text, signal, emit, options, {
    fetch: (async (_: unknown, init?: RequestInit) => {
      sentence = Buffer.byteLength((JSON.parse(String(init?.body)) as { text: string }).text);
      try { return await fetch(`https://127.0.0.1:${port}/`, init); }
      catch (error) { causes.push((error as { cause?: unknown }).cause); throw error; }
    }) as typeof fetch,
    timeoutMs: 1_500,
  }), { wait: async () => true });
  const error = await synth(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key' }), '嗯，我在。', new AbortController().signal, () => {})
    .then(() => null, (e: unknown) => e as TtsError);
  const codes = causes.map(cause => (cause as { code?: string } | undefined)?.code);
  return { error, codes, sentence, bytes: budget.view().bytes, spent: budget.view().spentMicroUsd };
}

const plaintext = Buffer.from('HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n');
/** The first record of the flight (ServerHello) as the service wrote it, then what `after` makes of the rest. */
const afterHello = (after: (rest: Buffer) => Buffer) => (flight: Buffer) => {
  const end = 5 + flight.readUInt16BE(3);
  return Buffer.concat([flight.subarray(0, end), after(flight.subarray(end))]);
};

const HANDSHAKE: [string, (t: After, arrived: { requests: number }) => Promise<number>, RegExp][] = [
  ['plain text answers the hello', t => listen(t, s => s.once('data', () => s.end(plaintext))), /^ERR_SSL_/u],
  ['the hello is refused with an alert', t => listen(t, s => s.once('data', () => s.end(Buffer.from([21, 3, 3, 0, 2, 2, 40])))), /^ERR_SSL_/u],
  ['the connection is reset on the hello', t => listen(t, s => s.once('data', () => s.resetAndDestroy())), /^ECONNRESET$/u],
  ['a record spoils in the middle of the handshake', async (t, arrived) => tampered(t, await service(t, () => {}, arrived),
    afterHello(rest => { const copy = Buffer.from(rest); copy[copy.length - 1] ^= 1; return copy; })), /^ERR_SSL_/u],
  ['plain text cuts into the handshake', async (t, arrived) => tampered(t, await service(t, () => {}, arrived), afterHello(() => plaintext)), /^ERR_SSL_/u],
];
for (const [name, start, code] of HANDSHAKE)
  test(`${name}: nothing left, nothing counted, after the retry too`, async t => {
    const arrived = { requests: 0 };
    const out = await spend(t, await start(t, arrived));
    assert.equal(out.error?.failure, 'network');
    assert.equal(out.codes.length, 2, 'still tried once more');
    for (const got of out.codes) assert.match(String(got), code);
    assert.equal(arrived.requests, 0);
    assert.deepEqual([out.bytes, out.spent], [0, 0]);
  });

const HALF = 'HTTP/1.1 200 OK\r\nContent-Type: audio/pcm\r\nContent-Length: 100\r\n\r\nab';
const SPOILED = Buffer.concat([Buffer.from([23, 3, 3, 0, 48]), Buffer.alloc(48, 7)]);
const SENT: [string, (tls: TLSSocket, raw: Socket) => void][] = [
  ['the answer is reset', (_, raw) => raw.resetAndDestroy()],
  ['the connection just closes', (_, raw) => raw.destroy()],
  ['a spoiled record comes instead of the answer', (_, raw) => { raw.write(SPOILED); }],
  ['the answer is cut off half way', (tls, raw) => { tls.write(HALF); setTimeout(() => raw.resetAndDestroy(), 50); }],
];
for (const [name, then] of SENT)
  test(`the request arrived, then ${name}: counted`, async t => {
    const arrived = { requests: 0 };
    const out = await spend(t, await service(t, then, arrived));
    assert.ok(out.error);
    assert.ok(arrived.requests >= 1);
    assert.ok(out.bytes > 0);
    assert.equal(out.bytes, arrived.requests * out.sentence, 'each request that arrived is counted');
  });

test('the codes of a spoiled connection are not taken as "never sent" when no connection attempt told them', () => {
  for (const code of ['ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC', 'ERR_SSL_BAD_RECORD_TYPE', 'ERR_SSL_WRONG_VERSION_NUMBER', 'ECONNRESET'])
    assert.equal(neverSent(new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) })), false, code);
});

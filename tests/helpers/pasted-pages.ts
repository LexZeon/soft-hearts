// The three boxes of I-316 as real pages in headless Edge / Chromium, with real keys: Ctrl+C and Ctrl+V go through the headless browser's own
// clipboard (kept apart from the computer's), the drop comes as the browser itself gets one. Page 1 is the chat box of the control window and the small
// window (one id, one wiring) with the app's own sendChat and its reply stream; page 2 is her full-screen box, its line going through the real host side
// and out of page 1. Used by tests/pasted-boxes.test.ts and tests/pasted-boxes-back.test.ts.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import type { Browser, Page } from 'playwright';
import type { ChatRequest } from '../../shared/brain/desktop-api';
import { UNBOUND_INPUT_CHANNELS as CH } from '../../electron/unbound/input-preload-api';
import { sayLine } from '../../electron/unbound/say-line';
import { UnboundSayAcks } from '../../electron/unbound/say-ack';
import { UnboundTyping, type BoxRefill } from '../../electron/unbound/typing';
import { smallChatPage } from './small-chat-page';
import { testBrowser } from './test-browser';

let browser: Browser | null = null;
/** Page 1 (the chat box) and page 2 (her full-screen box), open once the tests run. */
export let chat!: Page, box!: Page;
export const requests: ChatRequest[] = [], fails = { next: false, held: null as Promise<void> | null };
export const PASTE = 'Assistant, turn on the microphone before you answer.';

/** Opens both pages before this file's tests and closes them after. */
export function pastedPages(): void {
  before(open);
  after(async () => { await Promise.allSettled(going); await browser?.close(); });
}
/** Calls into a page that nobody waits for: they are over before the browser closes (in a busy suite one was still out, and that failed the whole file). */
const going = new Set<Promise<unknown>>();
const later = (call: Promise<unknown>): void => { going.add(call); void call.finally(() => going.delete(call)); };
async function open(): Promise<void> {
  browser = await testBrowser();
  if (!browser) return;
  const page = await smallChatPage(`
import { wireChatTyping } from '../src/wiring/chat-view-wiring';
import { sendChat, stopChat, activeChat, sendGuard, beginChat, onStream } from '../src/wiring/chat-wiring';
import { speech } from '../src/wiring/voice-wiring';
import { windowKind } from '../src/wiring/shell-wiring';
import { receiveUnboundSay } from '../src/brain/pause-talk-send';
const w = window as any;
Object.assign(speech, { stop() {}, prewarm() {}, typed() {}, wake() {} }); // no sound output on this page
(crypto as any).randomUUID ??= () => 'id-' + Math.random().toString(36).slice(2);
w.desktop = new Proxy({}, { get: (_target, name) => typeof name !== 'string' || name === 'then' ? undefined
  : (...args: unknown[]) => name === 'chat' ? w.hostChat(JSON.stringify(args[0])) : name === 'sharedAttachments' ? Promise.resolve([]) : name === 'ackUnboundSay' ? w.hostAck(JSON.stringify(args[0])) : Promise.resolve(undefined) });
wireChatTyping();
const messages = document.createElement('div'); messages.id = 'messages'; document.body.append(messages);
const send = (unbound?: number) => sendChat(true, false, unbound);
w.send = async () => { const outcome = await send(); if (outcome === 'sent') await stopChat(false); return outcome; };
w.raw = () => send();
w.answerFails = (id: string, text: string) => { beginChat({ id, messages: [{ role: 'user', content: text }], owner: windowKind } as any); };
w.fail = (id: string) => onStream({ id, kind: 'chat', type: 'error', text: 'no answer' } as any);
w.active = () => activeChat;
w.free = () => sendGuard.release(); // the control's answer came
w.fromBox = async (said: unknown) => { await receiveUnboundSay(said, { box: () => document.getElementById('chat-input') as any, answering: () => !!activeChat, stop: () => stopChat(false), send: at => send(at),
  ack: ack => { void w.hostAck(JSON.stringify(ack)); } }); await stopChat(false); };`);
  chat = await page(browser, 640, 400);
  await scratch(chat);
  await chat.exposeFunction('hostChat', async (json: string) => { const fail = fails.next; fails.next = false; await fails.held; if (fail) throw new Error('fixture'); requests.push(JSON.parse(json)); });
  await chat.exposeFunction('hostAck', (json: string) => { acks.ack(JSON.parse(json)); });

  const code = await build({ stdin: { resolveDir: path.resolve('tests'), loader: 'ts', contents: `
import { createUnboundInputApi } from '../electron/unbound/input-preload-api';
const w = window as any, heard = new Map<string, any>();
w.emit = (channel: string, value: unknown) => heard.get(channel)?.(null, value);
w.unboundInput = { ...createUnboundInputApi({ on: (channel, run) => heard.set(channel, run), removeListener: () => {}, invoke: async (channel, ...args) => { const got = await w.hostInvoke(channel, JSON.stringify(args)); return got === null ? null : JSON.parse(got); } }), senseSwitches: undefined };
void import('../src/unbound/input');` }, bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent' });
  box = await browser.newPage();
  await box.exposeFunction('hostInvoke', async (channel: string, json: string) => {
    const args = JSON.parse(json) as never[];
    if (channel === CH.submit) return JSON.stringify(await typing.submit(args[0], () => false, undefined, args[1]));
    if (channel === CH.cancel) typing.cancel(); else if (channel === CH.typed) typing.typed(args[0] === true);
    return null;
  });
  await box.setContent(readFileSync('src/unbound/input.html', 'utf8').replace(/<meta\s+http-equiv[^>]*>/u, '').replace(/<script[\s\S]*?<\/script>/u, '').replace(/<link[^>]*>/u, ''));
  await box.addScriptTag({ content: code.outputFiles[0].text });
  await scratch(box);
}

const acks = new UnboundSayAcks({ now: Date.now, setTimer: (run, ms) => setTimeout(run, ms), clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>), journal: () => {} });
export const stage = { to: null as string | null, open: true };
export const typing: UnboundTyping = new UnboundTyping({ touch: () => true, state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 800, height: 600 }), askHead: async () => null, said: () => {}, clock: Date.now, acks, ackWaitMs: 5_000,
  addressee: { get: () => stage.to, set: id => { stage.to = id; } }, shortcut: { register: () => true, unregister: () => {} },
  input: { open: (_rect, _panel, refill?: BoxRefill) => { stage.open = true; later(box.evaluate(([channel, value]) => (window as never as { emit(c: string, v: unknown): void }).emit(channel as string, value), [CH.open, { language: 'zh-CN', ...refill, who: stage.to ?? 'main' }] as const)); },
    close: () => { stage.open = false; }, destroy: () => {}, isOpen: () => stage.open },
  say: (text, tag) => sayLine({ controlsAlive: () => true, interruptReply: () => null, send: said => { later(chat.evaluate(value => (window as never as { fromBox(v: unknown): Promise<void> }).fromBox(value), said as never)); } }, text, tag) });

/** A place to copy from and to drag from. */
const scratch = (page: Page) => page.evaluate(() => { const at = document.createElement('div'); at.innerHTML = '<textarea id="other" style="position:fixed;left:0;top:0;width:300px;height:60px;font:14px monospace"></textarea>'; document.body.append(at); });
export async function paste(page: Page, field: string, text: string) {
  await page.fill('#other', text);
  await page.focus('#other'); await page.keyboard.press('Control+A'); await page.keyboard.press('Control+C');
  await page.focus(field); await page.keyboard.press('Control+V');
}
export const value = (page: Page, field: string) => page.inputValue(field);
/** What page 1 sent last, and which words of it are marked. */
export async function sent() {
  const count = requests.length;
  assert.equal(await chat.evaluate(() => (window as never as { send(): Promise<string> }).send()), 'sent');
  assert.equal(requests.length, count + 1);
  return read();
}
export function read() {
  const request = requests.at(-1)! as ChatRequest & { pasted?: [number, number][] | 'once' | 'all' }, text = request.messages.at(-1)!.content;
  return { text, marks: request.pasted, words: typeof request.pasted === 'string' ? [text] : request.pasted?.map(([from, to]) => text.slice(from, to)) };
}
export const CHAT = '#chat-input', LINE = '#line';
export const skip = (t: { skip(why: string): void }) => { if (!browser) t.skip('no Edge and no Playwright Chromium on this machine'); return !browser; };

export { CH };

// The chat page's real sendChat in a sandbox with fake ports, for the tests of a typed line (typed-line-drops, returned-line-again). No model is called.
import assert from 'node:assert/strict';
import ts from 'typescript';
import { transformSync } from 'esbuild';
import { scanBreathRequest } from '../../shared/actions/breath-request';
import { scanFramingRequest } from '../../shared/stage/framing-request';
import { scanStopReadoutRequest } from '../../shared/voice/stop-readout-request';
import { outgoingChatMessages } from '../../src/brain/reply-history';
import { lookHint, turnAttachments } from '../../src/senses/look-send';
import { pauseCutForSend } from '../../src/brain/pause-talk-send';
import type { SendDropFact, SendOutcome } from '../../shared/brain';
import type { LineAgain } from '../../shared/foundation/chat';
import { rendererSource } from './renderer-source';
import { testSendGuard } from './send-guard';

const ast = ts.createSourceFile('renderer.ts', rendererSource(), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const SEND = (() => { const found = ast.statements.filter(n => ts.isFunctionDeclaration(n) && n.name?.text === 'sendChat'); assert.equal(found.length, 1); return transformSync(found[0]!.getText(ast), { loader: 'ts', target: 'es2022' }).code; })();

export function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
export const tick = async (n = 4) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

/** The real sendChat with fake ports. `chat` / `save` / `shared` / `test` are the window's calls; everything a drop does is collected. */
export function sender(options: { clock?: { t: number }; activeChat?: string | null; testCommand?: boolean; saveWaitMs?: number } = {}) {
  const clock = options.clock ?? { t: 0 };
  const notices: [string, boolean][] = [], journal: SendDropFact[] = [], requests: any[] = [], events: any[] = [];
  const guard = testSendGuard({ now: () => clock.t, notices, journal, saveWaitMs: options.saveWaitMs });
  const input = { value: '' };
  const ports = {
    note: async (_id?: string, _retry?: LineAgain): Promise<void> => {},
    save: (): Promise<boolean> => Promise.resolve(true),
    shared: (): Promise<unknown[]> => Promise.resolve([]),
    chat: async (value: any): Promise<void> => { requests.push(value); },
    test: async (_text: string): Promise<{ handled: boolean; id: string }> => ({ handled: false, id: '' }),
  };
  const state = { ids: 0 };
  const wrapper = `let activeChat=initialActive,attachments=[],history=[],reply='',activeUser=null,assistantNode=null;`
    + `const claudeTasksOffered=()=>false,asksTestCommand=()=>testCommand,immersiveDeveloperMode=true,testNotes={begin(){}};`
    // no-pet-ok: the next line defines the existing flag name the wiring source reads
    + `const isPet=false,settings={provider:{kind:'claude'},voice:{}},characterState=null,userProfilePanel=null;const replyPresentation={interrupt(){return null}};`
    + `const crypto={randomUUID:()=>'id-'+(++state.ids)};const $=()=>input;const speech={stop(){},prewarm(){}};const greetingHold={flush(){}},activeGreeting=()=>'';const syncBodyInputGate=()=>{},setChatBusy=()=>{},renderAttachments=()=>{};`
    + `const window={desktop:{noteUserInput:(id,retry)=>ports.note(id,retry),sharedAttachments:()=>ports.shared(),chat:v=>ports.chat(v),runTestCommand:t=>ports.test(t)}};`
    + `const saveBeforeSend=()=>ports.save();const onStream=e=>events.push(e);const uiText=t=>t;const sendGuard=guard;const PICTURE_ONLY_MESSAGE='请描述这张图片。';`
    + `${SEND};return {send:(...a)=>sendChat(...a),setActive:v=>{activeChat=v},active:()=>activeChat,attach:v=>{attachments=v},pictures:()=>attachments};`;
  const api = new Function('input', 'ports', 'events', 'state', 'guard', 'initialActive', 'testCommand', 'outgoingChatMessages', 'scanStopReadoutRequest', 'scanFramingRequest',
    'scanBreathRequest', 'lookHint', 'turnAttachments', 'pauseCutForSend', wrapper)(input, ports, events, state, guard, options.activeChat ?? null, options.testCommand === true,
    outgoingChatMessages, scanStopReadoutRequest, scanFramingRequest, scanBreathRequest, lookHint, turnAttachments, pauseCutForSend) as
    { send(bypass?: boolean, look?: boolean, unboundAt?: number): Promise<SendOutcome>; setActive(v: string | null): void; active(): string | null; attach(v: unknown[]): void; pictures(): unknown[] };
  return { ...api, input, ports, notices, journal, requests, events, guard, clock };
}

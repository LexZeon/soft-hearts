import * as uiCopy from '../src/foundation/ui-language';
const { uiText, uiHtml, uiMarkup, uiTemplate } = uiCopy;
import test from 'node:test';
import {conciseFailure} from '../src/settings/notice-policy';
import { WindowVisibilityTracker } from '../src/stage/window-visibility';
import { replyMayRun } from '../shared/foundation/step-away';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { transformSync } from 'esbuild';
import type { ChatMessage, StreamEvent } from '../shared/contracts';
import type { VoiceConversationEvent } from '../shared/voice/voice-conversation';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { ReplyPresentationState } from '../src/brain/reply-presentation';
import * as replyReveal from '../src/wiring/reply-reveal-wiring';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';
import { formatReplySegments } from '../src/brain/reply-segments';
import { appendReplyHistory, appendVoiceReply, trimReplyHistory } from '../src/brain/reply-history';
import { buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { validateChatRequest } from '../electron/settings/validation';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';

import { PetUI } from '../src/stage/PetUI';
import { ReplyReader } from '../src/brain/ReplyReader';
import { ReplySpeechState } from '../src/voice/reply-speech';
import { VoiceDraftInput } from '../src/voice/VoiceDraftInput';
import { CompletedReplySpeechQueue } from '../src/voice/completed-reply-speech-queue';
import { splitReplySegments } from '../shared/voice/reply-segments';
import { rendererSource as readRendererSource } from './helpers/renderer-source'; // overhaul step 5: src/main.ts and src/wiring/*.ts
import { SpeechBeatsView, beatsStreamEvent, voiceTerminalStreamEvent } from '../src/brain/speech-beats-view';
import { showLatest } from '../src/brain/last-talk';
import { speechBeatShownText } from '../shared/behaviors/speech-beats/history';
import { outageDisplayText } from '../shared/brain/chat-availability';
import { testSendGuard } from './helpers/send-guard';
import { chatFailureEvent } from '../electron/brain/chat-failure-event';
// Execute the actual checked-in handler declarations, not a copied simulation.
// Only their UI/IPC collaborators are replaced; no app or browser is launched.
const mainSource = readRendererSource();
const mainSha256 = createHash('sha256').update(mainSource).digest('hex');
const ast = ts.createSourceFile('src/main.ts', mainSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const names = ['shown', 'renderReadout', 'syncBodyInputGate', 'onStream', 'receiveChat', 'receiveVoiceConversation', 'dropHeld', 'setHistory', 'setVoiceSpeechReady', 'stopChat', 'hideWaitingPresentation', 'beginChat', 'clearChat', 'clearVoiceDrafts', 'endReplySpeech', 'addMessage', 'markFailure',
  'replySpeechContext', 'kickCompletedReply', 'startStreamingReplySpeech', 'reportReplySpeechError', 'prepareReplySpeechPresentation', 'finishReplySpeechPresentation', 'acceptWindowVisibility', 'projectPetVisibility', 'displayFailure', 'clearCommandMessageRows', 'receiveReadoutControl'];
const declarations = names.map(name => {
  const found = ast.statements.filter(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  assert.equal(found.length, 1, `must extract exactly one actual ${name}`);
  return found[0].getText(ast);
}).join('\n');
const commandRowsDeclarations = ast.statements.filter(statement => ts.isVariableStatement(statement) &&
  statement.declarationList.declarations.some(declaration => declaration.name.getText(ast) === 'commandMessageRows'));
assert.equal(commandRowsDeclarations.length, 1, 'must extract actual commandMessageRows declaration');
const commandRowsDeclaration = commandRowsDeclarations[0].getText(ast);
const voiceReadyDeclarations = ast.statements.filter(statement => ts.isVariableStatement(statement) &&
  statement.declarationList.declarations.some(declaration => declaration.name.getText(ast) === 'voiceSpeechReady'));
assert.equal(voiceReadyDeclarations.length, 1, 'must extract actual voiceSpeechReady declaration');
const voiceReadyDeclaration = voiceReadyDeclarations[0].getText(ast);
const callbackSources = { host: [] as string[], document: [] as string[], segment: [] as string[] };
function findVisibilityCallbacks(node: ts.Node): void {
  if (ts.isCallExpression(node)) {
    if (node.expression.getText(ast) === 'window.desktop.onWindowVisibility') callbackSources.host.push(node.arguments[0].getText(ast));
    if (node.expression.getText(ast) === 'window.desktop.onReplySpeechSegment') callbackSources.segment.push(node.arguments[0].getText(ast));
    if (node.expression.getText(ast) === 'document.addEventListener' && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === 'visibilitychange') callbackSources.document.push(node.arguments[1].getText(ast));
  }
  ts.forEachChild(node, findVisibilityCallbacks);
}
findVisibilityCallbacks(ast);
assert.equal(callbackSources.host.length, 1); assert.equal(callbackSources.document.length, 1);assert.equal(callbackSources.segment.length, 1);
const transpiled = transformSync(`function createFlow(deps: any) {
  const {document,window,$,petUI,speech:speechOutput,chatChannel,chatWho,text,notify,setChatBusy,
    renderReplyWaiting,renderAttachments,showCharacterGreeting,replyPresentation,
    formatReplySegments,appendReplyHistory,trimReplyHistory,isPet,windowKind,settings,stage,HTMLElement,VoiceDraftInput,characterName,CompletedReplySpeechQueue,splitReplySegments} = deps;
  let {activeChat,activeUser,reply,history,assistantNode,chatOwner,hostVisible,awaitingChatState} = deps.initial;
  // 边说边演 (src/wiring/speech-beats-wiring.ts): this window's view (it performs nothing here) and the history cleaner.
  const speechBeatsView = new SpeechBeatsView({ now: () => 0, setTimer: () => 0, clearTimer() {}, pacing: () => 'shown' });
  const bubbleFollow = () => ({ engage() {}, over() {}, heard() {}, segment() {} }); // I-165: not followed in this legacy flow fixture
  const { replyStatusLine, revealReply, settleReadoutStatus, markUnshownRow, followChat, paintChatRow, revealFromElsewhere } = replyReveal; // the real helpers of the chat line and the click
  const speechBeats = () => speechBeatsView, shownReplyText = (content: string) => speechBeatShownText(content).text;
  ${commandRowsDeclaration}
  const readoutControlTurns = new Map(); const sendGuard = deps.sendGuard;
  const voiceUiGroups = new Map<string, { epoch: string; seq: number; message: ChatMessage; node: HTMLElement }>();
  const voiceReplyIds = new Set<string>();
  const voiceDraftInput = new VoiceDraftInput();
  const voiceContinuationStatus = null, talkYield = null; // No push-to-talk key held in this fixture.
  const voiceDraftRecords = new Map<string, { root: HTMLElement; text: HTMLTextAreaElement }>();
  ${voiceReadyDeclaration}
  let releaseReplySpeech = null, initiativeGeneration = 0, provisionalInitiative = null,
    activeVisionSpeechId = null, petTaskOfferCleanup = null, codexTasks = null,
    captureController = null, attachments = [];
  const moodCompanion = null, ambientAudioController = null, stopMotionPreview = () => {};
  const mediaInput = null, callControls = null, outageDisplayText = deps.outageDisplayText, appendVoiceReply = deps.appendVoiceReply, dropUnvoicedReply = null, beatsStreamEvent = deps.beatsStreamEvent, voiceTerminalStreamEvent = deps.voiceTerminalStreamEvent, voiceFailureAction = () => null, boxChat = null;
  // Profile panel visibility is outside this legacy conversation-flow fixture.
  const userProfilePanel = null;
  const textMemorialOffer = null; let activeMemorialSpeechId = null;
  const windowVisibility = new deps.WindowVisibilityTracker();
  windowVisibility.accept({windowId:1,revision:0,visible:true,petVisible:true});
  // I-171: the document handler asks the host whether a hidden document was a minimize; here the host's last word, answered at once. no-pet-ok: petVisible is the contract's field name
  let lastHostState: unknown = {windowId:1,revision:0,visible:true,petVisible:true}; const replyMayRun = deps.replyMayRun;
  if (window?.desktop) window.desktop.getWindowVisibility = () => ({ then: (ok: (state: unknown) => void) => { ok(lastHostState); } });
  let visibilityRevision = 0, pendingPetVisibility = false;
  const characterState = {activeId:'fixture-character'};
  const conciseFailure=deps.conciseFailure;
  let immersiveDeveloperMode=deps.developerMode === true;
  const immersiveNotice=deps.immersiveNotice ?? null;
  let ordinaryReplyPresentation = null,ordinaryVoiceConfig = null,speechPlaybackErrorShown = false;
  let queuedText = '',queuedPieces = [],queueEpoch=0;
  // This flow fixture supplies approved-segment IPC; the independent actual
  // host receipt/denial suite owns native authorization. Keep the real queue.
  const queue = new CompletedReplySpeechQueue({
    async nextReplySpeechSegment(id,previous) {
      const epoch=queueEpoch;await Promise.resolve();if(epoch!==queueEpoch)return null;
      const index=previous===undefined?0:previous+1,piece=queuedPieces[index];if(!piece)return null;
      const segment={replyId:id,index,text:piece.text.trim(),visibleText:queuedText.slice(0,piece.end),context:{replyId:id,segmentIndex:index}};
      segmentCallback(segment);return segment;
    },
    async cancelReplySpeech(id) {queueEpoch++;deps.record?.('speech-queue-cancel',id);}
  },piece=>speechOutput.speak(piece.text,{...(ordinaryVoiceConfig??settings.voice)},piece.context),
    ()=>settings.voice.enabled&&(!isPet||(hostVisible&&!document.hidden)));
  const replySpeechQueue = {get replyId(){return queue.replyId;},cancel:()=>queue.cancel(),wasCut:id=>queue.wasCut(id),finishCurrent:id=>queue.finishCurrent(id),speak(id){deps.record?.('speech-queue',id);queuedText=reply;queuedPieces=splitReplySegments(reply).filter(p=>p.text.trim());return queue.speak(id);}};
  const speech = {...speechOutput,stop(){replySpeechQueue.cancel();speechOutput.stop();}};
  ${declarations}
  const segmentCallback = ${callbackSources.segment[0]};
  const hostVisibilityCallback = ${callbackSources.host[0]};
  const documentVisibilityCallback = ${callbackSources.document[0]};
  return {onStream,receiveChat,receiveVoiceConversation,stopChat,hideWaitingPresentation,beginChat,clearChat,
    state: () => ({activeChat,activeUser,reply,history:[...history],assistantNode,chatOwner,hostVisible,awaitingChatState}),
    visible(value: boolean) { hostVisible=value; document.hidden=!value; },
    hostVisibility(value: boolean) { hostVisibilityCallback(lastHostState = {windowId:1,revision:++visibilityRevision,visible:value,petVisible:true}); },
    documentVisibility(hidden: boolean) { document.hidden=hidden; documentVisibilityCallback(); }
  };
}`, { loader: 'ts', target: 'es2022' }).code;
const createFlow = new Function('showLatest','replyReveal','uiText','uiHtml','uiMarkup','uiTemplate','SpeechBeatsView','speechBeatShownText',`${transpiled}\nreturn createFlow;`).bind(null, showLatest, replyReveal, uiText, uiHtml, uiMarkup, uiTemplate, SpeechBeatsView, speechBeatShownText)() as (deps: Record<string, unknown>) => {
  onStream(event: StreamEvent): void;
  receiveChat(message: Record<string, unknown>): void;
  receiveVoiceConversation(event: VoiceConversationEvent): void;
  stopChat(broadcast?: boolean): Promise<void>;
  hideWaitingPresentation(): void;
  beginChat(chat: { id: string; owner: 'pet' | 'controls'; messages: ChatMessage[] }): void;
  clearChat(broadcast?: boolean): void;
  visible(value: boolean): void;
  hostVisibility(value: boolean): void;
  documentVisibility(hidden: boolean): void;
  state(): { activeChat: string | null; activeUser: ChatMessage | null; reply: string; history: ChatMessage[]; assistantNode: StubNode | null; chatOwner: 'pet' | 'controls'; hostVisible: boolean; awaitingChatState: boolean };
};

class StubNode {
  textContent = ''; value = ''; className = ''; scrollTop = 0; scrollHeight = 100;
  children: StubNode[] = []; parentElement: StubNode | null = null; removed = false;
  readonly attributes = new Map<string, string>();
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  readonly classes = new Set<string>();
  classList = { add: (name: string) => this.classes.add(name), remove: (name: string) => this.classes.delete(name) };
  append(...nodes: StubNode[]) { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
  querySelector() { return null; }
  replaceChildren() { this.children = []; }
  closest() { return this.parentElement ?? this; }
  remove() { this.removed = true; }
}
type Call = { type: string; args: unknown[] };
function fixture(options: { developer?: boolean; isPet?: boolean; accepted?: boolean; active?: boolean; body?: string; voice?: boolean; owner?: 'pet' | 'controls'; history?: ChatMessage[]; notice?: ImmersiveNotice; backend?: 'claude'; ready?:boolean } = {}) {
  const isPet = options.isPet ?? true, id = 'accepted-chat', user: ChatMessage = { role: 'user', content: '原问题：先解释，不执行。' };
  const body = options.body ?? '第一句。第二句。\n```js\nconst literal = "<b> & raw";\n```';
  const calls: Call[] = [], record = (type: string, ...args: unknown[]) => calls.push({ type, args });
  const nodes = new Map(['messages', 'chat-input', 'send-chat', 'chat-state'].map(key => [key, new StubNode()]));
  const answer = new StubNode(); answer.textContent = body;
  let reader = '', pendingSpeech: (() => void) | undefined;
  const speech = {
    speak(text: string, config: unknown, context: unknown) { record('speech', text, config, context); return options.voice === false ? Promise.resolve() : new Promise<void>(resolve => { pendingSpeech = resolve; }); },
    stop() { record('speech-stop'); pendingSpeech?.(); pendingSpeech = undefined; },
  };
  const petUI = {
    showAnswer(...args: unknown[]) { record('show', ...args); answer.textContent = String(args[0]); reader = answer.textContent; return answer; },
    expectAnswerSpeech(...args: unknown[]) { record('expect-speech', ...args); },
    finishAnswer(...args: unknown[]) { record('finish', ...args); answer.textContent = String(args[0]); reader = answer.textContent; },
    showWaiting(...args: unknown[]) { record('waiting', ...args); answer.textContent = ''; return answer; },
    beginAnswer(...args: unknown[]) { record('begin', ...args); },
    hideAnswer() { record('hide'); reader = ''; },
    setHostVisible(value: boolean) { record('host-visible', value); },
    refreshAnswerReader(text: string, streaming: boolean) { record('reader', text, streaming); reader = text; },
    endAnswerSpeech(...args: unknown[]) { record('speech-ended', ...args); },
    flushReplyPublication() { record('publication-drain');return Promise.resolve(); },
  };
  let clockNow=0, nextTimer=0; const timers=new Map<number,{at:number;callback:()=>void}>();
  const clock={now:()=>clockNow,set:(callback:()=>void,delay:number)=>{const id=++nextTimer;timers.set(id,{at:clockNow+delay,callback});return id as unknown as ReturnType<typeof setTimeout>;},clear:(id:ReturnType<typeof setTimeout>)=>{timers.delete(id as unknown as number);}};
  const advance=(ms:number)=>{const target=clockNow+ms;for(;;){const due=[...timers.entries()].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);clockNow=due[1].at;due[1].callback();}clockNow=target;};
  const state = new ReplyPresentationState(clock);
  if ((options.active ?? true) && (options.accepted ?? true)) { state.begin(id, body); }
  const settings = structuredClone(DEFAULT_SETTINGS); settings.provider.kind=options.backend??'claude'; settings.voice.enabled = options.voice ?? true;
  const api = createFlow({
    document: { hidden: false, activeElement: null, createElement: () => new StubNode(), getElementById: () => null },
    WindowVisibilityTracker, replyMayRun, conciseFailure, outageDisplayText, appendVoiceReply, beatsStreamEvent, voiceTerminalStreamEvent, sendGuard: testSendGuard(), developerMode: options.developer, immersiveNotice: options.notice,
    HTMLElement: StubNode, stage: { setBodyInputBlocked: (blocked: boolean) => record('body-input', blocked), setVisible: (visible: boolean) => record('stage-visible', visible) },
    window: { desktop: { noteReplySpeechHeard: async () => {}, cancel: async (cancelled: string) => { record('cancel', cancelled); },
      acknowledgeReplySpeechReady:async(replyId:string)=>{record('speech-ready',replyId);return options.ready??true;},cancelReplySpeech:async(replyId:string)=>{record('speech-queue-cancel',replyId);} } },
    $: (key: string) => nodes.get(key), petUI: isPet ? petUI : undefined, speech,
    chatChannel: { postMessage: (message: unknown) => record('broadcast', message) }, chatWho: () => 'same-context',
    text: (key: string, value: string) => { record('text', key, value); const node = nodes.get(key); if (node) node.textContent = value; },
    notify: (...args: unknown[]) => record('toast', ...args), setChatBusy: (...args: unknown[]) => record('busy', ...args),
    renderReplyWaiting: (...args: unknown[]) => record('waiting-state', ...args), renderAttachments() {}, showCharacterGreeting() {},
    replyPresentation: state, formatReplySegments, appendReplyHistory, trimReplyHistory, VoiceDraftInput, CompletedReplySpeechQueue,splitReplySegments,record,characterName: '桌面伙伴', isPet, windowKind: isPet ? 'pet' : 'controls', settings,
    initial: { activeChat: options.active === false ? null : id, activeUser: options.active === false ? null : user, reply: body,
      history: options.history ?? [], assistantNode: options.accepted === false || options.active === false ? null : answer,
      chatOwner: options.owner ?? (isPet ? 'pet' : 'controls'), hostVisible: true, awaitingChatState: options.active === false },
  });
  return { ...api, advance, id, user, body, calls, nodes, settings, presentation: state, reader: () => reader,
    async finishSpeech(){for(let i=0;i<128;i++){if(!pendingSpeech){await new Promise(setImmediate);if(!pendingSpeech)return;}pendingSpeech?.();pendingSpeech=undefined;await new Promise(setImmediate);}assert.fail('bounded speech queue failed to finish');},
    of: (type: string) => calls.filter(call => call.type === type), endSpeech: () => { pendingSpeech?.(); pendingSpeech = undefined; }, speechPending: () => !!pendingSpeech };
}
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const event = (id: string, type: StreamEvent['type'], text = ''): StreamEvent => ({ id, kind: 'chat', type, text });


test('R27 Claude starts one completed queue before whole text drain; audio-first cannot reveal or restart text',{timeout:60_000},async()=>{
 const f=fixture({backend:'claude',active:false,body:'',voice:true}),raw='第一句。第二句。第三句。';
 f.beginChat({id:f.id,owner:'pet',messages:[f.user]});f.onStream(event(f.id,'delta',raw));f.onStream(event(f.id,'done'));await drain();
 assert.equal(f.of('speech-queue').length,1);assert.equal(f.of('speech').length,1);assert.equal(f.of('show').at(-1)!.args[0],'第一句。');assert.equal(f.of('finish').length,0);
 assert.equal(f.reader(),raw);assert.equal(f.state().activeChat,null);assert.equal(f.of('busy').at(-1)!.args[0],false);
 await f.finishSpeech();const expects=f.of('expect-speech').length;assert.equal(f.of('show').at(-1)!.args[0],'第一句。');assert.equal(f.of('finish').length,0);
 f.advance(120000);await drain();assert.equal(f.of('show').at(-1)!.args[0],raw);assert.equal(f.of('speech-queue').length,1);assert.equal(f.of('expect-speech').length,expects);assert.equal(f.state().history.filter(m=>m.role==='assistant').length,1);
});
test('R27 Claude text-first and hidden-controls owner keep a single queue and never re-expect after drain',{timeout:60_000},async()=>{
 const f=fixture({backend:'claude',isPet:false,owner:'controls',active:false,body:'',voice:true}),raw='第一句。第二句。';
 f.beginChat({id:f.id,owner:'controls',messages:[f.user]});f.visible(false);f.onStream(event(f.id,'delta',raw));f.onStream(event(f.id,'done'));await drain();
 assert.equal(f.of('speech-queue').length,1);assert.equal(f.of('speech').length,1);f.advance(120000);await drain();assert.equal(f.of('speech-queue').length,1);
 await f.finishSpeech();assert.equal(f.of('speech-queue').length,1);assert.equal(f.state().history.at(-1)!.content,raw);assert.equal(f.of('expect-speech').length,0);
});
test('R27 Claude cancelled early kick and late queue completion cannot paint or speak over a new reply',{timeout:60_000},async()=>{
 const f=fixture({backend:'claude',active:false,body:'',voice:true});f.beginChat({id:f.id,owner:'pet',messages:[f.user]});f.onStream(event(f.id,'delta','旧第一句。旧第二句。'));f.onStream(event(f.id,'done'));
 f.beginChat({id:'new-reply',owner:'pet',messages:[f.user]});f.onStream(event('new-reply','delta','新的首句。'));await drain();f.advance(120000);await drain();
 assert.equal(f.of('show').at(-1)!.args[0],'新的首句。');assert.equal(f.state().activeChat,'new-reply');
 // R02: the new reply now starts its own queue at its first streamed sentence; nothing of the old reply is spoken.
 assert.deepEqual(f.of('speech-queue').map(call=>call.args[0]),[f.id,'new-reply']);
 assert.ok(f.of('speech').every(call=>(call.args[2] as {replyId:string}).replyId==='new-reply'));f.presentation.clear();
});
test('R27 failed first preparation keeps the current paced body instead of flashing the completed raw reply',{timeout:60_000},async()=>{
 const f=fixture({backend:'claude',active:false,body:'',voice:true,ready:false}),raw='第一句。第二句。第三句。';
 f.beginChat({id:f.id,owner:'pet',messages:[f.user]});f.onStream(event(f.id,'delta',raw));f.onStream(event(f.id,'done'));await drain();
 assert.equal(f.of('finish').length,0);assert.equal(f.of('show').at(-1)!.args[0],'第一句。');await f.finishSpeech();const expects=f.of('expect-speech').length;
 f.advance(120000);await drain();assert.equal(f.of('show').at(-1)!.args[0],raw);assert.equal(f.of('speech-queue').length,1);assert.equal(f.of('expect-speech').length,expects);
});

// 2026-12-27 (docs/claude/2026-12-27-stopped-not-failed.md): the user's own stop is not a failed reply, and a call that really
// lost Claude says so in her words, on the same road as a typed line.
const stoppedByHost = (id: string) => chatFailureEvent({ id, kind: 'chat', error: new Error('aborted'), aborted: true, availability: { notice: () => undefined } });
const SYSTEM_WORDS = /回复未完成|问题详情|已停止/;
const callRow = (f: ReturnType<typeof fixture>, words: string) => {
  const at = { epoch: 'e', owner: 'pet' as const, groupId: 'g' }; // no-pet-ok: the window kind value
  f.receiveVoiceConversation({ ...at, type: 'row', seq: 1, text: '在吗' });
  f.receiveVoiceConversation({ ...at, type: 'start', replyId: f.id });
  if (words) f.receiveVoiceConversation({ ...at, type: 'delta', replyId: f.id, text: words });
  return at;
};
/** Nothing of hers reads as a failure: no system words, no orange mark, no failure toast. */
function assertQuiet(f: ReturnType<typeof fixture>, node: StubNode | null) {
  assert.ok(!SYSTEM_WORDS.test(node?.textContent ?? ''), `row: ${node?.textContent}`);
  assert.ok(!node?.classes.has('message-error'), 'not orange');
  assert.equal(f.of('toast').length, 0, 'no failure toast');
  assert.ok(f.of('finish').every(call => !SYSTEM_WORDS.test(String(call.args[0]))));
  assert.ok(f.of('text').filter(call => call.args[0] === 'chat-state').every(call => call.args[1] !== '这句她没接上'));
}

test('typed stop: her words stay with nothing after them; with no word yet the row goes; history as before', async () => {
  const f = fixture({ isPet: false }), node = f.state().assistantNode!; // no-pet-ok: the fixture's existing option name
  await f.stopChat(false); await drain();
  assert.equal(node.textContent, formatReplySegments(f.body)); assert.equal(node.removed, false); assertQuiet(f, node);
  assert.deepEqual(f.state().history, [f.user, { role: 'assistant', content: f.body }]);
  const empty = fixture({ isPet: false, body: '' }), row = empty.state().assistantNode!; // no-pet-ok: the fixture's existing option name
  await empty.stopChat(false); await drain();
  assert.equal(row.closest().removed, true); assertQuiet(empty, null);
  assert.deepEqual(empty.state().history, [empty.user]);
});

test('a stop made by the host (card or settings change) is no failure either', async () => {
  for (const isPet of [false, true]) { // no-pet-ok: the fixture's existing option name
    const f = fixture({ isPet }), node = f.state().assistantNode!; // no-pet-ok: the fixture's existing option name
    f.onStream(stoppedByHost(f.id)); await drain();
    assert.ok(node.textContent.includes('第二句')); assertQuiet(f, node);
    assert.equal(f.state().history.at(-1)!.content, f.body); assert.equal(f.state().activeChat, null);
    const empty = fixture({ isPet, body: '' }), row = empty.state().assistantNode!; // no-pet-ok: the fixture's existing option name
    empty.onStream(stoppedByHost(empty.id)); await drain();
    assert.ok(isPet || row.closest().removed, 'the empty row is gone'); assertQuiet(empty, null); // no-pet-ok: the fixture's existing option name
    assert.equal(empty.nodes.get('chat-input')!.value, empty.user.content, 'the words come back as before');
  }
});

test('hanging up (or talking over) while she writes in a call is a stop', async () => {
  for (const words of ['说到一半', '']) {
    const f = fixture({ isPet: false, active: false, body: '' }), at = callRow(f, words), node = f.state().assistantNode!; // no-pet-ok: the fixture's existing option name
    f.receiveVoiceConversation({ ...at, type: 'cancelled', replyId: f.id }); await drain();
    assertQuiet(f, node);
    if (words) assert.equal(node.textContent, words); else assert.equal(node.closest().removed, true);
    assert.equal(f.state().activeChat, null);
  }
});

test('a hang-up returning the spoken line to the control input is an ordinary notice only on a successful return', async () => {
  for (const mode of ['hang-up', 'failed', 'occupied']) {
    const f = fixture({ isPet: false, active: false, body: '' }); // no-pet-ok: the fixture's existing option selects the control window
    const at = { epoch: 'e', owner: 'controls' as const, groupId: 'g' };
    f.receiveVoiceConversation({ ...at, type: 'row', seq: 1, text: '在吗' });
    f.receiveVoiceConversation({ ...at, type: 'start', replyId: f.id });
    f.receiveVoiceConversation({ ...at, type: 'delta', replyId: f.id, text: '在呀' });
    const input = f.nodes.get('chat-input')!;
    if (mode === 'occupied') input.value = '打到一半';
    const ending = mode !== 'failed';
    f.receiveVoiceConversation({ ...at, type: 'draft', text: '在吗', ...(ending ? { callEnded: true as const } : {}) });
    if (ending) f.receiveVoiceConversation({ ...at, type: 'cancelled', replyId: f.id, micClosed: true });
    else f.receiveVoiceConversation({ ...at, type: 'fault' });
    await drain();
    assert.equal(input.value, mode === 'occupied' ? '打到一半' : '在吗');
    const notices = f.of('toast');
    assert.equal(notices.length, 1);
    const [message, error] = notices[0].args;
    assert.equal(message, mode === 'occupied' ? '输入框已有草稿；语音原文保留在本轮用户消息中。' : '部分语音未完成处理，原文已保留在输入框。');
    assert.equal(error, mode !== 'hang-up', mode);
  }
});

test('the companion keeps its own quiet handling of a returned line', async () => {
  const f = fixture({ active: false, body: '' }), at = callRow(f, '在呀');
  f.receiveVoiceConversation({ ...at, type: 'draft', text: '在吗', callEnded: true });
  f.receiveVoiceConversation({ ...at, type: 'cancelled', replyId: f.id, micClosed: true });
  await drain();
  assert.equal(f.nodes.get('chat-input')!.value, '在吗');
  assert.deepEqual(f.of('toast').map(call => call.args[1]), [true]); // quietOrdinaryFailures holds this in the companion
});

test('a call that lost Claude says her own line once, and the stop that follows adds nothing', async () => {
  for (const speak of [true, false]) {
    const f = fixture({ isPet: false, active: false, body: '' }), at = callRow(f, ''), node = f.state().assistantNode!; // no-pet-ok: the fixture's existing option name
    const stream = chatFailureEvent({ id: f.id, kind: 'chat', error: new Error('gone'), aborted: false,
      availability: { notice: () => ({ kind: 'network', speak, line: '信号不好，等我一下' }) } });
    f.receiveVoiceConversation({ ...at, type: 'failed', replyId: f.id, stream } as VoiceConversationEvent);
    f.receiveVoiceConversation({ ...at, type: 'cancelled', replyId: f.id }); await drain();
    if (speak) { assert.equal(node.textContent, '信号不好，等我一下'); assert.ok(node.classes.has('message-error')); }
    else assert.equal(node.closest().removed, true, 'already said: nothing more');
    assert.equal(f.of('toast').length, 0);
  }
});

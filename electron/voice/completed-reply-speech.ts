import { splitReplySegments } from '../../shared/voice/reply-segments';
import { IncrementalReplySegments } from '../../shared/voice/incremental-reply-segments';
import { FirstCommaReplySegments, replySpeechParser, type FirstChunkOptions } from '../../shared/voice/first-speech-chunk';
import type { ApprovedReplySpeechSegment } from '../../shared/voice/tts';

interface Piece { start: number; end: number; text: string }
interface CompletedReply {
  owner: number; id: string; scope: string; text: string; pieces: Piece[];
  expires: number; index: number; cloudClaimed: boolean; finished: boolean; error?: string;
  lease: ApprovedReplySpeechSegment | null; receiptApproved: boolean; presentationAbort: AbortController | null;
  presentationReady: boolean;
  /** L-03: the window said the last sentence ended or the reading is over; until then a finished plan's last sentence may still be sounding. */
  soundedOut?: boolean;
  /** The last sentence the window said it heard start (or skipped), and whether that one is over (`readingNow`). */
  heard?: { index: number; ended: boolean };
  prefixEligible:boolean; receiptText:string|null;
  /** I-165: frozen when the reply was accepted: her bubble shows each sentence when its audio starts, so a sentence's proof is the one before it. */
  follow:boolean;
  /** R02: present while the provider is still streaming this reply's later sentences. */
  stream?: { token: object; waiters: Set<() => void> } | null;
}
interface PendingCommit { owner:number;id:string;scope:string;token:object;expires:number;
  promise:Promise<CompletedReply|null>;resolve(slot:CompletedReply|null):void;timer:ReturnType<typeof setTimeout>|null;
  /** Streamed visible text and its sentence parser (R02 early speech). */
  text:string;parser:ReplyPieceParser|null;error?:string;follow:boolean }
/** What this plan needs of a sentence parser (the first-piece and incremental parsers, or a wrapper such as MergeShortPieces). */
export interface ReplyPieceParser { push(delta:string):Piece[];finish():Piece[];cancel():void }
const LIMIT = 6000;
/** For a late reading of a reply this plan never saw (one read whole): longer than this is not readable (c642 24). */
export const REPLY_READ_LIMIT = LIMIT;
const TOO_LONG = '这条回复超过自动朗读的6000字符限制，完整文字仍可查看。';
const UNSAFE = '这条回复无法安全分段朗读，完整文字仍可查看。';
/** One transient, completed ordinary reply. This class has no provider, reward or archive access. */
export class CompletedReplySpeech {
  private latest: CompletedReply | null = null;
  /** The reply the reading window said it is through with (read out, or cut short: the plan may still stand). */
  private throughWith: string | null = null;
  private pendingCommit:PendingCommit|null=null;
  /**
   * `options.follow` (I-165, electron/wiring/voice-wiring.ts): read once when a reply is accepted; true when her bubble shows each sentence
   * as its audio starts (shared/voice/bubble-follow/knobs.ts mode: the same constant both windows read, so the two sides always agree).
   */
  constructor(private readonly now = () => performance.now(), private readonly options: { follow?: () => boolean } = {}) {}
  /** Holds the logical sequence across drain and next-bubble confirmation. */
  get busy(): boolean {
    if(this.pendingCommit&&this.now()>=this.pendingCommit.expires)this.clear();
    if (this.latest && this.now() >= this.latest.expires) this.clear();
    return !!this.pendingCommit || (!!this.latest && !this.latest.finished && !this.latest.error && this.latest.pieces.length > 0);
  }

  /**
   * Host acceptance fence only. No completed body, style, segment or audio authority exists here.
   * `first` (I-029, frozen for this reply): mode 'comma' lets the first piece end at a comma inside the first sentence once
   * enough spoken units for this voice came before it (shared/voice/first-speech-chunk.ts); anything else is the sentence parser
   * used before.
   */
  beginCommit(owner:number,id:string,scope:string,first:FirstChunkOptions={mode:'sentence'},wrap?:(parser:ReplyPieceParser)=>ReplyPieceParser):object {
    if(!Number.isSafeInteger(owner)||owner<=0||!/^[A-Za-z0-9_-]{1,100}$/u.test(id)||!scope||scope.length>8192)throw Error('回复语音身份无效。');
    this.clear();let resolve!:(slot:CompletedReply|null)=>void;const promise=new Promise<CompletedReply|null>(done=>{resolve=done;});
    const p:PendingCommit={owner,id,scope,token:{},expires:this.now()+15*60_000,promise,resolve,timer:null,
      text:'',parser:(parser=>wrap?wrap(parser):parser)(replySpeechParser(first?.mode==='comma'?{mode:'comma',voice:first.voice,minUnits:first.minUnits}:{mode:'sentence'},{maxReplyChars:LIMIT})),
      follow:(()=>{try{return this.options.follow?.()===true;}catch{return false;}})()};this.pendingCommit=p;
    p.timer=setTimeout(()=>{if(this.pendingCommit===p)this.clear();},15*60_000);p.timer.unref?.();return p.token;
  }

  /**
   * R02: one visible provider delta of the accepted reply, in order, before it
   * is shown anywhere. The first complete sentence makes the reply speakable
   * (waitForCommit resolves) while later sentences still stream; each segment
   * keeps its own native-display proof, lease and cloud claim as before.
   */
  append(fence:object,delta:string):void {
    const p=this.pendingCommit;
    if(!p||p.token!==fence||typeof delta!=='string'||!delta||p.error||!p.parser)return;
    const slot=this.latest?.stream?.token===p.token?this.latest:null;
    if(p.text.length+delta.length>LIMIT){this.failStream(p,slot,TOO_LONG);return;}
    p.text+=delta;
    let pieces:Piece[];
    try{pieces=p.parser.push(delta);}catch{this.failStream(p,slot,UNSAFE);return;}
    this.accept(p,slot,pieces);
  }

  /**
   * 2026-11-23 (her words after a kiss or a hug wait for it: electron/brain/speech-beats/turn.ts onHold): what streamed so far is a piece of its
   * own now, even without a sentence end, so the words before the beat are read before the action, not after it. The words after it go to a
   * new sentence parser at this offset. Nothing happens without a streamed reply in progress.
   */
  breakHere(fence:object):void {
    const p=this.pendingCommit;
    if(!p||p.token!==fence||p.error||!p.parser||!p.text)return;
    const slot=this.latest?.stream?.token===p.token?this.latest:null,base=p.text.length;
    let pieces:Piece[];
    try{pieces=p.parser.finish();}catch{this.failStream(p,slot,UNSAFE);return;}
    const inner=replySpeechParser({mode:'sentence'},{maxReplyChars:Math.max(1,LIMIT-base)}),at=(list:Piece[])=>list.map(piece=>({...piece,start:piece.start+base,end:piece.end+base}));
    p.parser={push:delta=>at(inner.push(delta)),finish:()=>at(inner.finish()),cancel:()=>inner.cancel()};
    this.accept(p,slot,pieces);
  }

  private accept(p:PendingCommit,slot:CompletedReply|null,pieces:Piece[]):void {
    if(pieces.some(piece=>piece.text.length>2000||piece.text!==p.text.slice(piece.start,piece.end))){this.failStream(p,slot,UNSAFE);return;}
    const usable=pieces.filter(piece=>piece.text.trim()).map(piece=>({...piece}));
    if(slot){slot.text=p.text;if(usable.length){slot.pieces.push(...usable);this.wake(slot);}return;}
    if(!usable.length)return;
    const streamed:CompletedReply={owner:p.owner,id:p.id,scope:p.scope,text:p.text,pieces:usable,index:-1,cloudClaimed:false,finished:false,
      expires:p.expires,lease:null,receiptApproved:false,presentationAbort:null,
      // Each segment still waits for its own native prefix paint proof; there is no completed-body ack to wait for.
      presentationReady:true,prefixEligible:true,receiptText:null,follow:p.follow,stream:{token:p.token,waiters:new Set()}};
    this.latest=streamed;p.resolve(streamed);
  }

  /** Resolves once the segment after `completedIndex` exists, the stream ended, or the reply was replaced. */
  waitForPiece(owner:number,id:string,scope:string,completedIndex?:number):Promise<boolean>{
    const s=this.match(owner,id,scope);
    const wanted=completedIndex===undefined?0:completedIndex+1;
    if(!s||!s.stream||s.error||s.pieces.length>wanted)return Promise.resolve(!!s);
    return new Promise(resolve=>{
      const stream=s.stream!;
      const done=()=>{stream.waiters.delete(done);clearTimeout(timer);resolve(this.match(owner,id,scope)===s);};
      const timer=setTimeout(done,Math.max(0,s.expires-this.now()));timer.unref?.();
      stream.waiters.add(done);
    });
  }

  private wake(slot:CompletedReply):void{for(const waiter of [...slot.stream?.waiters??[]])waiter();}
  private failStream(p:PendingCommit,slot:CompletedReply|null,error:string):void{
    p.error=error;p.parser?.cancel();p.parser=null;
    if(slot){slot.error=error;this.wake(slot);}
  }
  async waitForCommit(owner:number,id:string,scope:string):Promise<object|null>{
    if(this.pendingCommit&&this.now()>=this.pendingCommit.expires)this.clear();
    const s=this.match(owner,id,scope);if(s)return s;
    const p=this.pendingCommit;if(!p||p.owner!==owner||p.id!==id||p.scope!==scope)return null;
    const committed=await p.promise;return committed&&this.latest===committed&&!!this.match(owner,id,scope)?committed:null;
  }
  commitCurrent(fence:object,owner:number,id:string,scope:string):boolean{return this.match(owner,id,scope)===fence;}
  /**
   * This reply stopped being written: nothing more of it is read. A sentence already handed to the window may still be sounding (the
   * microphone closing lets it be said to its end, 2026-12-24), so the plan stays, ending at that sentence, for a stop to reach
   * (`cancelTarget`, `captureReadout`: "停止朗读" asks here first). Nothing handed out yet, or `drop` (talked over): it is cleared.
   */
  cancelPending(fence:object,drop=false):void{
    const p=this.pendingCommit;if(p?.token!==fence)return;
    const s=this.latest?.stream?.token===p.token?this.latest:null;
    if(drop||!s||s.index<0){this.clear();return;}
    this.pendingCommit=null;if(p.timer!==null)clearTimeout(p.timer);p.parser?.cancel();
    s.pieces.length=s.index+1;s.finished=true;
    const stream=s.stream!;s.stream=null;for(const waiter of [...stream.waiters])waiter();
  }
  isPrefixReply(owner:number,id:string,scope:string):boolean{return !!this.match(owner,id,scope)?.prefixEligible
    ||!!this.pendingCommit&&this.pendingCommit.owner===owner&&this.pendingCommit.id===id&&this.pendingCommit.scope===scope;}

  record(owner: number, id: string, scope: string, text: string, options?:{prefix:boolean;fence:object}): boolean {
    if (!Number.isSafeInteger(owner) || owner <= 0 || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || typeof scope !== 'string' || !scope || scope.length > 8192) throw Error('回复语音身份无效。');
    const pending=options?.prefix?this.pendingCommit:null;
    if(options?.prefix&&(!pending||pending.token!==options.fence||pending.owner!==owner||pending.id!==id||pending.scope!==scope))return false;
    if(pending){this.pendingCommit=null;if(pending.timer!==null)clearTimeout(pending.timer);}
    const streamed=pending&&this.latest?.stream?.token===pending.token?this.latest:null;
    if(streamed&&pending){
      // R02: finish the reply that is already speaking in place; issued leases and order survive.
      if(!streamed.error){
        if(pending.error)streamed.error=pending.error;
        else if(typeof text!=='string'||text!==pending.text)streamed.error=UNSAFE;
        else try{
          const tail=pending.parser!.finish();
          if(tail.some(piece=>piece.text.length>2000||piece.text!==text.slice(piece.start,piece.end))||streamed.pieces.length+tail.length>128)throw Error();
          streamed.pieces.push(...tail.filter(piece=>piece.text.trim()).map(piece=>({...piece})));
          streamed.text=text;
        }catch{streamed.error=UNSAFE;}
      }
      const stream=streamed.stream;streamed.stream=null;
      for(const waiter of [...stream?.waiters??[]])waiter();
      pending.resolve(streamed);return true;
    }
    this.clear();
    const slot: CompletedReply = { owner, id, scope, text: '', pieces: [], index: -1, cloudClaimed: false, finished: false, expires: this.now() + 15 * 60_000, lease: null, receiptApproved: false, presentationAbort: null,
      // 2026-12-21: a prefix reply never waits for the companion page's word, whether or not a sentence was complete while it streamed (accept):
      // that page may be dead or not there, and each sentence's own bubble proof is asked for anyway.
      presentationReady: !!options?.prefix,prefixEligible:!!options?.prefix,receiptText:null,follow:!!options?.prefix&&pending?.follow===true };
    this.latest = slot;
    if (typeof text !== 'string' || text.length > LIMIT) slot.error = '这条回复超过自动朗读的6000字符限制，完整文字仍可查看。';
    else { slot.text = text;
    try {
      const all = splitReplySegments(text, { complete: true });
      let end = 0;
      for (const p of all) {
        if (p.start !== end || p.end <= p.start || p.end > text.length || p.text !== text.slice(p.start, p.end) || p.text.length > 2000) throw Error('回复句段边界不正确。');
        end = p.end;
      }
      if (end !== text.length || all.length > 128) throw Error('回复句段不完整。');
      slot.pieces = all.filter(p => p.text.trim()).map(p => ({ ...p }));
    } catch { slot.error = '这条回复无法安全分段朗读，完整文字仍可查看。'; } }
    pending?.resolve(slot);return true;
  }

  isOrdinary(owner: number, id: string, scope: string): boolean { return !!this.match(owner, id, scope)
    ||!!this.pendingCommit&&this.pendingCommit.owner===owner&&this.pendingCommit.id===id&&this.pendingCommit.scope===scope; }

  next(owner: number, id: string, scope: string, completedIndex?: number): ApprovedReplySpeechSegment | null {
    const s = this.match(owner, id, scope);
    if (!s || s.finished) return null;
    if (s.error) throw Error(s.error);
    if (s.index === -1 ? completedIndex !== undefined : completedIndex !== s.index) throw Error('回复句段顺序已失效。');
    // A streaming reply's next sentence is not complete yet: callers await waitForPiece first.
    if (s.stream && s.index + 1 >= s.pieces.length) throw Error('回复句段尚未完成。');
    s.presentationAbort?.abort();s.lease = null;s.receiptApproved = false;s.receiptText=null;s.presentationAbort = null;
    s.index++; s.cloudClaimed = false;
    if (s.index >= s.pieces.length) { s.finished = true; return null; }
    const piece = s.pieces[s.index];
    s.presentationAbort = new AbortController();
    s.lease = Object.freeze({ replyId: s.id, index: s.index, text: piece.text.trim(), visibleText: s.text.slice(0, piece.end), context: Object.freeze({ replyId: s.id, segmentIndex: s.index }) });
    return s.lease;
  }

  current(owner: number, id: string, scope: string, index: number): boolean {
    const s = this.match(owner, id, scope);return !!s && !s.finished && s.index === index && index >= 0 && index < s.pieces.length;
  }

  /** Host-only immutable raw body for this exact current lease. This never approves a native receipt. */
  fullPresentationText(owner: number, id: string, scope: string, lease: ApprovedReplySpeechSegment): string | null {
    const s = this.match(owner, id, scope);
    if (!s || s.finished || s.error || !lease || s.lease !== lease || s.index !== lease.index
      || !s.presentationAbort || s.presentationAbort.signal.aborted) return null;
    const piece = s.pieces[s.index];
    if (!piece || !Number.isSafeInteger(piece.start) || !Number.isSafeInteger(piece.end)
      || piece.start < 0 || piece.end <= piece.start || piece.end > s.text.length
      || piece.text !== s.text.slice(piece.start, piece.end)
      || lease.replyId !== s.id || lease.context?.replyId !== s.id || lease.context.segmentIndex !== s.index
      || lease.visibleText !== s.text.slice(0, piece.end) || lease.text !== piece.text.trim()) return null;
    return s.text;
  }

  ownsLease(owner: number, id: string, scope: string, lease: ApprovedReplySpeechSegment): boolean {
    const s = this.match(owner, id, scope);return !!s && !s.finished && s.lease === lease && s.index === lease.index;
  }
  private readyWaiter: (() => void) | null = null;
  /** Called only by the host after the current companion has closed this reply's stream. */
  markPresentationReady(id: string, scope: string, fence?:object): boolean {
    const s = this.latest;
    if (!s || !this.match(s.owner, id, scope) || s.finished || (fence!==undefined&&s!==fence)) return false;
    s.presentationReady = true;this.readyWaiter?.();return true;
  }
  waitForPresentationReady(owner: number, id: string, scope: string, lease: ApprovedReplySpeechSegment): Promise<boolean> {
    const signal = this.presentationSignal(owner, id, scope, lease);
    if (!signal || signal.aborted) return Promise.resolve(false);
    if (this.latest!.presentationReady) return Promise.resolve(true);
    const expires = this.latest!.expires;
    return new Promise(resolve => {
      let settled = false;
      const finish = () => {
        if (settled) return;settled = true;clearTimeout(timer);signal.removeEventListener('abort', finish);
        if (this.readyWaiter === finish) this.readyWaiter = null;
        resolve(this.ownsLease(owner, id, scope, lease) && !signal.aborted && this.latest!.presentationReady);
      };
      const timer = setTimeout(finish, Math.max(0, expires - this.now()));
      this.readyWaiter = finish;signal.addEventListener('abort', finish, { once: true });
      if (signal.aborted || this.latest!.presentationReady) finish();
    });
  }
  presentationSignal(owner: number, id: string, scope: string, lease: ApprovedReplySpeechSegment): AbortSignal | null {
    return this.ownsLease(owner, id, scope, lease) ? this.latest!.presentationAbort?.signal ?? null : null;
  }
  prefixMode(owner:number,id:string,scope:string,lease:ApprovedReplySpeechSegment):boolean{return this.ownsLease(owner,id,scope,lease)&&this.latest!.prefixEligible;}
  presentationRemaining(owner:number,id:string,scope:string,lease:ApprovedReplySpeechSegment):number{return this.ownsLease(owner,id,scope,lease)?Math.max(0,this.latest!.expires-this.now()):0;}
  approvedPresentationText(owner:number,id:string,scope:string,index:unknown):string|null{return this.approvedSegment(owner,id,scope,index)?this.latest!.receiptText:null;}
  /**
   * How much of this reply her bubble must show before this lease's sentence may be synthesized or played: the sentence itself, painted
   * (the rule before I-165); or with I-165 follow 0: her bubble only has to be up for this reply ("……" or any prefix of it, painted or not),
   * because it shows each sentence when its audio starts. The voice never waits for a paint receipt then (a slow or missing one, from the
   * reply window or the Unbound page, delays only the bubble). -1 when the lease is not current.
   */
  proofEnd(owner:number,id:string,scope:string,lease:ApprovedReplySpeechSegment):number{
    if(!this.ownsLease(owner,id,scope,lease))return -1;
    const s=this.latest!;
    if(!s.follow||!s.prefixEligible)return lease.visibleText.length;
    return 0;
  }
  /** 2026-12-21: this reply's text cannot be read at all (too long, or no safe way to cut it into sentences). */
  unreadable(id:string):boolean{return this.latest?.id===id&&!!this.latest.error||this.pendingCommit?.id===id&&!!this.pendingCommit.error;}
  /** 2026-12-21: a sentence of this reply was offered and waits for her bubble (its proof has not come). */
  waitingForBubble(id:string):boolean{return this.latest?.id===id&&!!this.latest.lease&&!this.latest.receiptApproved;}
  /** I-165: whether reply `id`'s bubble follows the voice (frozen at acceptance), for the host's full-screen Unbound bubble. */
  follows(id:string):boolean{const s=this.latest?.id===id?this.latest:this.pendingCommit?.id===id?this.pendingCommit:null;return !!s?.follow;}
  /** I-165, host only: where the current reply's sentence `index` ends in its shown text (null: not known yet, or another reply). */
  segmentEnd(id:string,index:number):number|null{
    const s=this.latest;
    return s&&s.id===id&&Number.isInteger(index)&&index>=0&&index<s.pieces.length?s.pieces[index].end:null;
  }
  /** I-204, host only: where the current reply's sentence `index` sits in its shown text (null: not known yet, or another reply). */
  segmentRange(id:string,index:number):{start:number;end:number}|null{
    const s=this.latest,piece=s&&s.id===id&&Number.isInteger(index)&&index>=0&&index<s.pieces.length?s.pieces[index]:null;
    return piece?{start:piece.start,end:piece.end}:null;
  }
  approvePresentation(owner: number, id: string, scope: string, lease: ApprovedReplySpeechSegment, candidate?:string): boolean {
    if (!this.ownsLease(owner, id, scope, lease) || this.latest!.presentationAbort?.signal.aborted) return false;
    const s=this.latest!,text=candidate??s.text;
    if(!s.text.startsWith(text)||text.length<this.proofEnd(owner,id,scope,lease)||(!s.prefixEligible&&text!==s.text))return false;
    s.receiptText=text;s.receiptApproved = true;return true;
  }
  approvedSegment(owner: number, id: string, scope: string, index: unknown): ApprovedReplySpeechSegment | null {
    const s = this.match(owner, id, scope);
    return s && !s.finished && s.receiptApproved && !s.presentationAbort?.signal.aborted && s.index === index ? s.lease : null;
  }
  /** Host-only view of the current acknowledged ordinary segment. */
  approvedCurrentSegment(owner: number, scope: string): ApprovedReplySpeechSegment | null {
    const s = this.latest;
    return s?.owner === owner ? this.approvedSegment(owner, s.id, scope, s.index) : null;
  }

  authorizeCloud(owner: number, id: string, scope: string, index: unknown, text: unknown): void {
    const s = this.match(owner, id, scope);
    if (!s || s.finished || !s.receiptApproved || !s.lease || s.presentationAbort?.signal.aborted || !Number.isInteger(index) || (index as number) < 0 || (index as number) > 127 || index !== s.index || s.cloudClaimed || typeof text !== 'string' || text !== s.pieces[s.index]?.text.trim()) throw Error('这段语音不属于当前已确认显示的回复。');
    s.cloudClaimed = true;
  }

  cancel(owner: number, id: string): boolean {
    if ((this.latest?.owner !== owner || this.latest.id !== id)&&(this.pendingCommit?.owner!==owner||this.pendingCommit.id!==id)) return false;
    this.clear(); return true;
  }
  cancelReply(id: string): void { if (this.latest?.id === id||this.pendingCommit?.id===id) this.clear(); }
  dropOwner(owner: number): void { if (this.latest?.owner === owner||this.pendingCommit?.owner===owner) this.clear(); }
  clear(): void { const prior = this.latest,pending=this.pendingCommit;this.throughWith=null;this.latest = null;this.pendingCommit=null;prior?.presentationAbort?.abort();
    if(prior?.stream){const stream=prior.stream;prior.stream=null;for(const waiter of [...stream.waiters])waiter();}
    if(pending){pending.parser?.cancel();if(pending.timer!==null)clearTimeout(pending.timer);pending.resolve(null);} }
  /** I-209 stage voice: the id of the reply last planned (finished or not), whose reading scope the playback lease checks. */
  latestId(): string | undefined { return this.latest?.id; }
  /**
   * L-03: who a cut should reach. `identity()` is null once every sentence was handed out ("finished" = nothing more to offer, not "the voice
   * stopped": the window asks for the sentence after the last while the last still sounds), so a cut by id (a call barge-in, the stop command)
   * found nothing and her last cloud sentence sounded on. This is that reply until the window reports its last sentence ended or the reading
   * over (noteHeard), or it is cancelled or expires. `id` given: only that reply. Not for the busy gates, and not for deciding whether to
   * write a cut cause: a reply that played to its end is neither (I-221).
   */
  cancelTarget(id?: string): { owner: number; id: string } | null {
    const now = this.identity();
    if (now && (id === undefined || now.id === id)) return now;
    const s = this.sounding();
    return s && (id === undefined || s.id === id) ? { owner: s.owner, id: s.id } : null;
  }
  /** L-03: the window's fact about the sentence being heard (the one that moves the full-screen bubble): the last one ended, or the reading is over. */
  noteHeard(id: string, index: number, phase: 'start' | 'end' | 'skip' | 'over'): void {
    const s = this.latest;
    if (phase === 'over') this.throughWith = id;
    if (s?.id === id && phase !== 'over' && index >= 0 && index < s.pieces.length && index >= (s.heard?.index ?? -1))
      s.heard = { index, ended: phase !== 'start' || (s.heard?.index === index && s.heard.ended) };
    if (!s || s.id !== id || !s.finished) return;
    if (phase === 'over' || ((phase === 'end' || phase === 'skip') && index >= s.pieces.length - 1)) s.soundedOut = true;
  }
  /**
   * The reply being read now, for the bubble that takes it over when she changes between the small window and the full screen
   * (electron/unbound/read-on.ts): its text so far, how far her voice is, whether it is written to its end. Null: nothing is being read.
   */
  readingNow(): { id: string; text: string; heard: number; ended: boolean; done: boolean; follows: boolean } | null {
    if (!this.busy && !this.sounding()) return null; // `busy` also lets go of an expired one
    const s = this.latest, p = this.pendingCommit;
    if ((s ?? p)?.id === this.throughWith) return null; // cut by the microphone: nothing more of it is asked for, so nothing goes on
    if (s) return { id: s.id, text: p?.id === s.id ? p.text : s.text, heard: s.heard?.index ?? -1, ended: s.heard?.ended ?? false, done: p?.id !== s.id, follows: s.follow && s.prefixEligible };
    return p && !p.error ? { id: p.id, text: p.text, heard: -1, ended: false, done: false, follows: p.follow } : null;
  }
  private sounding(): CompletedReply | null {
    if (this.latest && this.now() >= this.latest.expires) this.clear();
    const s = this.latest;
    return s && s.finished && !s.error && !s.soundedOut && s.pieces.length > 0 ? s : null;
  }
  identity(): { owner: number; id: string } | null { const s=this.latest&&!this.latest.finished?this.latest:this.pendingCommit;return s?{owner:s.owner,id:s.id}:null; }
  /** Host-only exact plan capability, including preparing and between-segment gaps.
   * Object identity rejects replacement even if an old reply ID is reused. */
  captureReadout(scope: string): object | null {
    if(this.pendingCommit?.scope===scope)return this.pendingCommit;
    return (this.busy || this.sounding()) && this.latest?.scope === scope ? this.latest : null;
  }
  private match(owner: number, id: string, scope: string): CompletedReply | null {
    const s = this.latest;
    if (s && this.now() >= s.expires) this.clear();
    return this.latest?.owner === owner && this.latest.id === id && this.latest.scope === scope ? this.latest : null;
  }
}

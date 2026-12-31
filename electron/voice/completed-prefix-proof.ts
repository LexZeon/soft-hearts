/** One event-driven wait for a completed host body's current native prefix.
 * This is a presentation condition on the original lease, never another plan. */
export interface CompletedPrefixSnapshot { text:string; revision:number; ready:boolean; ownerCurrent:boolean }
export interface CompletedPrefixProofPorts {
  snapshot():CompletedPrefixSnapshot;
  current(text:string):boolean;
  waitExact(text:string,signal:AbortSignal):Promise<boolean>;
  /**
   * I-165: the text the bubble holds on screen now for the reply being read ('' while it shows "……"), whether or not its paint was
   * reported yet; null when it cannot be seen. Only a wait with `end` 0 (a reply whose bubble follows the voice: CompletedReplySpeech.
   * proofEnd) uses it, and then never waits for a paint receipt: the voice starts on its own and the bubble follows it.
   */
  following?():string|null;
  /** The bubble for this reply is not coming: her page died (2026-12-22). The voice then waits for none. */
  lost?():boolean;
}
/** How often a bubble that was not in sight is looked at again. */
const LOOK_AGAIN_MS = 500;
/** R02: a streaming reply's body grows while its first sentence is proven, so it may be read live. */
export type CompletedPrefixBody = string | (() => string | null);
interface Pending {
  full:CompletedPrefixBody;end:number;last:string;revision:number|null;signal:AbortSignal;
  attempt:AbortController|null;timer:ReturnType<typeof setTimeout>|null;
  /** The next look at a bubble that was not in sight. */
  look?:ReturnType<typeof setTimeout>|null;
  abort():void;commit(text:string):boolean;resolve(value:boolean):void;reject(error:unknown):void;
}
export class CompletedPrefixProof {
  private pending:Pending|null=null;
  constructor(private readonly ports:CompletedPrefixProofPorts){}
  /** `end` 0 (I-165 follow): the bubble up for this reply ("……" or any prefix of this body, painted or not) satisfies it. */
  wait(body:CompletedPrefixBody,end:number,signal:AbortSignal,remainingMs:number,commit:(text:string)=>boolean):Promise<boolean>{
    let full:string|null;try{full=typeof body==='function'?body():body;}catch{full=null;}
    if(this.pending||signal.aborted||full===null||!full.trim()||full.length>6000||!Number.isSafeInteger(end)||end<0||end>full.length
      ||!Number.isFinite(remainingMs)||remainingMs<=0||remainingMs>15*60_000)return Promise.resolve(false);
    return new Promise((resolve,reject)=>{
      const p:Pending={full:body,end,last:'',revision:null,signal,attempt:null,timer:null,commit,resolve,reject,abort:()=>this.finish(p,false)};
      this.pending=p;signal.addEventListener('abort',p.abort,{once:true});
      p.timer=setTimeout(()=>this.finish(p,false),remainingMs);p.timer.unref?.();
      if(signal.aborted)this.finish(p,false);else this.changed();
    });
  }
  /** Called by content/layout/native-ACK events; a bubble not in sight is also looked at again. */
  changed():void {
    const p=this.pending;if(!p)return;
    let s:CompletedPrefixSnapshot;try{s=this.ports.snapshot();}catch{this.finish(p,false);return;}
    let full:string|null;try{full=typeof p.full==='function'?p.full():p.full;}catch{full=null;}
    if(!p.signal.aborted&&full!==null&&this.ports.lost?.()){this.finish(p,true,full);return;}
    if(p.signal.aborted||!s.ownerCurrent){this.finish(p,false);return;}
    if(full===null||!full.startsWith(s.text)||!s.text.startsWith(p.last)){this.finish(p,false);return;}
    p.last=s.text;
    if(p.revision!==s.revision){p.attempt?.abort();p.attempt=null;p.revision=null;}
    if(p.end===0&&this.ports.following){
      let held:string|null=null;try{held=this.ports.following();}catch{this.finish(p,false);return;}
      if(held!==null&&full.startsWith(held)){this.finish(p,true,held);return;}
      // 2026-12-24: an event can be missed (a window shown by the system says nothing); the next sentence must not wait 15 minutes for it.
      if(!p.look){p.look=setTimeout(()=>{p.look=null;this.changed();},LOOK_AGAIN_MS);p.look.unref?.();}
      return;
    }
    if(!s.ready||!s.text||s.text.length<p.end)return;
    let current=false;try{current=this.ports.current(s.text);}catch{this.finish(p,false);return;}
    if(current){this.finish(p,true,s.text);return;}
    if(p.revision===s.revision)return;
    p.revision=s.revision;const revision=s.revision,text=s.text,attempt=new AbortController();p.attempt=attempt;
    let proof:Promise<boolean>;try{proof=this.ports.waitExact(text,AbortSignal.any([p.signal,attempt.signal]));}catch{this.finish(p,false);return;}
    void proof.then(ok=>{
      if(this.pending!==p||p.attempt!==attempt)return;
      const latest=this.ports.snapshot();
      if(latest.revision!==revision){this.changed();return;}
      if(!ok||!latest.ownerCurrent||latest.text!==text||!this.ports.current(text)){this.finish(p,false);return;}
      this.finish(p,true,text);
    }).catch(()=>{if(this.pending===p&&p.attempt===attempt)this.finish(p,false);});
  }
  cancel():void{if(this.pending)this.finish(this.pending,false);}
  private finish(p:Pending,accepted:boolean,text?:string):void{
    if(this.pending!==p)return;this.pending=null;
    if(p.timer!==null)clearTimeout(p.timer);if(p.look)clearTimeout(p.look);p.signal.removeEventListener('abort',p.abort);
    try{p.resolve(accepted&&text!==undefined&&p.commit(text));}catch(error){p.reject(error);}
    finally{p.attempt?.abort();}
  }
}

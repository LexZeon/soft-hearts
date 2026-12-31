// 声音's wiring: every finished reply is read, or leaves one reason (2026-12-21, docs/claude/2026-12-21-reading-settled.md). The judging and the
// late reading behind the ledger (electron/voice/reading-ledger.ts), and the two window facts that reach it. The two handlers were moved here
// from electron/wiring/voice-wiring.ts (that file stays under the 40 KB limit); what they read comes in through `links`, read when called.
// No module-level side effects.
import type { BrowserWindow } from 'electron';
import { overdueVerdict, REPLY_READ_LIMIT, type CompletedReplySpeech, type ReadingJob, type ReadingLedger } from '../voice';
import type { ReadingSteps } from '../voice';
import type { VoiceCallHost } from '../voice/voice-call/host';
import type { ReplySpeechStyles } from '../mood';
import type { PartIpc } from './ipc-wiring';
import type { VoiceNeeds } from './voice-wiring';
import { herHere, windowPresenceFacts } from '../../shared/foundation/step-away';

export interface ReadingSettlementLinks {
  needs: Pick<VoiceNeeds, 'store' | 'pet' | 'controls' | 'unbound'> & { readonly journalExtras: { readonly readingLedger?: ReadingLedger } }; // no-pet-ok: the wiring's own name for the companion window
  /** She is here: shown, or only minimized (electron/wiring/stage-window-wiring.ts herHereNow). */
  here(): boolean;
  plan: CompletedReplySpeech;
  windows(): BrowserWindow[];
  styles: Pick<ReplySpeechStyles, 'resolveStyle' | 'ownerOf' | 'refused' | 'expected'>;
  voiceCall: Pick<VoiceCallHost, 'on'>;
  /** A line of hers is being made or sounds (the speech runtime and the windows' playback). */
  sounding(): boolean;
  speechScope(replyId?: string): string;
  /** What is being made for this reply in this window ends. */
  cancelSpeech(owner: number, id: string): void;
  /** Her voice for a line in her mood now (the reply's own was lost). */
  freezeNow(sender: number, id: string, owner?: string): void;
}

const alive = (win: BrowserWindow | null | undefined): win is BrowserWindow => !!win && !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isCrashed();

/** The window that reads a late reply: the one that was to read it, or another that is alive (the companion only while she is here: shown, or only minimized; not from the tray). */
export function lateReader(links: Pick<ReadingSettlementLinks, 'needs' | 'windows'>, sender: number): BrowserWindow | null {
  const { pet, controls } = links.needs; // no-pet-ok: the wiring's own name for the companion window
  const own = links.windows().find(win => win.webContents.id === sender);
  if (alive(own)) return own;
  if (alive(controls)) return controls;
  return alive(pet) && herHere(windowPresenceFacts(pet)) ? pet : null; // no-pet-ok: the wiring's own name for the companion window
}

export function wireReadingSettlement(links: ReadingSettlementLinks): void {
  const { needs, plan, voiceCall } = links;
  const scopeNow = (id: string) => { try { return links.speechScope(id); } catch { return null; } };
  needs.journalExtras?.readingLedger?.connect({
    overdue: (job, state) => overdueVerdict({ asked: state.asked, voiceOn: needs.store.current.voice.enabled, scopeSame: scopeNow(job.replyId) === job.scope,
      unreadable: plan.unreadable(job.replyId) || job.text.length > REPLY_READ_LIMIT, callSame: voiceCall.on === job.inCall, onScreen: links.here(),
      otherSounding: links.sounding() || (plan.identity()?.id ?? job.replyId) !== job.replyId, lipsOn: !!needs.unbound?.bubbleHold?.quiet(),
      waitingForBubble: plan.waitingForBubble(job.replyId) }),
    readLate: job => readLate(links, job),
    expected: job => links.styles.expected(job.replyId),
    sounding: () => links.sounding(),
    over: id => { for (const win of links.windows()) if (alive(win)) { links.cancelSpeech(win.webContents.id, id); win.webContents.send('desk:reply-speech-cancelled', id); } },
  });
}

function readLate(links: ReadingSettlementLinks, job: ReadingJob): number | null {
  const { plan, styles } = links, id = job.replyId, reader = lateReader(links, job.sender);
  if (styles.refused(id)) { plan.cancelReply(id); return null; } // a receipt that would now spend money is not read late either
  if (!reader) return null;
  const sender = reader.webContents.id;
  try { styles.resolveStyle(sender, id, job.scope); } catch { links.freezeNow(sender, id, styles.ownerOf(id) ?? undefined); }
  // The same plan as a reply that streams, all at once: whatever was stuck in the old one is dropped here, and each sentence still waits for
  // her bubble, its own lease and its one claim.
  const fence = plan.beginCommit(sender, id, job.scope);
  plan.append(fence, job.text);
  if (!plan.record(sender, id, job.scope, job.text, { prefix: true, fence })) return null;
  reader.webContents.send('desk:reply-read-late', id);
  return sender;
}

export interface ReplyFactLinks {
  needs: Pick<VoiceNeeds, 'store' | 'pet' | 'unbound'> & { readonly journalExtras: { readonly readingLedger?: ReadingLedger; readonly readSteps?: Pick<ReadingSteps, 'at'> } }; // no-pet-ok: the wiring's own name for the companion window
  completedReplySpeech: CompletedReplySpeech;
  windows(): BrowserWindow[];
  voiceCall: Pick<VoiceCallHost, 'addOn' | 'sentenceHeard'>;
  speechScope(replyId?: string): string;
  /** I-304: a window painted the last character of her finished reply. */
  shown?(replyId: string): void;
}

export function registerReplyFacts(ipc: PartIpc, links: ReplyFactLinks): void {
  const { scopedHost } = ipc, { needs, completedReplySpeech, windows, voiceCall, speechScope } = links;
  const { store, pet } = needs; // set before the ready chain registers and not replaced later (as voice-wiring.ts reads them); no-pet-ok: the wiring's own name for the companion window
  // I-165: the reading window's facts about the sentence being heard; her full-screen bubble shows it then (electron/unbound/bubble-hold.ts).
  // Display timing only: it can only show her own reply's held text sooner (never read, synthesize or prove anything); another id changes nothing.
  // I-197: a sentence's 'start' also ends that call reply's add-on window (only ever makes the next line go through the barge-in gate sooner).
  scopedHost('noteReplySpeechHeard', (sender, id, index, phase) => {
    if (!windows().some(win => win.webContents.id === sender) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id)
      || !Number.isInteger(index) || index < -1 || index > 127 || (phase !== 'start' && phase !== 'end' && phase !== 'skip' && phase !== 'over' && phase !== 'slow' && phase !== 'held' && phase !== 'shown')) return;
    if (phase === 'shown') { links.shown?.(id); return; } // I-304: all of it is on screen; nothing about her voice
    if (phase === 'slow') { needs.unbound?.bubbleHold?.slow(id); voiceCall.addOn.readable(id); return; } // device slow: her bubble stops waiting, so in a call her words are there to read (2026-12-30)
    if (phase === 'held') { needs.journalExtras?.readingLedger?.asked(id); return; } // the window has the whole reply and reads it once its words are on screen
    if (phase === 'start') needs.journalExtras?.readingLedger?.heard(id); // 2026-12-21: it is being read (electron/voice/reading-ledger.ts)
    if (index >= 0 && (phase === 'start' || phase === 'end' || phase === 'skip')) needs.journalExtras?.readSteps?.at(id, phase === 'start' ? 'sounding' : 'heard', index); // 2026-12-24
    completedReplySpeech.noteHeard(id, index, phase); // L-03: once the last sentence ended, a cut by id has nothing left to reach
    const hold = needs.unbound?.bubbleHold;
    if (phase === 'over') hold?.release(id, 'over'); else if (index >= 0) hold?.heard(id, index, phase);
    if (phase === 'start' && index >= 0) voiceCall.addOn.voiced(id); // I-197: her voice started: a line now is talking over her again
    voiceCall.sentenceHeard(id, index, phase); // I-204: where her voice is in a call reply (the cut point, the echo window)
  }, false);
  scopedHost('acknowledgeReplySpeechReady', async (sender, id) => {
    if (sender !== pet?.webContents.id || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) // no-pet-ok: the wiring's own name for the companion window
      throw new Error('回复呈现准备身份无效。');
    const scope=speechScope(id),identity=completedReplySpeech.identity();
    if(identity?.id===id&&completedReplySpeech.isPrefixReply(identity.owner,id,scope)){
      const fence=await completedReplySpeech.waitForCommit(identity.owner,id,scope);
      return !!fence&&store.current.voice.enabled&&sender===pet?.webContents.id&&scope===speechScope(id) // no-pet-ok: the wiring's own name for the companion window
        &&completedReplySpeech.markPresentationReady(id,scope,fence);
    }
    return store.current.voice.enabled && completedReplySpeech.markPresentationReady(id, speechScope(id));
  }, false);
}

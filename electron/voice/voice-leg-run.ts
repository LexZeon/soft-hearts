/**
 * One spoken leg of a call or of voice input, from the sentence to her reply: the chat slot, the companion's turn, what the leg is told,
 * the stream from her process, and how it ends (complete, superseded by more words, dropped for an add-on, stopped). Moved out of
 * ./voice-chat-host.ts unchanged (2026-12-25, size limit), which keeps the capture, the utterance's settlement and its state.
 */
import type { ChatMessage } from '../../shared/foundation/chat';
import type { CallOfferTurn } from './call-offers';
import type { RelaxedChat } from '../brain';
import type { VoiceCompanionLeg } from './voice-companion';
import type { VoiceTextCompletion, VoiceTextLeg } from './voice-text-continuation';
import { CallBeats } from './voice-call/beats'; // 边说边演: her markers never reach a spoken leg; in a call the beats are played too
import { voiceAddOnNote, voiceContinuationNote, voiceMergedNote } from './voice-notes';
import type { VoiceSegmentLook } from './voice-chat-host-ports';
import { legMessages, startWindow, toneLineOf, voiceLegTask, windowLead } from './voice-leg-task';
import type { VoiceChatHost } from './voice-chat-host';
import { hadBegun } from './voice-said';

export async function runVoiceLeg(host: VoiceChatHost, leg: VoiceTextLeg, signal: AbortSignal, emit: (text: string) => void): Promise<VoiceTextCompletion> {
  const capture = host.captureValue;
  if (!capture || leg.epoch !== capture.binding.epoch || !host.current(capture)) throw Error('语音上下文已改变。');
  let thought = host.ports.early?.claim(leg, capture) ?? null; // I-257: thought at the user's pause, for these very words
  const addOn = host.ports.addOn; addOn?.handed(leg.replyId, capture.owner); // I-197: handed over; open until her voice starts (in a call)
  const controller = new AbortController(), abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort();
  let reserved = false;
  let group = host.groups.get(leg.groupId), turn: VoiceCompanionLeg | undefined, offers: CallOfferTurn | undefined, callNote = '', callStyle = '', streaming = false;
  let look: VoiceSegmentLook | null = null, beats: CallBeats | null = null, ended = 'error', started = false; // 边说边演: made once this leg knows whether it is read in a call
  try {
    await host.effects;
    signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。');
    if (host.handover.switching && capture.arriving) { await host.handover.arrived(signal); if (!host.current(capture)) throw Error('语音上下文已改变。'); } // I-298: to nobody before the switch has settled
    const reserve = () => host.ports.reserveChat(leg.replyId, controller, capture.sender);
    const wait = capture.moved || host.ports.replyElsewhere?.() === true; // 2026-12-26: someone else's reply is waited for (./voice-chat-slot.ts), it is no failure
    if (!(wait ? await host.handover.slot(reserve, signal) : reserve())) throw Error('上一轮回复尚未结束。');
    reserved = true; capture.moved = false; signal.throwIfAborted();
    host.ports.userTurn(); // A new accepted human voice turn supersedes older text choices.
    // I-161: the look starts now (decision first, then any capture) and runs while the segment is set up; awaited before it is written.
    try { look = host.ports.look?.(leg.canonicalUserText) ?? null; } catch { look = null; }
    if (!group) {
      let speaker: 'visitor' | undefined; try { speaker = host.ports.speaker?.(); } catch { speaker = undefined; } // I-135, as in typed chat
      const begun = host.ports.companion().beginVoiceGroup(leg.groupId, leg.canonicalUserText, capture.settings.persona, speaker ? { speaker } : {});
      // I-161: right after the reaction judge took the words (its one haiku call carries the senses question), before anything is awaited.
      host.ports.senses?.turn({ groupId: leg.groupId, text: leg.canonicalUserText, owner: capture.owner, scope: capture.binding.captureSessionId, covered: look?.covered?.() ?? [] });
      const created = await begun;
      if (controller.signal.aborted || !host.current(capture)) { await created.finish('stopped'); throw Error('语音上下文已改变。'); }
      const from = startWindow(host.ports, leg.groupId, host.history, capture);
      group = { turn: created, capture, text: '', replyId: leg.replyId, allowSpeech: false, ...from, base: structuredClone(from.messages), answered: [] };
      if (from.long) group.lead = windowLead(host.ports, leg.groupId, leg.canonicalUserText, speaker); // 2026-12-01: read with the window (docs/claude/2026-12-01-call-cold-turns.md)
      host.groups.set(leg.groupId, group);
      await host.ports.ambient()?.acceptUserTurn(leg.groupId, leg.canonicalUserText);
      try { callNote = host.ports.turnNote?.() ?? ''; } catch { callNote = ''; }
      group.note = callNote = speaker ? '' : callNote; // I-135: it was for the user
      if (!host.current(capture)) throw Error('语音上下文已改变。');
    } else { callNote = group.note ?? ''; await group.turn.extend(leg.canonicalUserText); }
    controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。');
    // I-197: a line heard before this request is written joins it (one request with both lines); later ones stop it once written.
    const joined = addOn?.open(leg.replyId) ? host.pipeline.absorb(leg.replyId) : undefined;
    if (joined) { leg = joined; addOn!.absorbed(leg.replyId); await group.turn.extend(leg.canonicalUserText); controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。'); }
    host.ports.cancelProactive();
    const active = group, absorbed = !!joined, held = () => addOn?.open(leg.replyId) === true || addOn?.beginning?.(leg.replyId) === true;
    try { offers = host.ports.callOffers?.begin(leg.canonicalUserText); } catch { offers = undefined; } // a failure costs the button, never the reply
    if (thought) thought = host.ports.early!.claim(leg, capture); // I-257: still these words (a line may have joined), this call, the switch
    turn = await active.turn.beginLeg(leg, text => { beats?.shown(text); host.ports.senses?.firstChar(leg.groupId); addOn?.firstChar(leg.replyId, streaming); if (streaming) host.ports.callSpeech!.delta(leg.replyId, text); active.text += text; emit(text); }, // 边说边演: the beats before these words go first
      { ...(offers?.settingProposal ? { settingProposal: offers.settingProposal } : {}), holdArchive: held, ...(thought ? { held: thought.leg } : {}) }); // I-197: archived once her voice starts
    if (thought && !turn.early) host.ports.early!.settle(thought.id, false); // I-257: she would be told something else now
    controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。');
    active.text = ''; active.replyId = leg.replyId; active.allowSpeech = false;
    if (host.cutPlaces.size >= 64) host.cutPlaces.delete(host.cutPlaces.keys().next().value!);
    host.cutPlaces.set(leg.replyId, { scope: active.turn.scope, turnId: active.turn.id, base: turn.base }); // where this leg's text sits in the archived reply (fileCut)
    if (look) { await look.ready; controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。'); }
    // I-091 step 4: in a call the leg is read sentence by sentence while it streams (and gets the spoken-style lines).
    try { callStyle = host.ports.callStyle?.() ?? ''; } catch { callStyle = ''; }
    const toneLine = toneLineOf(host.tones.splice(0)); // I-100: how the user's voice sounded, a hint she may ignore
    try { streaming = !!host.ports.callSpeech?.begin({ owner: capture.owner, sender: capture.sender, replyId: leg.replyId, scope: capture.scope, userText: leg.canonicalUserText }); } catch { streaming = false; }
    beats = new CallBeats(host.ports.speechBeats, streaming, speechBeats => { if (host.current(capture) && !controller.signal.aborted) host.event(capture, { type: 'beats', groupId: leg.groupId, replyId: leg.replyId, speechBeats }); }, { id: leg.groupId, scope: active.turn.scope, said: leg.canonicalUserText });
    if (streaming) { if (host.streamed.size >= 64) host.streamed.delete(host.streamed.values().next().value!); host.streamed.add(leg.replyId); }
    host.event(capture, { type: 'start', groupId: leg.groupId, replyId: leg.replyId }); started = true;
    let speechNote = ''; try { speechNote = host.ports.speechNote?.() ?? ''; } catch { speechNote = ''; }
    const personaHead = turn.persona + callNote + callStyle + speechNote + beats.sentence(); // 边说边演: the one line, only in a call and only while the switch is on
    const afterDrop = active.addOn === true && leg.merged; active.addOn = false; // I-197: one line, nothing about a shown part (nothing was heard)
    const personaTail = (offers?.note ?? '') + toneLine + (afterDrop || absorbed ? voiceAddOnNote(leg.priorUserText)
      : leg.priorUserText ? (leg.merged ? voiceMergedNote : voiceContinuationNote)(leg.priorUserText) : '');
    // I-161: the frames go only while this segment is still live in this very capture (a call that ended, a cancelled segment: none),
    // and the line about them is read with them, where the message is written, so it tells what Claude actually gets.
    const segment = look, frames = () => segment && !controller.signal.aborted && host.current(capture) ? segment.dataUrls() : [];
    const persona = () => { let note = ''; try { note = segment?.note() ?? ''; } catch { note = ''; } return personaHead + note + (host.ports.senses?.note({ replyId: leg.replyId, scope: capture.binding.captureSessionId, text: leg.inputText }) ?? '') + personaTail; }; // I-161: a finished look's facts
    // I-161 A: the session keeps this segment's frames until hang-up only when all of them are small 「发图片」 frames (electron/brain/call-glances.ts).
    const callGlance = segment?.glanceOnly && segment.glanceStill && segment.pastNote ? { glanceOnly: () => frames().length > 0 && segment.glanceOnly!(),
      still: () => segment.glanceStill!(), past: (now: boolean) => segment.pastNote!(now) } : undefined;
    const messages = legMessages(leg.replyId, active, (active.led ? '' : active.lead ?? '') + leg.inputText);
    active.led = true;
    host.event(capture, { type: 'continuation', groupId: leg.groupId, replyId: leg.replyId,
      state: leg.merged ? 'merged' : leg.kind === 'continuation' ? 'continuation' : 'request' });
    const language = host.ports.languageProfile(), live = turn;
    let relaxed: RelaxedChat | null = null; // I-139: read once per leg; a failing reader counts as off
    try { relaxed = host.ports.relaxedChat?.() ?? null; } catch { relaxed = null; }
    // 边说边演 (docs/claude/2026-11-20-speech-beats-2-4.md, leftovers 2026-11-20): her warm process may write beat markers here too; they leave the stream
    // first, so the call's speech, her bubble, the archive and the echo check get clean words; in a call the beats are played (electron/voice/voice-call/beats.ts).
    const beatsIn = beats.input((_type, clean) => live.push(clean));
    const outcome = await host.ports.claude.stream(voiceLegTask(host.ports, { capture, replyId: leg.replyId, messages, language, persona: () => live.withCurrentRecall(persona()), frames, relaxed, once: offers?.once,
      address: live.address,
      shown: () => active.answered.find(answer => answer.replyId === leg.replyId)?.text ?? null,
      cutTold: !!callNote, refused: { visible: () => !!active.text.trim(), current: () => !controller.signal.aborted && host.current(capture) }, more: { ...(callGlance ? { callGlance } : {}), ...(live.early ? { thought: thought!.id } : {}) },
    }), controller.signal, (type, text) => { if (type === 'delta') beatsIn('delta', text); }, {
      started: (supersede, early) => {
        if (live.early) host.ports.early!.settle(thought!.id, early === true);
        if (controller.signal.aborted || !host.current(capture)) return;
        host.merges.set(leg.replyId, { capture, supersede });
        host.pipeline.turnReady(leg.replyId);
      },
    });
    host.merges.delete(leg.replyId);
    if (!controller.signal.aborted) beats.end((_type, rest) => live.push(rest)); // what the filter held for a marker that never closed
    controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。');
    const before = messages.slice(0, -1), user: ChatMessage = { role: 'user', content: messages.at(-1)!.content }; // as written (2026-12-01: with the lead)
    // I-197: an add-on came before her voice started: this leg is dropped (never read, kept on screen or archived), the next one answers both.
    let drop = outcome.superseded && held() && await addOn!.hold(leg.replyId, controller.signal, false) === 'add-on';
    if (outcome.superseded && !drop) {
      // Stopped to merge the next sentences: what it showed stays (archive and
      // Claude's context alike); no appraisal, nothing is read aloud.
      if (streaming) host.ports.callSpeech!.cancel(leg.replyId); // a call: nothing more of it is read, not even held text flushed below
      beats.cancel(); // 边说边演: and nothing more of it is played
      await turn.finish('stopped');
      active.answered.push({ replyId: leg.replyId, text: active.text }); // After finish: held text is flushed.
      active.messages = [...before, user, ...(outcome.output ? [{ role: 'assistant' as const, content: active.text }] : [])];
      ended = 'superseded';
      return { status: 'superseded', coveredThroughSeq: leg.throughSeq, hasAppraisal: false };
    }
    const completion = drop ? null : await turn.finish('complete');
    if (completion?.status === 'complete' && held()) { // written in full, her voice not started: it counts once she speaks (or an add-on drops it)
      if (streaming) host.ports.callSpeech!.complete(leg.replyId); // its last sentence may be read now
      active.whole = { replyId: leg.replyId, seq: leg.throughSeq, appraised: completion.hasAppraisal, said: () => addOn!.said?.(leg.replyId) === true }; // hung up meanwhile: ./voice-said.ts
      try { drop = await addOn!.hold(leg.replyId, controller.signal, streaming) === 'add-on'; } finally { active.whole = undefined; }
      controller.signal.throwIfAborted(); if (!host.current(capture)) throw Error('语音上下文已改变。');
    }
    if (drop || !completion) {
      if (streaming) host.ports.callSpeech!.cancel(leg.replyId);
      beats.cancel();
      const chars = turn.discard();
      if (!completion) await turn.finish('stopped');
      active.text = ''; active.addOn = true; active.answered.push({ replyId: leg.replyId, text: '' });
      active.messages = [...before, user, ...(outcome.output ? [{ role: 'assistant' as const, content: '' }] : [])]; // Claude's record of it reads '' (shown)
      host.dropped.add(leg.replyId); if (host.dropped.size > 64) host.dropped.delete(host.dropped.values().next().value!);
      addOn!.dropped(leg.replyId, chars);
      ended = 'superseded';
      return { status: 'superseded', coveredThroughSeq: leg.throughSeq, hasAppraisal: false };
    }
    turn.commit(); active.note = '';
    ended = completion.status;
    if (completion.status === 'complete') beats.complete(active.text, active.turn.scope, active.answered.length ? null : leg.groupId); else beats.cancel(); // 边说边演: filed once per utterance (the first leg's words are the ones its positions fit)
    if (streaming) { if (completion.status === 'complete') host.ports.callSpeech!.complete(leg.replyId); else host.ports.callSpeech!.cancel(leg.replyId); }
    active.answered.push({ replyId: leg.replyId, text: active.text });
    active.messages = [...before, user, { role: 'assistant', content: active.text }];
    if (offers && completion.status === 'complete') try { host.ports.callOffers!.offer(offers, capture.sender, leg.replyId, turn.settingProposal(), turn.wantsSetting?.(), active.text, segment?.dataUrls().length); } catch { /* the reply stands without the button */ }
    return completion;
  } catch (error) {
    beats?.cancel();
    // A lost Claude (not a stop) is told before the call ends, on the typed line's road: her words, once, one incident.
    if (started && !controller.signal.aborted && host.current(capture)) try {
      const stream = host.ports.replyFailed?.(leg.replyId, error);
      if (stream) host.event(capture, { type: 'failed', groupId: leg.groupId, replyId: leg.replyId, stream });
    } catch { /* the call still ends and says so */ }
    if (streaming) try { host.ports.callSpeech!.cancel(leg.replyId); } catch { /* reading only */ }
    try { if (turn) await turn.finish(controller.signal.aborted ? 'stopped' : 'error'); }
    finally {
      if (host.current(capture)) {
        const draft = host.drafts.get(leg.groupId);
        if (!hadBegun(host, group, leg.replyId)) host.event(capture, { type: 'draft', groupId: leg.groupId, text: draft?.text ?? leg.canonicalUserText });
        host.event(capture, { type: 'fault' });
        queueMicrotask(() => { if (host.captureValue === capture) host.revoke('stop-generation', false, 'reply'); });
      }
    }
    ended = controller.signal.aborted ? 'stopped' : 'error';
    return { status: ended as 'stopped' | 'error', coveredThroughSeq: 0, hasAppraisal: false };
  } finally {
    signal.removeEventListener('abort', abort);
    look?.drop(); // I-161: this segment's frames are forgotten for good (never another segment's, never another call's)
    host.ports.senses?.done({ groupId: leg.groupId, replyId: leg.replyId, status: ended, text: group?.text ?? '' }); // and its carried facts
    if (thought) host.ports.early!.settle(thought.id, false); // nothing of it was used (no-op once it was)
    host.merges.delete(leg.replyId); addOn?.done(leg.replyId); // I-197: this leg's window ends with it
    if (streaming) try { host.ports.callSpeech!.cancel(leg.replyId); } catch { /* no-op once completed */ }
    if (reserved) host.ports.releaseChat(leg.replyId); // The real provider/archive promise has settled.
    host.ports.activityChanged();
  }
}

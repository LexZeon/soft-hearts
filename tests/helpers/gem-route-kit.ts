// soft hearts gem: a stand-in for the agy engine that only records what it was asked (the routing tests: with a Gemini key stored, nothing
// that could start agy may reach it). It never starts anything.
import type { ChatEngine } from '../../electron/brain/chat-slot/engine';

export function idleAgyEngine(): { engine: ChatEngine; calls: string[] } {
  const calls: string[] = [];
  const engine: ChatEngine = {
    get active() { return true; },
    async stream() { calls.push('stream'); throw new Error('agy must not run'); },
    async continueReply() { calls.push('continueReply'); return null; },
    regroup() { calls.push('regroup'); return false; },
    prewarm(why) { calls.push(`prewarm:${why ?? ''}`); },
    noteVisible(visible) { calls.push(`noteVisible:${visible}`); },
    close(reason) { calls.push(`close:${reason ?? ''}`); },
    forgetCharacter(id) { calls.push(`forgetCharacter:${id ?? ''}`); },
    forgetFrames() { calls.push('forgetFrames'); },
    holdWarm(on) { calls.push(`holdWarm:${on}`); },
    reportedModel() { return null; },
    dispose() { calls.push('dispose'); },
  };
  return { engine, calls };
}

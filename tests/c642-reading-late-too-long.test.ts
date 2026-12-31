// c642 24 (docs/claude/2026-12-25-audit-c642-643-reading.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wireReadingSettlement, type ReadingSettlementLinks } from '../electron/wiring/reading-settlement-wiring';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';

// reading-overdue.ts: unreadable means "longer than a reading may be, or no safe way to cut it into sentences".
// A reply read whole (how: 'voice', e.g. speech input) is never in CompletedReplySpeech, so plan.unreadable(id) is false;
// the wiring still calls it readable and attempts a late reading of a reply over the 6000-character limit.
test('a late reply longer than the 6000-character reading limit is judged too-long, not read late', () => {
  let host: any = null;
  const sent: Array<[string, string]> = [];
  const plan = new CompletedReplySpeech(undefined, { follow: () => true });
  const links: any = {
    // no-pet-ok: the wiring's own name for the companion window
    needs: { store: { current: { voice: { enabled: true } } }, pet: null, controls: null, unbound: null,
      journalExtras: { readingLedger: { connect: (h: any) => { host = h; } } } },
    here: () => true, plan,
    windows: () => [{ isDestroyed: () => false, webContents: { id: 8, isDestroyed: () => false, isCrashed: () => false,
      send: (channel: string, id: string) => sent.push([channel, id]) } }],
    styles: { resolveStyle: () => { throw new Error('no style'); }, ownerOf: () => null, refused: () => false, expected: () => {} },
    voiceCall: { on: false }, sounding: () => false, speechScope: () => 'scope',
    cancelSpeech() {}, freezeNow() {},
  };
  wireReadingSettlement(links as ReadingSettlementLinks);
  const job = { replyId: 'r', sender: 8, scope: 'scope', text: '长'.repeat(6001), how: 'voice' as const, inCall: false };
  const verdict = host.overdue(job, { asked: false, elapsedMs: 0 });
  assert.equal(verdict, 'too-long', `verdict ${verdict}`); // the ledger reads late only what is judged 'read' (electron/voice/reading-ledger.ts)
  assert.deepEqual(sent, []);
});

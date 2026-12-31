// Round 3D (Codex T-1962, taken over by Claude; Codex's six groups): the host and the small window together. Her wave was accepted and its clip
// is still loading when a new conversation begins with the same character. The real CompanionService (a temporary folder) publishes her mood
// with her conversation's key (stamped by the mood host itself since round 3E), as the mood publish does, into a real WindowMotions on the shipped Gene. Groups: nothing changes (the
// control); a new conversation called directly; the same with the next reply beginning after it; another character; the user's entry (the
// chat window clears first: its speech beats are cancelled, then the host starts the new conversation); and the window clearing when the
// host's 'desk:chat-reset' reaches it after the new conversation. In every group but the control the wave is withdrawn before its clip comes
// back, answered once, and a late cue of the old reply never asks for a clip in the new conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import { HER_ACTION_DETAILS } from '../shared/actions/her-actions';
import type { ProviderConfig } from '../shared/foundation/settings';
import { motionsStage, type MotionsStage } from './helpers/window-motions-stage';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GENE = '角色名称：Gene', AOI = '角色名称：小葵';
const GONE = `busy/dropped/${HER_ACTION_DETAILS.turnGone}`;
type Group = 'same' | 'new' | 'next' | 'role' | 'clear' | 'channel';

async function group(kind: Group): Promise<{ told: string[]; asked: string[] }> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-3d-window-'));
  let stage: MotionsStage | null = null;
  const service = new CompanionService(directory, view => { stage?.mood(view); }); // as the mood publish sends it (the key is in every view: round 3E)
  try {
    await service.load(); wireConversationKey(service);
    await service.context('gene', provider, GENE);
    stage = await motionsStage(service.mood.get());
    const s = stage;
    s.motions.speechBeatsReleased('new', 'first'); // her reply began on the page
    await s.wave('cue-first', 'first');
    assert.deepEqual(s.asked, ['cue-first'], `${kind}: the wave was accepted and asks for its clip (loading)`);
    if (kind === 'clear') s.motions.speechBeatsReleased('cancelled'); // the chat window clears first (clearChat cancels the speech beats)
    if (kind === 'role') await service.context('aoi', provider, AOI);
    else if (kind !== 'same') await service.newConversation();
    if (kind === 'channel') s.motions.speechBeatsReleased('cancelled'); // 'desk:chat-reset' reaches the window: it clears
    if (kind === 'next') s.motions.speechBeatsReleased('new', 'second');
    const told = s.reports.map(x => `${x.status}/${x.how}/${x.detail}`);
    await s.wave('late-first', 'first'); // a late cue of the old reply
    if (kind === 'next') await s.wave('cue-second', 'second'); // the new conversation's own reply goes on
    return { told, asked: [...s.asked] };
  } finally {
    stage?.close();
    await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true });
  }
}

test('the control: nothing changes, the wave still loads and nothing is answered yet', async () => {
  const r = await group('same');
  assert.deepEqual(r.told, [], 'the wave is still on its way');
  assert.equal(r.asked[0], 'cue-first');
});

for (const kind of ['new', 'next', 'role', 'clear', 'channel'] as const) {
  test(`${kind}: the loading wave is withdrawn before its clip comes back, answered once; the old reply never starts in the new conversation`, async () => {
    const r = await group(kind);
    assert.deepEqual(r.told, [GONE], 'one answer: she is already answering the next thing');
    assert.deepEqual(r.asked, kind === 'next' ? ['cue-first', 'cue-second'] : ['cue-first'], 'the late cue of the old reply asks for nothing');
  });
}

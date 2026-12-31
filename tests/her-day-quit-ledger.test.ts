// Normal quit, real releaseProfile and flushHerDays from electron/wiring/memory-cleanup-wiring.ts.
// The visitor filter upstream of noteInteraction is exercised by visitor-private-lines.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { liveRecording } from '../electron/memory/her-day/wiring';
import { UserProfileStore } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { apart } from '../electron/foundation/quit-wait/apart';
import { wiringDeclaration } from './helpers/wiring-source';
import { FIRST, SECOND, makeWorld } from './her-day-host-support';

const on = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const code = ts.transpileModule(['releaseProfile', 'flushHerDays'].map(name => wiringDeclaration(name)).join('\n'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

for (const mode of ['keep', 'off', 'off-in-flight', 'unknown', 'switch-in-flight', 'removed', 'clearing', 'own-off'] as const) {
  test('normal quit with an interaction since the last ledger save: ' + mode, async () => {
    let management: UserProfileManagement | undefined;
    const scope = { characterId: FIRST, providerScope: 'claude:default' };
    let shown: typeof scope | null = scope;
    const w = makeWorld({ knobs: on, gate: () => liveRecording(() => management?.get()?.enabled ?? null, on) });
    const store = new UserProfileStore(path.join(w.dir, 'user-profiles'));
    try {
      management = new UserProfileManagement(store, () => {}, () => shown);
      await management.activate(scope);
      store.setEnabled(true);
      await store.settled();
      assert.equal(w.host.enabled(), true);
      if (mode === 'own-off') assert.equal((await w.host.setDayEnabled(FIRST, false)).ok, true);
      await w.host.flush();
      w.host.noteInteraction(FIRST, 'pat', w.state.now);
      assert.equal(w.host.core.isDirty(FIRST), mode !== 'own-off');
      assert.deepEqual(w.host.store.ledger(FIRST).interactions, []);
      if (mode === 'off') store.setEnabled(false); // before the clock has noticed
      if (mode === 'unknown') shown = null;
      if (mode === 'removed') w.state.exists.delete(FIRST);
      const cleared = mode === 'clearing' ? w.host.store.clearDays(FIRST) : undefined;
      const env = { userProfileSource: { clear() {} }, diaryWriter: null, herNote: null, movingMemory: null,
        reviewWriter: null, herDayWorld: null, userProfileManagement: management, disposeByEar() {},
        textMemorialHost: null, herDay: w.host, moments: null, apart, flushSaid: async () => {}, flushReminderFiles: async () => {}, settleWithin: async (work: Promise<unknown>) => { await work; } };
      const quit = new Function(...Object.keys(env), code + '\nreturn { releaseProfile, flushHerDays };')(...Object.values(env));
      quit.releaseProfile();
      if (mode === 'off-in-flight' && management.get()) store.setEnabled(false);
      if (mode === 'switch-in-flight') shown = null;
      w.host.noteInteraction(FIRST, 'feed', w.state.now); // no new admission once quit starts
      await quit.flushHerDays();
      await cleared;
      assert.equal(management.get(), null);
      shown = scope;
      assert.equal(management.get(), null);
      const reopened = makeWorld({ directory: w.dir });
      assert.deepEqual(reopened.host.store.ledger(FIRST).interactions, mode === 'keep' ? [{ at: w.state.now, kind: 'pat' }] : []);
      assert.deepEqual(reopened.host.store.ledger(SECOND).interactions, []);
      if (mode !== 'keep') assert.equal(w.files().some(name => name.endsWith('.ledger.json')), false);
    } finally {
      management?.dispose();
      await store.settled();
      await w.host.store.flush();
      w.cleanup();
    }
  });
}

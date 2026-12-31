// c639-11: 撤回 takes back only what that call changed. What was changed again since stays, and the answer says which.
import test from 'node:test';
import assert from 'node:assert/strict';
import { characterTools } from '../electron/safety/agent-channel/tools/characters';
import { createToolContext } from '../electron/safety/agent-channel/tools/common';
import { DISPOSITION_IDS, type Dispositions } from '../shared/mood';

type Undo = { run(guard: () => void): Promise<unknown> };
const derived = Object.fromEntries(DISPOSITION_IDS.map((id, i) => [id, 10 + i])) as unknown as Dispositions;

function world() {
  let stored: Dispositions | null = null;
  const view = () => ({ characterId: 'A', values: { ...(stored ?? derived) }, stored: !!stored, derived, items: [] });
  const bridge = {
    characters: () => ({ activeId: 'A', cards: [{ id: 'A', name: 'A' }] }),
    reactionDispositions: view,
    setReactionDispositions: async (values: Partial<Dispositions> | null) => {
      const before = stored ? { ...stored } : null;
      stored = values === null ? null : { ...(stored ?? derived), ...values };
      return { ...view(), before };
    },
  };
  const tool = characterTools(createToolContext(bridge as never, { platform: 'linux' })).find(item => item.name === 'set_reaction_dispositions')!;
  return { view, set: bridge.setReactionDispositions, run: async (input: Record<string, unknown>) => {
    let undo: Undo | undefined;
    await tool.run(await tool.prepare!(tool.validate(input)), { check() {}, unchanged() {}, offerUndo(offer: Undo) { undo = offer; } } as never);
    return undo!;
  } };
}

test('six dispositions: nothing changed since, the undo puts back exactly what was there (the card\'s own again)', async () => {
  const w = world(), undo = await w.run({ shy: 90, lively: 80 });
  assert.equal(await undo.run(() => {}), undefined);
  assert.equal(w.view().stored, false);
});

test('six dispositions: what the user moved since stays, the rest of that change is taken back, and the note names it', async () => {
  const w = world(), undo = await w.run({ shy: 90, lively: 80 });
  await w.set({ shy: 55, clingy: 66 });
  const answer = await undo.run(() => {}) as { note: string };
  assert.deepEqual([w.view().values.shy, w.view().values.clingy, w.view().values.lively], [55, 66, derived.lively]);
  assert.match(answer.note, /只撤回了一部分/u);
});

test('six dispositions: everything of that change moved since, nothing is taken back and it says so', async () => {
  const w = world(), undo = await w.run({ shy: 90 });
  await w.set({ shy: 55 });
  await assert.rejects(() => undo.run(() => {}), /没有撤回/u);
  assert.equal(w.view().values.shy, 55);
});

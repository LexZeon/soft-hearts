import type { SkinnedMesh } from 'three';
import { prepareBoneCapsules, setBodyCapsuleSource } from '../../foundation/body-capsules';
import { prepareOwnBoneCapsules } from '../../foundation/capsule-batches';
import type { StandardBody } from '../model/standard-body';
import { standardOwnerOf } from '../model/standard-capsules';

/** Lets the page go on, then comes straight back. Not a timer: in a covered or minimized window the browser gives those once a second, after five minutes once a minute, and the model would not come. */
const nextTask = (): Promise<void> => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

// This is part of loading a new model, before it can be picked. A press therefore cannot
// join an unfinished job, trigger another fit, or bind a pull rig for an abandoned swap.
async function duringLoad<T>(steps: Generator<void, T>, current: () => boolean): Promise<T | null> {
  let until = performance.now() + 6;
  while (current()) {
    const result = steps.next();
    if (result.done) return current() ? result.value : null;
    if (performance.now() >= until) {
      await nextTask();
      until = performance.now() + 6;
    }
  }
  return null;
}

export async function prepareWindowCapsules(mesh: SkinnedMesh, standard: StandardBody | null, current: () => boolean): Promise<boolean> {
  try {
    if (standard) {
      const complete = await duringLoad(prepareOwnBoneCapsules(standard.model.meshes), current);
      if (!complete || !current()) return false;
      standard.prepareFit(() => {
        const owner = standardOwnerOf(standard.specs);
        return complete(mesh).map(({ bone, a, b, r, reach }) => ({ bone: owner(bone), place: bone, a, b, r, reach }));
      });
    } else {
      const fitted = await duringLoad(prepareBoneCapsules(mesh), current);
      if (!fitted || !current()) return false;
      // MMD fits use inverse bind matrices only. The moving ends are still placed by StagePull at each hit.
      setBodyCapsuleSource(mesh, () => fitted);
    }
  } catch {
    if (!current()) return false;
    // As in StagePull.bind, a malformed fit must not prevent the figure from appearing.
    // Keep its empty result rather than repeating a failed scan on the first pointer event.
    if (standard) standard.prepareFit(() => []);
    else setBodyCapsuleSource(mesh, () => []);
  }
  return true;
}

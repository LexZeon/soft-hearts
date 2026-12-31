// ownmodel-3 (docs/claude/2026-12-26-read2-models.md): a model whose head bone has a number for a name. The check-up (haiku's checked match) knew
// which bone it was and the card said so, but her body looked only at the name, so patting and pinching her never answered. The real loader's
// measure, figure and head contact, on the bundled Gene with that one bone renamed.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SkinnedMesh } from 'three';
import { loadWindowModel, measureWindowModel } from '../src/unbound/window-mode/window-model';
import { UnboundFigure } from '../src/unbound/figure';
import * as fullScreen from '../src/unbound/figure-next';
import { headBone } from '../src/unbound/model/figure-bones';
import { probeHeadContact } from '../src/stage/head-contact';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { ModelCapabilityPanel } from '../src/stage/ModelCapabilityPanel';
import { loadPublicGeneForTargets } from './public-gene-fixture';

const URL = 'asset://own/numbered.pmx', KEY = 'c'.repeat(64), ODD = 'bone_012';
class ElementStub { children: unknown[] = []; dataset = {}; textContent = ''; className = ''; append(...nodes: unknown[]) { this.children.push(...nodes); } remove() {} setAttribute() {} addEventListener() {} }
const refuse = async (): Promise<never> => { throw new Error('not in this test'); };
async function numbered(): Promise<{ mesh: SkinnedMesh; index: number }> {
  const { mesh } = await loadPublicGeneForTargets(), index = mesh.skeleton.bones.findIndex(bone => bone.name === '頭');
  mesh.skeleton.bones[index]!.name = ODD;
  return { mesh, index };
}
async function load(stored: { profile: unknown; haiku: unknown } | null) {
  const { mesh, index } = await numbered();
  let saved: unknown = null;
  const loaded = await loadWindowModel(URL, { host: { isBehaviorModelSupported: async () => false, getModelProfile: async () => ({ modelKey: KEY, modelUrl: URL, profile: stored?.profile ?? null, haiku: stored?.haiku ?? null, motionFits: null }),
    saveModelProfile: async (_key: string, profile: unknown) => { saved = JSON.parse(JSON.stringify(profile)); return true; }, resolveChatGesture: refuse, resolveHerAction: refuse, reportHerAction: async () => {}, getBehaviorBodyPlan: refuse,
    resolveBehaviorBody: refuse, resolveBehaviorMotion: refuse, resolveHerLifeMotion: refuse, getRestStand: async () => null } as never, current: () => true, idle: Promise.resolve(null), random: () => 0.5, breath: 0.5,
    loadMmd: async () => ({ mesh, textures: Promise.resolve() }), log: () => {} } as never);
  assert.ok(loaded); await loaded.profileSaved;
  return { loaded, saved, index, mesh };
}

test('the head the check-up knows is the head her body uses, so she can be patted; nobody knows it: the card says plainly what is off', async () => {
  const first = await load(null);
  assert.equal(first.loaded.figure.head, null, 'the name alone says nothing');
  assert.ok(first.saved);
  const card = deriveModelCapabilities(first.loaded.profile!.profile);
  assert.match(says(card), /认不出她的头骨.*摸头.*捏脸/u);

  const again = await load({ profile: first.saved, haiku: { bones: { head: first.index } } });
  assert.equal(again.loaded.figure.head?.name, ODD);
  assert.ok(probeHeadContact(again.mesh, again.loaded.figure.head!, [], again.loaded.bounds.height), 'her head can be touched');
  assert.doesNotMatch(says(deriveModelCapabilities(again.loaded.profile!.profile)), /认不出她的头骨/u);
});

test('the full-screen load uses one matching card before making the figure and its touch regions', async () => {
  const first = await load(null);
  assert.ok(first.saved);
  first.loaded.body.dispose();
  for (const [modelKey, modelUrl] of [[KEY, URL], ['', URL], [KEY, URL + '.other']] as const) {
    const { mesh } = await numbered();
    let reads = 0;
    const view = { modelKey, modelUrl, profile: first.saved, record: { haiku: { bones: { head: first.index } } } };
    const check = fullScreen.readFigureCheck?.(async () => { reads++; return view; }, URL);
    await check?.lidShape;
    const measure = (check?.measure ?? measureWindowModel)(mesh, null, false);
    const figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 });
    try {
      if (modelKey && modelUrl === URL) {
        assert.equal(figure.head?.name, ODD);
        assert.ok(probeHeadContact(mesh, figure.head!, [], measure.bounds.height));
      } else assert.ok(figure.head === null, 'an unrelated model must not supply a head');
      assert.equal(reads, 1);
    } finally { figure.dispose(); }
  }
});

test('a head with its own name is never replaced by another bone', async () => {
  const { mesh } = await loadPublicGeneForTargets();
  assert.equal(headBone(mesh)?.name, '頭');
});

function says(card: ReturnType<typeof deriveModelCapabilities>): string {
  const page = globalThis as { document?: unknown }, had = page.document;
  page.document = { createElement: () => new ElementStub() };
  try {
    const root = new ElementStub(), panel = new ModelCapabilityPanel(root as unknown as HTMLElement, { preview: async () => 'cannot', setChoice: async () => {}, onError() {} });
    panel.update({ targetKey: KEY, modelKey: KEY, loaded: true, card, record: null, checking: false, settled: true, waitingForReload: false, adaptation: null } as never);
    return (panel as unknown as { status: { textContent: string } }).status.textContent;
  } finally { page.document = had; }
}

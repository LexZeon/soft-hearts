// A sample model for ./numbers.ts: a PMX through the tests' own loader, a PMD the same way (textures inert). Read only.
import { readFileSync } from 'node:fs';
import { Texture, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadPmxForTargets } from '../../../tests/public-gene-fixture';
/** PMX through the test loader; a PMD the same way. */
export async function loadModel(file: string): Promise<{ mesh: SkinnedMesh; close(): void }> {
  if (!/\.pmd$/i.test(file)) return loadPmxForTargets(file) as never;
  const { MMDParser } = await import('three/examples/jsm/libs/mmdparser.module.js' as string) as any;
  const b = readFileSync(file), data = new MMDParser.Parser().parsePmd(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), true);
  const loader = new MMDLoader() as any;
  loader.meshBuilder.materialBuilder._loadTexture = () => { const t = new Texture() as any; t.readyCallbacks = []; return t; };
  return { mesh: loader.meshBuilder.build(data, ''), close() {} };
}

// The page's 「她的声音」 (src/cards/CharacterVoiceControls.ts) over a few fake elements: what it shows, and what its save sends to the host.
import { CharacterVoiceControls, type CharacterVoicePorts } from '../../src/cards/CharacterVoiceControls';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import type { BoundVoiceReading } from '../../shared/foundation/bound-voice-reading';

export class Node {
  children: Node[] = []; textContent = ''; className = ''; id = ''; value = ''; hidden = false; disabled = false; title = ''; type = ''; placeholder = '';
  rows = 0; maxLength = 0; min = ''; max = ''; step = ''; autocomplete = ''; spellcheck = true; tabIndex = 0;
  attributes = new Map<string, string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  constructor(readonly tag: string) {}
  append(...nodes: Node[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: Node[]): void { this.children = nodes; }
  add(node: Node): void { this.children.push(node); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  click(): void { this.onclick?.(); }
}
export class FakeOption extends Node { constructor(text = '', value = '') { super('option'); this.textContent = text; this.value = value; } }
export const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
export const FISH = 'a'.repeat(32);
export const flush = () => new Promise<void>(resolve => setImmediate(resolve));

export function withDom<T>(run: () => Promise<T>): Promise<T> {
  const before = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), option: Object.getOwnPropertyDescriptor(globalThis, 'Option') };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (tag: string) => new Node(tag) } });
  Object.defineProperty(globalThis, 'Option', { configurable: true, value: FakeOption });
  return run().finally(() => {
    for (const [name, descriptor] of [['document', before.document], ['Option', before.option]] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
  });
}

export function fixture(options: { ready?: boolean; active?: boolean; newDefault?: CharacterVoice | (() => CharacterVoice); inheritedPace?: () => number; bound?: () => BoundVoiceReading | undefined } = {}) {
  const calls: unknown[][] = [], previews: string[] = [], setups: string[] = [], errors: string[] = [];
  const ports: CharacterVoicePorts = {
    newDefault: () => (typeof options.newDefault === 'function' ? options.newDefault() : options.newDefault) ?? { provider: 'system', voiceId: '' },
    ...(options.inheritedPace ? { inheritedPace: options.inheritedPace } : {}),
    systemVoices: () => [{ voiceURI: 'huihui', name: 'Microsoft Huihui', lang: 'zh-CN' }, { voiceURI: 'kangkang', name: 'Microsoft Kangkang', lang: 'zh-CN' }],
    providerReady: () => options.ready ?? false,
    isActive: () => options.active ?? true,
    preview: async () => { previews.push('preview'); },
    openSetup: provider => setups.push(provider),
    ...(options.bound ? { boundVoice: options.bound } : {}),
  };
  const root = new Node('div');
  const controls = new CharacterVoiceControls(root as unknown as HTMLElement, {
    api: { saveCharacterVoice: async (id, voice) => { calls.push([id, voice]); return { cards: [], activeId: '' }; } }, ports, onError: message => errors.push(message) });
  const by = (id: string) => all(controls.root as unknown as Node).find(node => node.id === id)!;
  const button = (text: string) => all(controls.root as unknown as Node).find(node => node.tag === 'button' && node.textContent === text)!;
  const choose = (id: string, value: string) => { const node = by(id); node.value = value; node.onchange?.(); };
  return { controls, calls, previews, setups, errors, by, button, choose, root: controls.root as unknown as Node };
}

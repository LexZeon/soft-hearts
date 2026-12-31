// The fake soft hearts of ./app-tools-world.ts made to answer as the app does where "it worked" is checked by reading back: a settings save moves
// her card's voice (shared/voice/character-voice-settle.ts), breathing is really stored, and the host settings the golden world leaves out exist.
// Everything goes through the real AgentChannelHost: its registry, its one undo slot, its own tools. Invented data only.
import { followedVoice } from '../../shared/voice/character-voice-settle';
import { characterTtsConfig, type VoiceSubject } from '../../shared/voice/character-voice-resolver';
import { defaultDeformSettings, normalizeDeformSettings, type DeformSettings } from '../../shared/stage/deform-settings';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import { AgentChannelHost, type AgentChannelHostOptions } from '../../electron/safety/agent-channel/host';
import type { AgentToolDefinition } from '../../electron/safety/agent-channel/registry';
import * as appTools from '../../electron/safety/agent-channel/app-tools';
import { settingExtras, settingValue } from '../../electron/safety/agent-channel/tools/setting-values';
import type { AgentSettingId } from '../../shared/safety/agent-channel';
import { WORDS, makeWorld, type Tweak, type World } from './app-tools-world';

export interface TruthWorld extends World {
  call(tool: string, args?: Record<string, unknown>): Promise<{ ok: boolean; result?: any; error?: { code: string; message: string } }>;
  /** The dialogs shown, in order. */
  asked: { title: string; detail: string }[];
  undoLabel(): string | null;
  /** What the tools asked of the app, in order. */
  ops: unknown[];
  host: AgentChannelHost;
  card(id: string): { id: string; name: string; voice?: CharacterVoice; modelName?: string };
  /** What reads her this moment, by the resolver the app itself asks. */
  reads(id?: string): { provider: string; voice: string; fishVoiceId: string; rate: number };
  setting(id: AgentSettingId): unknown;
}

export async function truthWorld(directory: string, tweak?: Tweak, extraTools: (world: World) => AgentToolDefinition<any, any>[] = () => [], hostOptions: Partial<AgentChannelHostOptions> = {}): Promise<TruthWorld> {
  const world = makeWorld(tweak), { state, bridge } = world;
  const card = (id: string) => state.cards.cards.find(item => item.id === id) as unknown as ReturnType<TruthWorld['card']>;
  const save = bridge.saveSettings.bind(bridge);
  bridge.saveSettings = async (next, guard, seen, cardStays) => {
    // This host settles the card below and logs only explicit tool calls. Skip the base world's nested write.
    const previous = structuredClone(state.settings), result = await save(next, guard, seen, true);
    const active = card(state.cards.activeId), moved = !cardStays && active && followedVoice(previous, next, active);
    if (moved) active.voice = moved;
    return result;
  };
  bridge.commitBreath = async (percent, guard) => {
    guard();
    state.settings.pet.breath = percent / 100; // no-pet-ok: the settings' own field name
    return { persistence: 'saved', presentation: 'applied' };
  };
  // What the golden world has no host for.
  const more = state.host as unknown as Record<string, unknown>;
  more.windowPlaces = false; more.herDay = false; more.ownTimeQuota = 'off'; more.early = { broken: false, rows: [{ id: 'smile-eyes', on: false, since: '2026-12-01', restart: false }] };
  const physics = state.host.physics as unknown as { deform?: DeformSettings };
  physics.deform ??= defaultDeformSettings();
  const own = bridge as unknown as Record<string, unknown>;
  own.setWindowPlaces = async (on: boolean, guard: () => void) => { guard(); more.windowPlaces = on; };
  own.setHerDay = async (on: boolean, guard: () => void) => { guard(); more.herDay = on; return true; };
  // 「软软的」: the call carries a part of its settings, laid over what is there (as electron/stage does).
  own.setPhysics = async (next: { deform?: unknown }, guard: () => void) => { guard(); state.host.physics = { ...next, deform: normalizeDeformSettings(next.deform, (state.host.physics as { deform?: DeformSettings }).deform) } as never; };
  own.setOwnTimeQuota = async (value: string, guard: () => void) => { guard(); more.ownTimeQuota = value; };
  own.setEarlyFeature = async (id: string, on: boolean, guard: () => void) => { guard(); (more.early as { rows: { id: string; on: boolean }[] }).rows.find(row => row.id === id)!.on = on; };
  // The bin gives a deleted card back, as the app's does.
  const deleted = new Map<string, unknown>(), drop = bridge.deleteCharacter!.bind(bridge), restore = bridge.memories!.restore.bind(bridge.memories);
  bridge.deleteCharacter = async (id, forget, guard) => { const gone = structuredClone(card(id)), result = await drop(id, forget, guard); deleted.set(state.recycle.at(-1)!.id, gone); return result; };
  bridge.memories!.restore = async (entryId, guard) => { const result = await restore(entryId, guard); if (deleted.has(entryId)) state.cards.cards.push(deleted.get(entryId) as never); return result; };
  const asked: TruthWorld['asked'] = [];
  const host = new AgentChannelHost({ profileDirectory: directory, tools: [...appTools.createAppTools(bridge, world.options), ...extraTools(world)], confirm: async () => true, ...hostOptions });
  await host.init();
  // The user's words go along: the tools that need none ignore them.
  const surface = host.surfaceRegistry({ enabled: () => true, confirm: async request => { asked.push({ title: request.title, detail: request.detail }); return true; } });
  const world2: TruthWorld = { ...world, host, asked, card,
    call: (tool, args = {}) => surface.call(tool, { ...args, userWords: WORDS }) as ReturnType<TruthWorld['call']>,
    undoLabel: () => host.view().lastAction?.undo?.label ?? null,
    ops: world.ops,
    reads: (id = state.cards.activeId) => {
      const config = characterTtsConfig(state.settings, card(id) as unknown as VoiceSubject, id === state.cards.activeId ? state.settings.model?.path ?? '' : '');
      return { provider: config.provider, voice: config.voice, fishVoiceId: config.fishVoiceId ?? '', rate: config.rate };
    },
    setting: id => settingValue(id, bridge.settings(), bridge.characters(), settingExtras(bridge)) };
  return world2;
}

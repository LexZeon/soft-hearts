// The app's own parts behind 「她知道你和别的角色聊过」 over a temporary folder: the real archive, the real 「允许记录」 store, the real stage hearing, the
// real register file and the real wiring (electron/wiring/knows-others-wiring.ts). Every word said in it is a canary: none may come out anywhere.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StageHearing } from '../../electron/brain/stage-chat/hearing';
import { innerLoopPrompt } from '../../electron/initiative/inner-loop/context';
import { MemoryStore } from '../../electron/memory/memory';
import { UserProfileStore } from '../../electron/memory/user-profile';
import { UserLow } from '../../electron/mood/wants-host';
import { EarlyFeaturesLedger } from '../../electron/wiring/early-features-store-wiring';
import { knowsOthers, wireKnowsOthers } from '../../electron/wiring/knows-others-wiring';
import { wireWants } from '../../electron/wiring/wants-you-wiring';
import { setEarlyOn } from '../../shared/foundation/early-features';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';

export const CANARY = 'CANARY机密：换工作、体检、吵架', NAMES: Readonly<Record<string, string>> = { gene: 'Gene', mumi: 'Mumi', one: 'One' };
export interface Case {
  id: string; what: string; give: boolean; now: string; events: Record<string, any>[]; line?: string; ask?: 'opens'; language?: 'en' | 'ja'; feature?: false; recording?: null;
  guest?: true; stage?: string[]; low?: true; danger?: true; worried?: true; wantsYou?: false;
}
/** "28 14:00": that day of December 2026, local. */
export const time = (text: string): number => { const [, day, hour, minute] = /^(\d+) (\d+):(\d+)$/u.exec(text)!.map(Number); return new Date(2026, 11, day, hour, minute).getTime(); };
const scope = (characterId: string) => ({ characterId, providerScope: 'claude:default' });
const QUIET = { asleep: false, drowsy: false, night: false, quiet: false };

export class World {
  now = 0; memory!: MemoryStore; profiles!: UserProfileStore; ledger!: EarlyFeaturesLedger;
  cards = Object.keys(NAMES).map(id => ({ id, name: NAMES[id] })); stage: string[] = []; guest = false; danger = false; worried = false; language?: string;
  private id = 0; private bound: ((on: boolean) => void) | undefined; private copies: Promise<unknown>[] = [];
  readonly low = new UserLow(() => this.now, () => [], () => {});
  private constructor(readonly root: string) {}
  static async open(given: Partial<Case> = {}, start = time('26 09:00')): Promise<World> {
    const world = new World(await mkdtemp(path.join(os.tmpdir(), 'soft-knows-others-')));
    world.now = start;
    await world.start();
    if (given.recording !== null) world.profiles.setEnabled(true);
    if (given.feature === false) await world.feature(false);
    if (given.wantsYou === false) await world.set('wants-you', false);
    return world;
  }
  async start(): Promise<void> {
    this.ledger = new EarlyFeaturesLedger(this.root, 'open-edition'); setEarlyOn(this.ledger.activeIds());
    this.profiles = new UserProfileStore(path.join(this.root, 'user-profiles'), { now: () => this.now }); await this.profiles.activate(scope('gene'));
    const memory = this.memory = new MemoryStore(this.root); await memory.load();
    memory.onTurnBegun(() => this.profiles.noteUserTurn());
    const hearing = new StageHearing({ present: () => this.stage, scopeOf: scope, speaker: id => ({ characterId: id, name: NAMES[id] }), append: (to, line) => { const copy = memory.appendStageLine(to, line); this.copies.push(copy); return copy; } });
    memory.onStageLine(event => hearing.event(event));
    const characterCards = { publicState: () => ({ cards: this.cards }) };
    wireWants({ characterCards, safety: { yielding: () => this.danger ? {} : null }, companion: { mood: { worry: { serious: this.worried } } } } as never);
    wireKnowsOthers({ companion: () => ({ memory }), characterCards: () => characterCards, profiles: () => this.profiles, onStage: () => this.stage, clock: () => this.now,
      early: { onSince: id => this.ledger.onSince(id), bind: (_id, binding) => { this.bound = binding.write; } } });
  }
  async stop(): Promise<void> { await Promise.all(this.copies); await this.profiles.settled(); this.profiles.dispose(); await this.memory.flush(); }
  async close(): Promise<void> { await this.stop().catch(() => {}); setEarlyOn([]); await rm(this.root, { recursive: true, force: true }); }
  async set(id: string, on: boolean): Promise<void> { await this.ledger.setOff(id, !on, this.now); setEarlyOn(this.ledger.activeIds()); }
  /** As electron/wiring/early-features-wiring.ts setEarlyFeature. */
  async feature(on: boolean): Promise<void> { await this.set('knows-others', on); this.bound?.(on); }
  card(): object { return this.language === 'ja' ? { greeting: 'こんにちは。きょうはどんなひだったの？' } : { language: this.language ?? 'zh-CN' }; }

  /** The user says one line to her and she answers (or it fails). What she was told in it. */
  async say(to: string, at: number, how: { failed?: true; guest?: true; cut?: true } = {}): Promise<string> {
    this.now = at;
    const id = `t${++this.id}`, turn = await this.memory.beginTurn(scope(to), { id, userText: CANARY, at, ...(how.guest ? { speaker: 'visitor' as const } : {}) });
    void turn;
    const told = knowsOthers.turn(to, how.guest === true, this.card());
    if (!how.failed) await this.memory.appendAssistant(scope(to), id, CANARY, at + 1000);
    await this.memory.finishTurn(scope(to), id, how.failed ? 'error' : how.cut ? 'stopped' : 'complete', at + 5000);
    if (!how.failed && !how.cut) told.done();
    await Promise.all(this.copies);
    return told.line;
  }
  /** She thinks of speaking first: her whole prompt, by the app's own builder. */
  opens(id: string, focus?: 'moment' | 'rest' | 'play' | 'touch'): string {
    return innerLoopPrompt({ now: () => this.now, persona: () => 'P', language: () => '', mood: () => 'M', parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => null, profileEnabled: () => false,
      profilePoints: () => '', audioReading: () => false, ambientText: () => '', visitor: () => this.guest, recentChat: () => '', others: () => knowsOthers.opening(id, this.card()) },
      { id: 'c', kind: 'speech', at: this.now, characterId: id }, true, QUIET, null, false, focus);
  }
  /** And her line is shown (the loop ends the chance first, then files it) or not. */
  async opened(id: string, shown = true): Promise<void> {
    knowsOthers.settled();
    if (!shown) return;
    knowsOthers.spoke(id);
    const own = `o${++this.id}`;
    await this.memory.appendInitiative(scope(id), { id: own, text: CANARY, at: this.now, origin: { kind: 'proactive', id: own, at: this.now, sources: ['inner'], labels: ['她主动说'] } });
  }
  async run(event: Record<string, any>): Promise<void> {
    if (event.at) this.now = time(event.at);
    if (event.talk) {
      const from = time(event.from), to = time(event.to); this.stage = event.onStage ?? [];
      for (let i = 0; i < event.lines; i++) await this.say(event.talk, Math.round(from + (event.lines > 1 ? i * (to - from) / (event.lines - 1) : 0)), event);
      this.stage = [];
    } else if (event.opens) { this.opens(event.opens); await this.opened(event.opens); }
    else if ('recording' in event) this.profiles.setEnabled(event.recording);
    else if ('feature' in event) await this.feature(event.feature);
    else if (event.restart) { await this.stop(); await this.start(); }
    else if (event.remove) { this.cards = this.cards.filter(card => card.id !== event.remove); if (!event.keepChats) await this.memory.forgetScope(scope(event.remove)); }
    else if (event.deleteTalks) for (const id of this.memory.recordIds(scope(event.deleteTalks))) await this.memory.delete(scope(event.deleteTalks), id);
    else throw new Error(`unknown event ${JSON.stringify(event)}`);
  }
}
/** What she is told at the end of a case ('' nothing). */
export async function answer(given: Case): Promise<string> {
  const world = await World.open(given);
  try {
    for (const event of given.events) await world.run(event);
    world.now = time(given.now); world.language = given.language; world.stage = given.stage ?? []; world.guest = given.guest === true; world.danger = given.danger === true; world.worried = given.worried === true;
    if (given.worried) await world.start();
    if (given.low) world.low.said('我今天真的好难过', 'm');
    if (given.ask !== 'opens') return await world.say('gene', world.now, { ...(given.guest ? { guest: true } : {}) });
    const with_ = world.opens('gene'), without = innerLoopWithout(world);
    return with_ === without ? '' : given.line && with_.includes(given.line) && with_.replace(given.line, '').replace(/\n+/gu, '\n') === without.replace(/\n+/gu, '\n') ? given.line : with_;
  } finally { await world.close(); }
}
function innerLoopWithout(world: World): string { const cards = world.cards; world.cards = cards.filter(card => card.id === 'gene'); try { return world.opens('gene'); } finally { world.cards = cards; } }

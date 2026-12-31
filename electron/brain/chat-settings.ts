// Chat settings (R41 extension, user request 2026-11-01): Claude may *propose* one
// setting change in a nonce-protected private block after its reply; the host turns a
// strictly valid proposal into an options card and applies only what the user taps,
// through the agent-channel registry (same tiers, same confirmation dialog). The chat
// itself still has no tools. No Electron import: tests drive this module directly.
import { randomUUID } from 'node:crypto';
import type { AppSettings } from '../../shared/foundation/settings';
import {
  AGENT_SETTINGS,
  type AgentSettingId, type AgentSettingSpec, type AgentSettingValue,
} from '../../shared/safety';
import { CHAT_SETTING_CANCEL, type ChatSettingCardState, type ChatSettingCardView } from '../../shared/brain/chat-settings';
import { settingDetail, settingViews, type SettingCards, type SettingExtras } from '../safety';
import type { AgentCallResult } from '../safety';
import type { ChatSettingApplier } from './chat-setting-applier';
export { chatSettingApplier, type ChatSettingApplier } from './chat-setting-applier';
import {
  SENSE_PROPOSAL_NOTE, oneWay, parseSenseProposal, senseAllowance, senseContextText,
  type SenseAllowance, type SenseCardApplier, type SenseCardSpec, type SenseFacts, type SenseValue,
} from '../senses';
import { senseCardView, senseResult } from './chat-sense-card';
import { uiCopy } from '../../shared/foundation/ui-language';
import { appliedMessage, currentValueLabel, nearWords, settingValueLabel } from './chat-setting-words';
import { SHE_HEARS_KNOBS } from '../../shared/behaviors/she-hears/knobs';
import { agrees, proposed } from './she-hears/agreeing';
import { onlyCloses } from './she-hears/gives-way';
import { cardEnd, carryOut, choicesOf, toldAnew, type ActiveCard, type CardDesk } from './she-hears/agreed';
import { InForce, factLine, type CardTerms, type InForcePorts, type StageNow } from './she-hears/in-force';
import { ALSO_WAIT_MS, heldBy, refused, refusing, retold, spokenOf, surelyOff, useless, wantedOn } from './she-hears/also';
import { closeAll } from './she-hears/closing-tap';
import { besideSetting, closingCard, insteadOf, isSetting, openOf, besideNote, severalNote, stillOpen, together, type ClosingId } from './she-hears/closing';
import { opensToHer, ownWords, typedSenses } from './she-hears/own-words';
import { SetBack, backWords } from './she-hears/set-back';
import { beforeTap } from './she-hears/before-tap';
import type { PastedMarks } from '../../shared/foundation/pasted-marks';
import { hasWords, pickPrompt, pickSystemText, opensSense, settlePick, type HeardChange, type HeardOutcome, type HearsAsk, type SettledPick } from './she-hears/pick';
import {
  cleanReason, currentSettingsText, exposed, idIn, mentionsSettings, parseChatSettingProposal, settingProposalInstruction, turnPattern, turnSettingsMentioned, type ChatSettingProposal,
} from './chat-settings-text';
export { currentValueLabel, settingValueLabel };
export {
  CHAT_SETTINGS_UNLISTED_TEXT, CHAT_SETTINGS_UNLISTED_TEXT_1106, CHAT_SETTINGS_UNLISTED_TEXT_BEFORE, chatSettingsSystemText, currentSettingsText, mentionsSettings,
  parseChatSettingProposal, settingProposalInstruction, settingsCatalogFor, turnSettingsMentioned, type ChatSettingProposal,
} from './chat-settings-text';

/** What one ordinary chat turn passes to the reply protocol. */
export interface ChatSettingTurn {
  ticket: number;
  /** Null: no proposal is offered this turn (any such block is still hidden and ignored). */
  instruction: ((start: string, end: string) => string) | null;
  /** I-316: she hears a wish by herself on this turn (her mark, she-hears/words.ts), so no list comes with it. */
  hears?: true;
  /** I-316: an ordinary line that only has a setting's word in it: she writes this turn's state tail herself, as she does with a format, so the
   *  mood is not asked for apart and the line costs what it costs with the switch off. */
  tail?: true;
  /** Part of the message was pasted: whether the user's own words name a setting (the whole text no longer says). */
  named?: boolean;
  /** What they name cannot be heard or seen as things are, or no card came for that reason a moment ago: one private line of facts (she-hears/in-force.ts). */
  fact?: string;
}

/** I-316 她自己听懂 (she-hears/README.md): whether it is on, and the one small call made only after she left her mark. */
export interface HearsPort { on(): boolean; ask: HearsAsk; timeoutMs?: number; note?(outcome: HeardOutcome | 'failed' | 'late' | 'gone' | 'capped', id?: string): void; /** Today, for the day's limit. */ localDate?(): string }

export interface ChatSettingHostOptions {
  hears?: HearsPort;
  /** Something graver is on (she-hears/gives-way.ts). Absent: never. */
  graver?(): boolean;
  /** The background judge still reads something the user said, for danger: resolves once it is through, or has taken too long (electron/safety/still-read.ts). Null, or absent: it does not. */
  stillRead?(): Promise<void> | null;
  /** Host-current settings (never renderer data). */
  settings(): AppSettings;
  /** The character cards, for settings that live on the active card (熟悉度: slow_warm_up). */
  cards?(): SettingCards;
  /** Where she stands, and what this model can do of the soft layer (she-hears/in-force.ts). Absent: not known. */
  stage?(): StageNow;
  /** Her paid short sounds for calls, and Drama 3's month (she-hears/in-force.ts). Absent: not known. */
  clips?: InForcePorts['clips']; budget?: InForcePorts['budget']; reading?: InForcePorts['reading'];
  /** Sends a card (or its update) to the window that owns the reply. */
  send(owner: number, card: ChatSettingCardView): void;
  now?(): number;
  id?(): string;
  /** An open card stops accepting taps after this long. */
  ttlMs?: number;
  specs?: readonly AgentSettingSpec[];
}

/** The card has to wait: until this is over. */
type Later = (read: Promise<void>) => void;
/**
 * I-025: what the host knows beyond AppSettings and the cards (the microphone, the local recognizer), for current values and for
 * the card's one-line detail (how much a download is and where it comes from).
 */
export interface ChatSettingFacts {
  extras?(): SettingExtras;
  /**
   * I-137: the sense cards. `read` is what the switches say now (and whether the face check's component is installed); `apply` is the
   * card's own registry (electron/senses/sense-cards.ts senseCardApplier), switching through the user's own switches. Absent: no sense cards.
   */
  senses?: { read(): SenseFacts; apply: SenseCardApplier };
}

/**
 * At most one open card at a time. A card belongs to one reply and one window; a new
 * chat turn, a context change (character, conversation, provider) or the TTL makes it
 * inert. A proposal never changes anything by itself: only `choose()` with a live
 * card's own choice id applies, exactly once.
 */
export class ChatSettingProposals {
  private generation = 0;
  /** What the user said, counted as it reaches the host: a card that has to wait is for the words before it only. */
  private words = 0;
  private active: ActiveCard | null = null;
  private applier: ChatSettingApplier | null = null;
  private facts: ChatSettingFacts = {};
  /** I-137: the senses the current turn's user message asked for (by generation); a sense card is accepted only for these. */
  private senseTurn: { generation: number; allowed: SenseAllowance; facts: SenseFacts | null } | null = null;
  private readonly specs: readonly AgentSettingSpec[];
  /** I-316: the user's own words of this turn (the only text a wish is read from), their last two lines, and what a card just changed. */
  private said = '';
  /** What of it was typed (she-hears/own-words.ts), and whether some of the message was pasted. */
  private typed = '';
  private pasted = false;
  /** What opens something of theirs to her and was named one line before: by the user, typed, or by her where she proposed it to them. Ids only. */
  private namedBefore: ReadonlySet<string> = new Set();
  private sheNamed: ReadonlySet<string> = new Set();
  private answered = false;
  private before: string[] = [];
  private changed: HeardChange | null = null;
  private hearing: AbortController | null = null;
  /** I-316: small calls made today (SHE_HEARS_KNOBS.callsPerDay). */
  private asked = { day: '', count: 0 };
  /** Whom this turn was said to, when that is someone else on stage: a setting kept on a character card would change the desktop companion's. */
  private other: string | undefined;
  /** What they last wanted and no card came for, as it would show nothing: she hears why on her next turn, if it is still so. And the facts she has on this one. */
  private missed: AgentSettingId | null = null;
  /** The same where they wanted it back as it was, and it is so. */
  private asWas: AgentSettingId | null = null;
  private told: readonly string[] = [];

  /** Whether changing a thing shows as things are now. */
  private readonly inForce: InForce;
  /** What each setting was before it was changed. */
  private readonly setBack: SetBack;

  constructor(private readonly options: ChatSettingHostOptions) {
    this.specs = options.specs ?? AGENT_SETTINGS;
    this.inForce = new InForce(this.specs, { settings: options.settings, cards: () => options.cards?.(), stage: () => options.stage?.(), value: id => this.currentValue(id), senses: () => this.senseFacts(), clips: options.clips, budget: options.budget, reading: options.reading }, () => this.other);
    this.setBack = new SetBack(this.specs.filter(exposed), { settings: options.settings, all: () => options.cards?.(), cards: () => this.cards(), extras: () => this.extras() });
  }

  /** Connected once the agent-channel registry exists (electron/safety/agent-channel/electron-wiring.ts). */
  connect(applier: ChatSettingApplier, facts: ChatSettingFacts = {}): void { this.applier = applier; this.facts = facts; this.setBack.look(); }

  /** I-257: `beginTurn` would give these words an instruction. Nothing changes. */
  wants(userText: unknown): boolean {
    const facts = this.senseFacts();
    return this.whyNone() !== null || mentionsSettings(userText, this.specs) || new Map(facts ? senseAllowance(userText, facts) : []).size > 0;
  }

  /** Why what they wanted a moment ago brought no card, if that is still so. */
  private whyNone(): string | null {
    const spec = this.specs.find(item => item.id === this.asWas);
    return spec && this.here(spec) ? this.setBack.nothing(spec, this.currentValue(spec.id)) : this.inForce.still(this.missed);
  }

  /**
   * I-316: the user's next words reached the host. What the ones before were about is not looked for any more, though the new turn may still wait
   * (for her last reply to end, a photo to be checked). An open card stays until that turn begins, as before.
   */
  newWords(): void { this.words++; if (this.hears()) this.dropHearing(); }

  /**
   * A new ordinary chat turn: earlier cards become inert; returns this turn's ticket. `other`: said to someone else on stage, not to the desktop
   * companion. `pasted`: the parts of the message that were pasted into the box; nothing they say asks for a card.
   */
  beginTurn(message: unknown, other?: string, pasted?: PastedMarks): ChatSettingTurn {
    const { own: userText, typed } = ownWords(message, pasted);
    this.expire();
    this.setBack.look();
    if (other !== this.other) { this.forget(); this.other = other; }
    if (this.said.trim()) this.before = [...this.before, this.said].slice(-2);
    // More of the same line (a call reads it again from its start, a failed one is sent again): what stood before it is still what they answer.
    if (this.answered || !this.typed || !typed.startsWith(this.typed)) this.namedBefore = new Set([...this.sheNamed, ...this.opening(this.typed)]);
    this.sheNamed = new Set();
    this.answered = false;
    this.said = userText.slice(0, 4000);
    this.typed = typed.slice(0, 4000);
    this.pasted = pasted !== undefined;
    const hears = this.hears() ? { hears: true as const } : {};
    // I-137: the senses this message of the user's asks to switch (and which way); only these may become a card on this turn.
    const senseFacts = this.senseFacts();
    const senses = new Map(senseFacts ? typedSenses(senseAllowance(userText, senseFacts), senseAllowance(typed, senseFacts)) : []);
    this.senseTurn = { generation: this.generation, allowed: senses, facts: senseFacts };
    const graver = this.graver(), settingsNamed = mentionsSettings(userText, this.specs) && (!graver || turnSettingsMentioned(userText, this.specs).some(spec => spec.consent === 'privacy'));
    const about = turnSettingsMentioned(userText, this.specs).filter(spec => this.here(spec)), idle = this.inForce.idle(about);
    const fact = graver || !userText.trim() ? undefined : factLine(this.told = [...idle.values()], this.whyNone(), this.hears() && !this.options.settings().voice.enabled);
    const tap = this.beforeTap(graver);
    if (userText.trim()) this.missed = this.asWas = null;
    const part = { ...(this.pasted || graver ? { named: settingsNamed } : {}), ...(fact || tap ? { fact: [fact, tap].filter(Boolean).join('\n') } : {}) };
    if (!senses.size && (!settingsNamed || hears.hears)) return { ticket: this.generation, instruction: null, ...hears, ...part, ...(settingsNamed && hears.hears ? { tail: true as const } : {}) };
    // The settings of her fixed prompt always; a per-turn one only when this message names it (or it has no words of its own).
    const named = new Set(about.map(spec => spec.id));
    const current = [
      settingsNamed ? currentSettingsText(this.options.settings(), this.specs, this.cards(), this.extras(),
        spec => this.here(spec) && !idle.has(spec.id) && (spec.chat !== 'turn' || !spec.chatWords?.length || named.has(spec.id))) : '',
      senses.size && senseFacts ? senseContextText(senses, senseFacts) : '',
    ].filter(Boolean).join('；');
    const off = senses.size ? this.surely() : [], beside = hears.hears && off.length ? this.leftOpen(off).filter(id => !wantedOn(id, senses)) : [];
    const note = senses.size ? SENSE_PROPOSAL_NOTE + (hears.hears ? severalNote(this.openNow(off)) : '') + besideNote(beside) : '';
    return { ticket: this.generation, instruction: (start, end) => settingProposalInstruction(current, start, end, note), ...hears, ...part };
  }

  /**
   * I-316: her complete reply carried her mark, so she heard the user want something changed. The user's own words of this turn go to one
   * small call that names the item (never a page, a file, the screen, someone else's words or her reply); what comes back is checked here
   * (settlePick) and takes the way of every proposal: `offer`, one card, the user's tap. A new message meanwhile: nothing. What the sentence itself asks
   * to be off needs no call; and where the call comes to nothing, a wish that she stop looking or listening still gets its card (also.ts `refused`).
   */
  async hear(ticket: number, owner: number, replyId: string, still: () => boolean = () => true, waits: () => boolean = () => true): Promise<ChatSettingCardView | null> {
    const sure = this.hears() && still() && !retold(this.said) ? this.openNow(this.surely()) : [];
    const asks = !sure.length || this.unread(sure);
    const pick = asks ? await this.read(ticket, still, sure.length ? ALSO_WAIT_MS : Infinity) : null;
    if (pick === 'over') return null;
    if (sure.length) return this.offerClosing(ticket, owner, replyId, together(sure, pick?.closes ?? [])); // asked for by name: with or without an answer
    if (!pick || useless(pick)) return ticket === this.generation && this.hears() && still() ? this.offerClosing(ticket, owner, replyId, refused(this.said)) : null;
    const off = insteadOf(pick.id, this.surely());
    if (off.length) return this.offerClosing(ticket, owner, replyId, off);
    const shut = pick.outcome === 'unchanged' ? this.inForce.shut(pick.id) : null;
    if (shut) return this.offer(ticket, owner, replyId, JSON.stringify({ id: shut, value: true }), true); // it is on already, and does not show: what keeps it from showing
    if (pick.outcome === 'no-before') this.asWas = pick.id as AgentSettingId;
    if (pick.outcome !== 'offered') return null;
    if (pick.closes) return this.offerClosing(ticket, owner, replyId, pick.closes);
    const reason = pick.near !== undefined ? nearWords(this.specs.find(item => item.id === pick.id)!, pick) : pick.back && backWords(pick.back);
    return this.offerRead(ticket, owner, replyId, JSON.stringify({ id: pick.id, value: pick.value, choices: pick.options, ...(reason ? { reason } : {}) }), () => still() && waits(), true);
  }

  /**
   * I-316: her block closes a sense, and the user's words name another that is open too, which does not read as an order to close it (she-hears/also.ts):
   * the small call reads the sentence, and one card holds both. When it brings nothing, her block's card comes alone and says that the other is still on.
   * Null: there is no such other one, and nothing is waited for.
   */
  alsoClosing(ticket: number, owner: number, replyId: string, raw: string | null | undefined, still: () => boolean = () => true): Promise<ChatSettingCardView | null> | null {
    if (!raw || ticket !== this.generation || !this.applier || !this.hears()) return null;
    const held = heldBy(raw, this.surely(), id => this.speaksOf(this.said, id));
    if (!held.length || !this.unread(held)) return null;
    return this.read(ticket, still, ALSO_WAIT_MS).then(pick => {
      if (pick === 'over') return null;
      return (pick?.closes ? this.offerClosing(ticket, owner, replyId, together(held, pick.closes)) : null) ?? this.offer(ticket, owner, replyId, raw);
    });
  }

  /** The small call for this turn's words, checked. Null: nothing came of it. 'over': the turn is, or whoever was spoken to has gone. */
  private async read(ticket: number, still: () => boolean, waitMs = Infinity): Promise<SettledPick | 'over' | null> {
    const port = this.options.hears, said = this.said;
    if (!port || !this.hears() || ticket !== this.generation || !hasWords(said)) return null;
    if (!still()) { port.note?.('gone'); return 'over'; }
    if (!this.spend(port)) { port.note?.('capped'); return null; }
    const specs = this.specs.filter(spec => exposed(spec) && this.here(spec));
    const read = () => { const views = settingViews(this.options.settings(), this.cards(), this.extras()); return (spec: AgentSettingSpec) => views.find(view => view.id === spec.id)?.value ?? null; };
    const then = read(); // what the call is told; a direction counts from what it is when the answer is back (the user may have moved it by hand)
    const own = this.hearing = new AbortController(), timer = setTimeout(() => own.abort(), Math.min(port.timeoutMs ?? 20_000, waitMs));
    let raw: string | null = null;
    try { raw = await port.ask(pickPrompt({ said, before: this.before, changed: this.changed, moved: this.setBack.changed().filter(spec => specs.includes(spec) && spec.id !== this.changed?.id) }, then, specs), pickSystemText(specs), own.signal); }
    catch { port.note?.(ticket === this.generation ? 'failed' : 'late'); if (ticket !== this.generation) return 'over'; }
    finally { clearTimeout(timer); if (this.hearing === own) this.hearing = null; }
    if (ticket !== this.generation) { port.note?.('late'); return 'over'; }
    if (!still()) { if (raw !== null) port.note?.('gone'); return 'over'; } // she left the stage meanwhile
    if (raw === null) return null;
    this.setBack.look();
    const pick = settlePick(raw, { said }, specs, read(), spec => this.userAsked(spec), ids => this.openNow(ids), spec => this.setBack.of(spec));
    port.note?.(pick.outcome, pick.id);
    return pick;
  }

  /** One more small call today, unless the day's are used up. */
  private spend(port: HearsPort): boolean {
    const day = port.localDate?.() ?? new Date(this.now()).toDateString();
    if (day !== this.asked.day) this.asked = { day, count: 0 };
    return this.asked.count < SHE_HEARS_KNOBS.callsPerDay && ++this.asked.count > 0;
  }
  /** This setting may be offered to whoever this turn was said to. */
  private here(spec: AgentSettingSpec): boolean { return this.inForce.theirs(spec); }

  private namedIn(words: string, spec: AgentSettingSpec): boolean { return turnSettingsMentioned(words, [spec]).length > 0; }
  private opening(words: string): string[] { return turnSettingsMentioned(words, this.specs).filter(spec => spec.consent === 'privacy' || spec.consent === 'files').map(spec => spec.id); }
  /** The user's own typed words ask for this one: they name it, or they only agree and it was named one line before. */
  private userAsked(spec: AgentSettingSpec): boolean { return this.namedIn(this.typed, spec) || agrees(this.typed) && this.namedBefore.has(spec.id); }
  /**
   * Her complete reply of this turn, as the user saw or heard it: what she proposed in it may be agreed to on the next line. Kept only where it can be
   * nobody else's doing: `onlyTheirs` (no page, picture, screen or sound was in the turn), nothing pasted, said to the user (a visitor's words come in
   * as '') by the desktop companion herself.
   */
  replied(ticket: number, words: string, onlyTheirs: boolean): void {
    if (ticket !== this.generation) return;
    this.sheNamed = new Set(onlyTheirs && !this.pasted && !!this.typed.trim() && this.other === undefined ? this.opening(proposed(words)) : []);
    this.answered = true;
  }
  /**
   * She may have taken the wish from somewhere else (a page, what was pasted): what opens something of the user's to her is offered only when they asked
   * for it themselves. With something pasted, also what puts such a part in place, and one from her own block (`hearing`: the words were read and
   * checked) that is listed only when named, only when the user's own words name it.
   */
  private notAsked({ spec, options }: ChatSettingProposal, hearing: boolean): boolean {
    if (options.some(value => opensSense(spec, value) || this.pasted && opensToHer(spec, value)) && !this.userAsked(spec)) return true;
    if (!this.pasted) return false;
    return !hearing && spec.chat === 'turn' && !!spec.chatWords?.length && !this.namedIn(this.said, spec);
  }

  /** The user may be in danger, or she is worried about them (she-hears/gives-way.ts): no card of ours now, except one that only closes something of theirs. */
  private graver(): boolean { try { return this.options.graver?.() === true; } catch { return false; } }
  /** The help card has just come up: an open card of ours makes room for it. */
  giveWay(): void {
    const active = this.active;
    if (active?.card.state !== 'open') return;
    const values = [...active.values.values()];
    if (!(active.closes || active.sense ? values.every(value => value === 'off') : active.spec && onlyCloses(active.spec, values))) this.expire();
  }

  /** The user may be in danger, as is known only now: an open card that would open something of theirs to her is taken back. */
  takeBack(): void {
    const active = this.active;
    if (active?.card.state === 'open' && [...active.values.values()].some(value => this.opens(active, value))) this.expire();
  }
  private opens({ sense, spec }: ActiveCard, value: AgentSettingValue | undefined): boolean { return value !== undefined && (sense ? value !== 'off' : !!spec && opensSense(spec, value)); }

  private hears(): boolean { try { return this.options.hears?.on() === true; } catch { return false; } }

  /** Character, conversation or provider changed: any open card expires. */
  invalidate(): void {
    this.forget();
    this.expire();
  }

  /** This character's chat was deleted: with someone else on stage the desktop companion's conversation goes on, but what was said to her explains nothing any more. */
  chatGone(characterId: string | null): void { if (this.other !== undefined && characterId === this.other) this.invalidate(); }

  /** I-316: what was said to someone else, or in another conversation, explains nothing here. */
  private forget(): void { this.said = this.typed = ''; this.before = []; this.changed = null; this.sheNamed = this.namedBefore = new Set(); this.answered = false; this.missed = this.asWas = null; this.told = []; }

  private dropHearing(): void {
    this.hearing?.abort();
    this.hearing = null;
    this.generation++;
  }

  private expire(): void {
    this.dropHearing();
    const active = this.active;
    this.active = null;
    if (active && active.card.state === 'open') this.publish(active, 'expired', cardEnd(active, 'expired', this.desk.current));
  }

  /** What would open something of the user's waits for the judge, and `later` is told for what. */
  private reads(later?: Later): boolean {
    let read: Promise<void> | null = null;
    try { read = this.options.stillRead?.() ?? null; } catch { /* nobody reads it */ }
    if (read) later?.(read);
    return read !== null;
  }
  /**
   * `offer`; and where the card would open something of the user's to her while the background judge still reads what they said for danger, once it is through with that (then `offer` looks at everything
   * anew: is it danger, or is the turn over, there is no card). One that only closes comes at once. It waits once: is the judge not through by then, no card comes. `still`: the card is wanted all the
   * same after a wait (nobody hung up, she is still there); nor is it once the user has said more.
   */
  offerRead(ticket: number, owner: number, replyId: string, raw: string | null | undefined, still: () => boolean = () => true, hearing = false): ChatSettingCardView | null | Promise<ChatSettingCardView | null> {
    let read: Promise<void> | undefined; const words = this.words;
    const card = this.offer(ticket, owner, replyId, raw, hearing, wait => { read = wait; });
    return card || !read ? card : read.then(() => words === this.words && still() ? this.offer(ticket, owner, replyId, raw, hearing) : null);
  }

  /** After a complete, archived reply: turns a valid proposal into the one open card. */
  offer(ticket: number, owner: number, replyId: string, raw: string | null | undefined, hearing = false, later?: Later): ChatSettingCardView | null {
    if (ticket !== this.generation || !raw || !this.applier) return null;
    const named = idIn(raw), off = insteadOf(named, this.surely());
    if (off.length) return this.offerClosing(ticket, owner, replyId, off); // they asked for the sense itself to be off
    if (named?.startsWith('sense_')) return this.offerSense(ticket, owner, replyId, raw, later);
    const proposal = parseChatSettingProposal(raw, id => this.currentValue(id), this.specs);
    if (!proposal || !this.here(proposal.spec) || this.notAsked(proposal, hearing)) return null;
    const opens = (value: AgentSettingValue) => opensSense(proposal.spec, value);
    proposal.options = oneWay(proposal.options, opens, value => value === this.currentValue(proposal.spec.id)); proposal.value = proposal.options[0]!;
    if (this.graver() && !onlyCloses(proposal.spec, proposal.options)) return null;
    if (proposal.options.some(opens) && this.reads(later)) return null;
    const closes = isSetting(proposal.spec.id as ClosingId) && proposal.options.every(value => value === false) ? together([proposal.spec.id as ClosingId], this.surely()) : [];
    if (this.openNow(closes).length > 1) return this.offerClosing(ticket, owner, replyId, closes); // the microphone, and a sense the same words ask to be off
    const current = this.currentValue(proposal.spec.id), id = this.options.id ?? randomUUID, terms = this.inForce.terms(proposal.spec, proposal.options);
    if (!terms.options.length) { if (terms.fact && !this.told.includes(terms.fact)) this.missed = proposal.spec.id; return null; } // the tap would change a number and nothing they see or hear
    proposal.options = terms.options; proposal.value = proposal.options[0]!;
    const { values, choices } = choicesOf(proposal.spec, proposal.options, proposal.value, current);
    // I-025: a value whose card is the consent says on the card what happens (download size and source, the microphone).
    const detail = this.detail(proposal.spec, proposal.value, terms, closes);
    const card: ChatSettingCardView = {
      kind: 'chat-setting-card', version: 1, proposalId: id(), replyId, settingId: proposal.spec.id, label: terms.label,
      current: currentValueLabel(proposal.spec, current), proposed: settingValueLabel(proposal.spec, proposal.value),
      reason: proposal.reason, confirm: proposal.spec.tier === 'confirm', choices, state: 'open', ...(detail ? { detail } : {}),
    };
    this.generation++; // One card per reply: a second offer for the same ticket is inert.
    this.active = { card, owner, spec: proposal.spec, values, terms, ...(proposal.spec.id === 'character_voice_rate' && this.other !== undefined ? { whose: this.other } : {}), expiresAt: this.expiry() };
    this.send(owner, card);
    return structuredClone(card);
  }

  private detail(spec: AgentSettingSpec, value: AgentSettingValue, terms: CardTerms, closes: readonly ClosingId[] = []): string | undefined {
    return this.withFacts(this.inForce.explain(settingDetail(spec.id, value, this.extras(), uiCopy), spec, terms), closes, besideSetting(spec.id, terms.options));
  }
  /** What ./she-hears/agreed.ts needs of this. */
  private readonly desk: CardDesk = { inForce: { terms: (spec, values) => this.inForce.terms(spec, values) }, current: id => this.currentValue(id), detail: (spec, value, terms) => this.detail(spec, value, terms),
    publish: (active, state, message) => this.publish(active, state, message), expiry: () => this.expiry(), drop: active => { if (this.active === active) this.active = null; } };

  /**
   * I-137: a sense card. Only on a turn whose user message asked for that sense, only a value that way, and only when the switches
   * do not already say so (read again now). The card says what turns on and how to turn it off; nothing changes until the tap.
   */
  private offerSense(ticket: number, owner: number, replyId: string, raw: string, later?: Later): ChatSettingCardView | null {
    const turn = this.senseTurn, senses = this.facts.senses;
    if (!turn || turn.generation !== ticket || !turn.allowed.size || !senses) return null;
    let data: unknown;
    try { data = raw.length <= 800 ? JSON.parse(raw) : null; } catch { return null; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || Object.getPrototypeOf(data) !== Object.prototype) return null;
    const facts = this.senseFacts();
    if (!facts) return null;
    const proposal = parseSenseProposal(data as Record<string, unknown>, turn.allowed, facts, cleanReason);
    if (!proposal || proposal.options.some(value => value !== 'off') && (this.graver() || this.reads(later))) return null;
    const off = proposal.options.every(value => value === 'off') ? this.openNow(together([proposal.spec.id], this.surely())) : [];
    if (off.length > 1) return this.offerClosing(ticket, owner, replyId, off); // every one they named, not only the one she wrote
    const { spec } = proposal, { card, values } = senseCardView(proposal, facts.perception!, (this.options.id ?? randomUUID)(), replyId);
    if (proposal.options.every(value => value === 'off')) card.detail = this.withFacts(card.detail, [spec.id]);
    this.generation++; // One card per reply, as for a setting.
    this.active = { card, owner, spec: null, sense: spec, values, expiresAt: this.expiry() };
    this.send(owner, card);
    return structuredClone(card);
  }

  private openNow(ids: readonly ClosingId[]): ClosingId[] { return openOf(ids, this.senseFacts(), id => this.currentValue(id) === true); }
  private speaksOf(text: string, id: ClosingId): boolean { return this.specs.some(spec => spec.id === id && this.namedIn(text, spec)); }
  /** Open now and named in the user's own words, beside those the card closes. */
  private leftOpen(held: readonly ClosingId[]): ClosingId[] { return this.openNow(spokenOf(this.said, (text, id) => this.speaksOf(text, id)).filter(id => !held.includes(id))); }
  /** One of those is there that the sentence does not ask to be on: what is wanted of it is still to be read. */
  private unread(held: readonly ClosingId[]): boolean { return this.leftOpen(held).some(id => !wantedOn(id, this.senseTurn?.allowed)); }
  /** What is still so before the tap (she-hears/before-tap.ts), for this turn. */
  private beforeTap(graver: boolean): string | null { return this.hears() ? beforeTap(this.openNow(together(this.surely(), graver ? [] : refusing(this.said)))) : null; }
  /** What the user's own words ask to be off, by themselves. */
  private surely(): ClosingId[] {
    const microphone = this.specs.find(spec => spec.id === 'voice_input');
    return surelyOff(this.said, this.senseTurn?.allowed, microphone ? turnPattern(microphone) : null);
  }
  /** What nobody is to find out afterwards: what stays open of what they named, or of what the setting is near (`near`), and that the call ends with its microphone. */
  private withFacts(detail: string | undefined, held: readonly ClosingId[], near: readonly ClosingId[] = []): string | undefined {
    const left = stillOpen(together(held.length ? this.leftOpen(held) : [], this.openNow(near).filter(id => !held.includes(id))));
    const call = held.includes('voice_input') && this.extras()?.voiceCall === true ? uiCopy('现在正在通话，关掉麦克风会挂断这通电话。') : '';
    return [call, left].filter(Boolean).reduce((all, fact) => all ? uiCopy('{0}{1}', all, fact) : fact, detail ?? '') || undefined;
  }
  /**
   * I-316: the user wants her to stop looking or listening. One that is open becomes its own card, several one card for all of them; what is off already
   * needs none, and nothing else is offered in its place. She may have named it or not: closing takes something back, so the words need not.
   */
  private offerClosing(ticket: number, owner: number, replyId: string, ids: readonly ClosingId[]): ChatSettingCardView | null {
    const open = this.openNow(ids), turn = this.senseTurn;
    if (!open.length || ticket !== this.generation || !this.applier) return null;
    if (open.length === 1) {
      if (isSetting(open[0])) return this.offer(ticket, owner, replyId, JSON.stringify({ id: open[0], value: false }), true);
      this.senseTurn = { generation: ticket, allowed: new Map([[open[0], ['off']]]), facts: turn?.facts ?? null };
      return this.offerSense(ticket, owner, replyId, JSON.stringify({ id: open[0], value: 'off' }));
    }
    const { card, closes } = closingCard(open, (this.options.id ?? randomUUID)(), replyId);
    card.detail = this.withFacts(card.detail, open);
    this.generation++;
    this.active = { card, owner, spec: null, closes, values: new Map(), expiresAt: this.expiry() };
    this.send(owner, card);
    return structuredClone(card);
  }

  /** A tap from the owning window. Unknown, stale or second taps change nothing. */
  async choose(sender: number, request: unknown): Promise<ChatSettingCardView | null> {
    const input = request && typeof request === 'object' && !Array.isArray(request) ? request as Record<string, unknown> : {};
    const active = this.active;
    if (!active || typeof input.proposalId !== 'string' || input.proposalId !== active.card.proposalId || typeof input.choiceId !== 'string')
      return null;
    if (sender !== active.owner) throw new Error('请求来源未授权。');
    if (active.card.state !== 'open') return structuredClone(active.card);
    if (this.now() > active.expiresAt || this.opens(active, active.values.get(input.choiceId)) && this.graver()) {
      this.active = null;
      return this.publish(active, 'expired', cardEnd(active, 'expired', this.desk.current));
    }
    if (input.choiceId === CHAT_SETTING_CANCEL) {
      this.active = null;
      return this.publish(active, 'cancelled', cardEnd(active, 'cancelled', this.desk.current));
    }
    const closes = active.closes?.get(input.choiceId), applier = this.applier, senses = this.facts.senses;
    if (closes && applier && senses) {
      this.publish(active, 'busy', uiCopy('正在切换…'));
      const { state, message } = await closeAll(closes, applier, senses.apply);
      if (this.active === active) this.active = null;
      return this.publish(active, state, message);
    }
    const value = active.values.get(input.choiceId);
    if (value === undefined || !this.applier) return active.told ? structuredClone(active.card) : null; // a button of the card as it was: this is how it stands
    if (active.sense) return this.chooseSense(active, active.sense, value as SenseValue);
    const spec = active.spec;
    if (!spec) return null;
    this.publish(active, 'busy', uiCopy(active.card.confirm ? '请在弹出的确认框里决定。' : '正在修改…'));
    const { result, moved } = await carryOut(active, spec, value, this.desk, this.applier);
    if (moved && this.active === active) return toldAnew(active, spec, value, this.desk);
    this.desk.drop(active);
    if (result.ok) {
      const outcome = result.result as { previous?: unknown; value?: unknown } | null;
      this.changed = { id: spec.id, label: spec.label };
      return outcome && outcome.previous === outcome.value
        ? this.publish(active, 'unchanged', uiCopy('「{0}」本来就是 {1}，没有变化。', active.card.label, settingValueLabel(spec, value)))
        : this.publish(active, 'applied', appliedMessage(spec, value, active.card.label));
    }
    const code = result.error.code;
    if (code === 'denied_by_user' || code === 'confirm_timeout')
      return this.publish(active, 'denied', cardEnd(active, 'denied', this.desk.current));
    return this.publish(active, 'failed', cardEnd(active, { line: uiCopy('没有改成：{0}', uiCopy(result.error.message.slice(0, 120))) }, this.desk.current));
  }

  /**
   * I-159 C: a tap on the copy of the card shown beside her in Unbound (electron/unbound/card-surface.ts, which has checked that it
   * names the card shown there and that she is out). It stands for the owning window and goes through the same `choose`: the same
   * live card, expiry, one tap, consent dialog for a `confirm` setting, and applier. No live card: nothing happens.
   */
  chooseMirrored(request: unknown): Promise<ChatSettingCardView | null> {
    const owner = this.active?.owner;
    return owner === undefined ? Promise.resolve(null) : this.choose(owner, request);
  }

  /** I-137: the tap on a sense card, through the card's own registry (the user's own switch path). */
  private async chooseSense(active: ActiveCard, spec: SenseCardSpec, value: SenseValue): Promise<ChatSettingCardView | null> {
    const apply = this.facts.senses?.apply;
    if (!apply) return null;
    this.publish(active, 'busy', uiCopy('正在切换…'));
    let result: AgentCallResult;
    try { result = await apply(spec.id, value); }
    catch { result = { ok: false, error: { code: 'failed', message: '操作失败。' } }; }
    if (this.active === active) this.active = null;
    const { state, message } = senseResult(spec, value, result);
    return this.publish(active, state, message);
  }

  private senseFacts(): SenseFacts | null {
    try { return this.facts.senses?.read() ?? null; } catch { return null; }
  }

  /** The cards, with whoever this turn is said to as the one a card's setting is read from. */
  private cards(): SettingCards | undefined { const cards = this.options.cards?.(); return cards && this.other !== undefined ? { ...cards, activeId: this.other, beside: true } : cards; }
  private currentValue(id: AgentSettingId): AgentSettingValue | null {
    return settingViews(this.options.settings(), this.cards(), this.extras()).find(view => view.id === id)?.value ?? null;
  }

  private extras(): SettingExtras | undefined { try { return this.facts.extras?.(); } catch { return undefined; } }

  private publish(active: ActiveCard, state: ChatSettingCardState, message: string): ChatSettingCardView {
    active.card = { ...active.card, state, message };
    this.send(active.owner, active.card);
    return structuredClone(active.card);
  }

  private send(owner: number, card: ChatSettingCardView): void {
    try { this.options.send(owner, structuredClone(card)); } catch { /* The window may be gone. */ }
  }

  private expiry(): number { return this.now() + (this.options.ttlMs ?? 5 * 60_000); }
  private now(): number { return this.options.now?.() ?? Date.now(); }
}

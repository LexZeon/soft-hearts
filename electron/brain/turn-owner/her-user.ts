/**
 * c637 R1 (docs/claude/2026-12-25-audit-c642-643-turn.md): what the one a turn is said to knows of the user. Profile, diary, plans and special days belong to
 * one character each, and the hosts that keep them are bound to the desktop companion. On a turn said to someone else on stage
 * they are asked through this: her files, her mood, her card's language. Null on the desktop companion's own turn (everything as before). On a
 * visitor's turn she still knows what she knows (I-135: her memory is not taken away), as the desktop companion does; the caller keeps nothing of it.
 */
import { cardLanguageOf, type CardLanguage } from '../../../shared/foundation/character-card';
import type { BesideTurn, UserProfileScope } from '../../memory';

export interface HerUser {
  readonly characterId: string;
  /** Her profile and plan list's id; '' while nothing of hers may be read. */
  readonly scope: string;
  texts(): readonly string[] | null;
  language(): CardLanguage;
  userState(): string | null;
  hurt(): boolean;
  /** Her profile as this turn may use it, or null (「允许记录」 off, or it cannot be read). */
  readonly beside: BesideTurn | null;
}

export interface HerUserReader {
  ownerScope?(characterId?: string): UserProfileScope;
  moodOf?(characterId: string): { readonly snapshot: object } | null;
  userState?: { current(characterId: string): { state?: string | null } | null };
}

export async function herUser(input: { owner: string | undefined; current: string | undefined; companion: HerUserReader; card(): unknown;
  profiles: { readonly beside?: { open(scope: UserProfileScope): Promise<BesideTurn | null> } } | null | undefined }): Promise<HerUser | null> {
  const { owner, companion } = input;
  if (!owner || owner === input.current) return null;
  let beside: BesideTurn | null = null;
  try { const scope = companion.ownerScope?.(owner); if (scope?.characterId === owner) beside = await input.profiles?.beside?.open({ characterId: owner, providerScope: scope.providerScope }) ?? null; }
  catch { beside = null; } // not readable: she is given nothing of the user's, and never the desktop companion's
  return {
    characterId: owner, scope: beside?.scopeId ?? '', beside,
    texts: () => beside?.texts() ?? null,
    language: () => cardLanguageOf(input.card() as Parameters<typeof cardLanguageOf>[0]),
    userState: () => companion.userState?.current(owner)?.state ?? null,
    hurt: () => (companion.moodOf?.(owner)?.snapshot as { hurt?: unknown } | undefined)?.hurt !== undefined,
  };
}

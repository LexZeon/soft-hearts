export type EditionChannel = 'stable' | 'development';
export type EditionSlot = 'chat' | 'smallCalls' | 'channel' | 'tasks';
import type { EditionModels, LackableFeature } from './edition-features.mjs';
export type { EditionModels, LackableFeature } from './edition-features.mjs';
export type EditionSignIn = 'program' | 'api-key';
export interface EditionAgent { readonly name: string; readonly program: string; readonly command: string; readonly models: EditionModels; readonly signIn: EditionSignIn }
export const SIGN_IN: readonly EditionSignIn[];
export const OPTIONAL_EDITION_FIELDS: readonly string[];
export interface Edition {
  readonly about: string;
  readonly schema: 1;
  readonly id: string;
  readonly product: {
    readonly name: string;
    readonly packageName: string;
    readonly appId: string;
    readonly profileFolders: Readonly<Record<EditionChannel, string>>;
    readonly shortcuts: Readonly<Record<EditionChannel | 'source', string>>;
    readonly channelServers: Readonly<Record<EditionChannel, string>>;
  };
  readonly agents: Readonly<Record<string, EditionAgent>>;
  readonly slots: Readonly<Record<EditionSlot, string>>;
  readonly lacks: readonly LackableFeature[];
}
export const SLOT_GROUPS: Readonly<Record<EditionSlot, 1 | 2 | 3 | 4>>;
export const CHANNELS: readonly EditionChannel[];
export const EDITION_FIELDS: readonly string[];
export function parseEdition(raw: unknown): Edition;
export const EDITION: Edition;
export function slotAgent(slot: EditionSlot, edition?: Edition): EditionAgent & { readonly id: string };
export const SLOT_AGENTS: Readonly<Record<EditionSlot, EditionAgent & { readonly id: string }>>;
export function isDevelopmentProfile(profileDirectory: string, edition?: Edition): boolean;
export function editionHas(feature: LackableFeature, edition?: Edition): boolean;
export function editionLacksText(feature: LackableFeature, edition?: Edition): string | null;
export function keyAgent(edition?: Edition): EditionAgent & { readonly id: string };
export const KEY_AGENT: EditionAgent & { readonly id: string };
export const KEY_FALLBACK_NAME: string | null;

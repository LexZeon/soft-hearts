// Types for real-shots-plan.mjs (the pure parts of the real-picture shots), so TypeScript tests can import it. Keep in step with the .mjs.
import type { HerActionId } from '../../shared/actions/her-actions';

export interface ShotCamera { id: string; kind: 'window' | 'face'; yaw: number; title: string }
export interface HeadAction { id: string; command: string; title: string }
export type ArmPickKind = 'highest' | 'apart' | 'together' | 'to-face';
/** An arm action's moment, by humanoid bone names. */
export interface ArmPick { kind: ArmPickKind; points: readonly string[]; ref?: string }
export interface ArmAction { id: string; action: HerActionId; command: string; frames: number; rate: number; title: string; moment: string; pick: ArmPick | null }
/** What the page tracker gets (real-shots-page.mjs trackStart), with scene node names. */
export interface ArmTrack { bones: string[]; pick: { kind: ArmPickKind; points: string[]; ref: string | null } | null; minMoved: number }
export interface ArmCamera { id: string; yaw: number; title: string }
export type VowelRole = 'aa' | 'ih' | 'ou' | 'ee' | 'oh';
export interface MouthSpec { id: string; title: string; vowel: VowelRole; mood: string | null }
export interface Shot { id: string; order: string; title: string }
/** The app's saved camera (shared/foundation/settings.ts CameraConfig), as the tool reads and writes it. */
export interface SavedCamera { yaw: number; pitch?: number; distance: number; fov: number; targetX: number; targetY: number; targetZ?: number; [key: string]: unknown }
export interface HeadRegion { x: number; y: number; axisXX: number; axisXY: number; axisYX: number; axisYY: number; [key: string]: unknown }
export interface Size { width: number; height: number }
export interface VrmFacts {
  version: '1.0' | '0.x' | 'plain';
  headName: string | null;
  headNodeName: string | null;
  /** Humanoid bone -> scene node name, for the arm bones and the head the file names. */
  boneNodeNames: Record<string, string>;
  armNodeNames: string[];
  meshes: { index: number; name: string; targets: string[] }[];
  presets: string[];
}
interface Vector { x: number; y: number; z: number }

export const CAMERAS: readonly ShotCamera[];
export const HEAD_ACTIONS: readonly HeadAction[];
export const ARM_ACTIONS: readonly ArmAction[];
export const ARM_CAMERAS: readonly ArmCamera[];
export const ARM_BONES: readonly string[];
export const ARM_MIN_MOVED_DEG: number;
export function armWatchMs(action: Pick<ArmAction, 'frames'> & { rate?: number }): number;
export function armTrack(action: Pick<ArmAction, 'pick'>, facts: Pick<VrmFacts, 'boneNodeNames' | 'armNodeNames'> | null | undefined): ArmTrack;
export function armShotId(camera: Pick<ArmCamera, 'id'>, action: Pick<ArmAction, 'id'>): string;
export const VOWEL_ROLES: readonly VowelRole[];
export const MORPH_ALIASES: Readonly<Record<VowelRole, readonly string[]>>;
export function morphNameFor(role: VowelRole, names: Iterable<string>): string | null;
export const MOUTH_SPECS: readonly MouthSpec[];
export function peakFor(role: VowelRole, names: Iterable<string>, peaks: Record<string, number> | null | undefined, fallback?: number): { value: number; source: 'measured' | 'aa-peak' | 'fallback' };
export function sanitizeNodeName(name: unknown): string;
export function vrmFacts(bytes: Uint8Array): VrmFacts;
/** Facts for any model file: a .pmx gets the standard MMD bone names, anything else goes through vrmFacts. */
export function modelFacts(file: string, bytes: Uint8Array): VrmFacts;
export function isArmShot(id: unknown): boolean;
export function cameraBasis(camera: { yaw: number; pitch?: number }): { forward: Vector; right: Vector; up: Vector };
export function orbitCamera<C extends SavedCamera>(base: C, yaw: number): C;
export function faceStep<C extends SavedCamera>(camera: C, region: HeadRegion, window: Size, options?: { unitFraction?: number; minDistance?: number; gain?: number; fixedScale?: boolean }): C;
export function readoutTrusted(before: { camNow: string | null } | null | undefined, now: { fresh: boolean; camNow: string | null } | null | undefined): boolean;
export function meanRegion<R extends HeadRegion>(regions: readonly R[]): R;
export function sameCamera(a: SavedCamera | null | undefined, b: SavedCamera | null | undefined): boolean;
export function faceError(region: HeadRegion, window: Size, options?: { unitFraction?: number; fixedScale?: boolean }): { centre: number; size: number };
export function mosaicLayout(options: { count: number; width: number; height: number; label?: number; title?: number; gap?: number }): { width: number; height: number; label: number; title: number; cells: { x: number; y: number }[] };
export function safeName(text: unknown): string;
export type PhysicsPart = 'hair' | 'chest';
export const PHYSICS_PARTS: readonly PhysicsPart[];
export function parseModelArg(arg: unknown): { file: string; physics: PhysicsPart[] };
export function physicsSwitches(physics?: readonly PhysicsPart[]): Record<PhysicsPart, { enabled: boolean }>;
export function physicsLine(physics?: readonly PhysicsPart[]): string;
export function modelLabels(files: readonly string[], physics?: readonly (readonly PhysicsPart[] | undefined)[]): string[];
export function shotList(): Shot[];
export function renderReadme(input: { when: string; commit: string; models: unknown[]; shots: readonly Shot[]; bg: string; window?: Size | null; mosaics: readonly string[] }): string;

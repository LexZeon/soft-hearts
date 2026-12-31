/**
 * Her hair and chest physics and the soft layer on the full-screen page (moved out of src/unbound/main.ts on 2026-11-21,
 * docs/claude/2026-11-21-unbound-full-ACH.md, so the page file only shrinks): the companion's physics setting held to the quality tier's cap,
 * whether the model has anything to move, and the Ammo runtime loaded only when it does.
 *
 * Since 12-05 (Codex C-461 item 2, docs/claude/2026-12-05-fullscreen-physics-stance-fixes.md) a saved setting is configured in place on the
 * adapter she already has (a part switched off fades and frees its world; one switched on is built; a lab tuning is retuned inside), so her
 * hair never drops its swing at a save. The Ammo load is asked once per figure and belongs to the request (generation) that asked it: a late
 * success or failure of a request that a switch-off or a new figure retired neither attaches nor marks anything.
 */
import { normalizeModelPhysicsSettings } from '../../shared/stage/model-physics'; // direct, not via ../../shared/stage: through the page rollup moves the stage's shared modules into the chunk the Unbound window loads too (docs/claude/2026-11-16-overhaul-parts-4.md)
import { LocalModelPhysics, guessSprings, probeModelPhysicsSupport } from '../stage/model-physics';
import type { AmmoModule } from '../stage/ammo-runtime';
import { capQuality, type PerfTier } from '../../shared/unbound/perf-tiers';
import type { UnboundScene } from '../../shared/unbound/scene';
import type { UnboundFigure } from './figure';
import { StandardBody } from './model/standard-body';

/** The companion's physics setting, held to the tier's cap. */
export function physicsSettingsFor(s: UnboundScene, tier: PerfTier) {
  const settings = normalizeModelPhysicsSettings(s.physics ?? undefined);
  return { ...settings, quality: capQuality(settings.quality, tier.physicsCap) };
}
/** A tier (or the setting) changed: her physics budget in place, and a VRM's own springs. */
export function configureFigurePhysics(target: UnboundFigure, settings: ReturnType<typeof physicsSettingsFor>): void {
  target.configurePhysics(settings);
  StandardBody.ofMesh(target.mesh)?.configurePhysics(settings);
}

async function loadFigureAmmo(): Promise<AmmoModule> {
  return (await import('../stage/ammo-runtime')).loadAmmo();
}

/**
 * Keeps her physics with the scenes. `current()`: she is still the figure shown (main.ts also retires it when another model starts loading).
 * The load is injectable for tests; the page uses the lazy Ammo runtime.
 */
export class FigurePhysicsSync {
  private key: string | undefined;
  private target: UnboundFigure | null = null;
  private support: ReturnType<typeof probeModelPhysicsSupport> | null = null;
  private generation = 0;
  private fresh = false;
  private pending: Promise<void> | null = null;
  private latest: UnboundScene | null = null;

  constructor(private readonly loadAmmo = loadFigureAmmo) {}

  /** This scene's physics is not what was last given to her (or her last load failed: the same settings may try again). */
  differs(s: UnboundScene): boolean { return JSON.stringify(s.physics ?? null) !== this.key; }

  async sync(target: UnboundFigure, s: UnboundScene, tier: () => PerfTier, current: () => boolean): Promise<void> {
    if (!current()) return;
    if (this.target !== target) {
      this.target = target;
      this.support = null;
      this.fresh = true;
      this.pending = null;
      this.generation++;
    }
    this.key = JSON.stringify(s.physics ?? null);
    this.latest = s;
    const settings = physicsSettingsFor(s, tier());
    if (this.fresh) { this.fresh = false; const guessed = StandardBody.ofMesh(target.mesh) || target.hasPhysics ? null : guessSprings(target.mesh); if (guessed) target.attachPhysics(guessed); } // I-318: an MMD model with no physics of its own
    configureFigurePhysics(target, settings);
    target.configureJelly(settings); // after it: the soft layer leaves alone what the physics moves

    // An existing MMD adapter fades a part out and frees its world, and retunes the affected physics internally.
    // A VRM's native springs were configured above. Neither needs another adapter.
    if (target.hasPhysics || StandardBody.ofMesh(target.mesh)) return;
    const hair = settings.hair.enabled && settings.hair.strength > 0;
    const chest = settings.chest.enabled && settings.chest.strength > 0;
    if (hair || chest) this.support ??= probeModelPhysicsSupport(target.mesh);
    if (!(hair && this.support?.hair.supported) && !(chest && this.support?.chest.supported)) {
      if (this.pending) { this.generation++; this.pending = null; }
      return;
    }
    if (this.pending) return this.pending;

    // Keep one load for this request, even if the user moves more sliders. A switch off or a new figure retires it.
    const generation = ++this.generation;
    const valid = () => this.target === target && this.generation === generation && current();
    this.pending = this.loadAmmo().then(ammo => {
      if (valid()) target.attachPhysics(new LocalModelPhysics(target.mesh, ammo, physicsSettingsFor(this.latest ?? s, tier())));
    }).catch(() => {
      if (valid()) this.key = undefined; // no adapter was attached; the next scene can retry, including the same settings
    }).finally(() => {
      if (this.generation === generation) this.pending = null;
    });
    return this.pending;
  }
}

import { readableProfile, type UserProfilePage, type UserProfileView } from '../../shared/memory/user-profile-ui';

/** Renderer ordering only; the host remains the authority for all writes. */
export class ProfileViewGate {
  view: UserProfileView | null = null;
  /** Whose page it is: `view`'s, or hers whose profile cannot be read. Null is nobody's. */
  get page(): string | null { return this.view?.scopeId ?? this.unreadable; }
  private unreadable: string | null = null;
  sequence = 0;
  private floor = -1;
  private barrier = false;
  event(value: UserProfilePage): boolean {
    this.sequence++;
    const view = readableProfile(value);
    if (view) return this.accept(view);
    this.floor = Math.max(this.floor, this.view?.generation ?? -1);
    this.barrier = true; this.view = null; this.unreadable = value?.scopeId ?? null;
    return true;
  }
  snapshot(sequence: number, value: UserProfilePage): boolean {
    if (sequence !== this.sequence) return false;
    const view = readableProfile(value);
    return view ? this.accept(view) : this.event(value);
  }
  response(scope: string, value: UserProfileView): boolean {
    if (!this.view || this.view.scopeId !== scope || value.scopeId !== scope) return false;
    return this.accept(value);
  }
  private accept(value: UserProfileView): boolean {
    if (!Number.isSafeInteger(value.generation) || !Number.isSafeInteger(value.revision)) return false;
    if (value.generation < this.floor || (this.barrier && value.generation <= this.floor)) return false;
    const old = this.view;
    // One click has one generation. Its broadcasts and response can cross in transit.
    const phase = (v: UserProfileView) => v.recordingSaving ? 0 : v.recordingUnsaved ? 1 : 2;
    if (old && old.generation === value.generation && phase(value) < phase(old)) return false;
    if (old && (value.generation < old.generation
      || (value.generation === old.generation && (value.scopeId !== old.scopeId || value.revision < old.revision)))) return false;
    this.floor = Math.max(this.floor, value.generation); this.barrier = false; this.view = value; this.unreadable = null; return true;
  }
}

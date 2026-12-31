/**
 * I-209 step 3: every character on stage is her own host with her own place keeper (electron/unbound/place-keeper.ts), but the two place
 * files are one book each (shared/unbound/company/place-book.ts). Two keepers writing their whole book would undo each other's last write.
 * So each keeper gets its own port onto one shared book per file: a keeper's write changes only her own record in the book (the one whose
 * id the port carries), and the whole book is written. A one-record file from before (`legacy`) belongs to the one you talk with: only her
 * port reads it as hers; an extra's port never sees it (she would take it as her own), and an extra's write gives it to the one you talk with
 * first, so it is never lost.
 */
import { emptyPlaceBook, parsePlaceBook, placeBookFile, type PlaceBook } from '../../../shared/unbound/company/place-book';
import type { SavedPlace } from '../../../shared/unbound/life/place-record';
import type { PlaceFilePort } from '../place-keeper';
import { stepQueue, type HeldFile } from '../../foundation/held-file';

type BookFile = ReturnType<typeof placeBookFile>;

export class SharedPlaceBook {
  private book: PlaceBook = emptyPlaceBook();
  private loading: Promise<void> | null = null;
  private read = false;
  private readonly queued = stepQueue();
  /** The last write made straight away. One asked for during a step is in `queued`, in its order: waiting for it here would be waiting for oneself. */
  private flushed: Promise<unknown> = Promise.resolve();
  private holding = 0;
  /** While a step is rewriting the file (null: none is): no read for the book begins then, it would bring back what was there before. */
  private rewriting: Promise<void> | null = null;
  /** Deleting a character (foundation/held-file.ts): her record leaves the book and comes back with her. */
  readonly recyclable: HeldFile = {
    // A keeper's write asked for during the step waits until it is over, and is then made from the book as it is left.
    // The step reads and rewrites the file itself, so a book that cannot be read just now does not stop it.
    hold: run => this.queued(async () => { this.holding++; let over = () => {};
      try {
        await this.flushed; await this.load().catch(() => undefined); // the read last: nothing comes between it and the rewrite
        this.rewriting = new Promise<void>(resolve => { over = resolve; });
        return await run();
      } finally { this.rewriting = null; over(); this.holding--; } }),
    held: (id, value) => {
      const place = value === undefined ? null : parsePlaceBook({ version: 2, places: { [id]: value } }).places.get(id) ?? null;
      if (place) this.book.places.set(id, place); else this.book.places.delete(id);
    },
  };

  /** `file`: the real file (the profile's store); `primary`: the card of the one you talk with now (null: unknown). */
  constructor(private readonly file: PlaceFilePort & { clear?(): void | Promise<void> },private readonly primary: () => string | null) {}

  /** A keeper's port: `id()` is whose keeper it is (null: the one you talk with, as before I-209); `legacy`: this port may read a file from before. */
  portFor(id: () => string | null, legacy: boolean): PlaceFilePort & { clear(): void | Promise<void> } {
    return {
      recyclable: this.recyclable,
      load: async () => { await this.load().catch(() => undefined); return this.view(legacy); },
      save: value => this.save(id(), value),
      clear: () => this.save(id(), null),
    };
  }

  /** Reads the file once. A read that fails is not an empty book: nothing is written until one succeeds, and the next call reads again. */
  private load(): Promise<void> {
    return this.loading ??= this.readFile().catch(error => { this.loading = null; throw error; });
  }

  private async readFile(): Promise<void> {
    while (this.rewriting) await this.rewriting; // only when the step's own read failed: else the book is read already
    this.book = parsePlaceBook(await this.file.load());
    this.read = true;
  }

  /** What a keeper reads: the book (and, for the one you talk with, a one-record file from before as it was). */
  private view(legacy: boolean): unknown {
    if (this.book.legacy) return legacy ? { ...this.book.legacy } : placeBookFile(this.book.places);
    return placeBookFile(this.book.places);
  }

  /** One keeper's write: only her own record changes (null: removed). */
  private save(id: string | null, value: SavedPlace | BookFile | null): void | Promise<void> {
    if (!this.read) return this.load().then(() => this.save(id, value)); // never written before it is read: an empty book would go over what the file holds
    if (!id) { // the one keeper without characters (before I-209): its whole record, as it always wrote it; never over places kept per character
      if (this.book.places.size) return Promise.reject(new Error('whose place this is cannot be told just now'));
      this.book = value ? parsePlaceBook(value) : emptyPlaceBook();
      return this.flush();
    }
    if (this.book.legacy) { // a file from before is the one you talk with's (the keeper of hers would have adopted it the same way)
      const owner = this.primary() ?? id;
      if (!this.book.places.has(owner)) this.book.places.set(owner, this.book.legacy);
      this.book.legacy = null;
    }
    const written = value ? parsePlaceBook(value) : emptyPlaceBook();
    const own = written.places.get(id) ?? null;
    if (own) this.book.places.set(id, own); else this.book.places.delete(id);
    return this.flush();
  }

  /** The file's own answer goes back to the keeper (a failed write must not look like a kept place); a throw or a rejection reaches it the same way. */
  private flush(): void | Promise<void> {
    if (this.holding) return this.queued(() => this.put());
    const written = this.put();
    this.flushed = Promise.resolve(written).catch(() => undefined);
    return written;
  }
  private put(): void | Promise<void> {
    if (this.book.legacy) return this.file.save(this.book.legacy);
    if (this.book.places.size) return this.file.save(placeBookFile(this.book.places));
    return this.file.clear?.();
  }
}

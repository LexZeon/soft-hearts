/** Her turns that are still going, typed and spoken. Each is taken out once, however it ended (whole, stopped, failed): `over` hears of every one (I-117: the help card's question). */
export class OpenTurns<Turn extends { readonly id: string }> extends Set<Turn> {
  constructor(private readonly over: (id: string) => void) { super(); }
  override delete(turn: Turn): boolean {
    const had = super.delete(turn);
    if (had) this.over(turn.id);
    return had;
  }
}

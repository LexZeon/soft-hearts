/**
 * Where she goes in the picture (I-271): the zoom is round her, not round the screen. All in shares of the picture (0..1, y down). Given where
 * her own framing has her (`own`: feet on the floor line while she fits, crown under the top, her face in the middle close up:
 * shared/unbound/framing/floor.ts) and where she projects after the turn (`turned`), says where her face goes:
 *   - she fits: her feet stay on the same floor line; too tall for that: her crown stays under the top and her feet sink, as when she walks near;
 *   - to the side she keeps her place, drawn in as she grows so she is not cut by the edge;
 *   - the user's pan on top; her face never leaves the picture, so she cannot be lost.
 * With zoom 1, no turn and no pan the answer is exactly her own framing.
 */
export interface HerPicture { headX: number; headY: number; feetY: number; crownY: number }
export interface PictureFrame { /** The floor line and the top margin. */ lineY: number; topY: number; /** Width over height. */ aspect: number }
export interface PlaceInput { own: HerPicture; turned: HerPicture; frame: PictureFrame; zoom: number; panX: number; panY: number; /** How much of her own place is kept (setup.ts). */ keepOwn: number; /** Half her width before the zoom (a share of the picture's width). */ halfWidth: number }

const EDGE = 0.07, FACE_X = [0.06, 0.94] as const, FACE_Y = [0.07, 0.9] as const;
/**
 * Growing past the screen: the feet leave the line evenly over this much (a share of the height) until the crown stays under the top. No
 * corner (zooming passes here at its quickest), and it begins a little before she fills the screen, so the crown ends exactly under the top.
 */
const SINK = 0.14;
const sink = (over: number) => { const d = over + SINK / 2; return d <= 0 ? 0 : d >= SINK ? over : d * d / (2 * SINK); };
/** As big as this her face stays in the middle instead of her crown under the top (min(a, MIDDLE), rounded). */
const MIDDLE = 0.5, ROUND = 0.12;
const toMiddle = (a: number) => { const h = Math.max(ROUND - Math.abs(a - MIDDLE), 0) / ROUND; return Math.min(a, MIDDLE) - h * h * ROUND / 4; };
const rule = (her: HerPicture, zoom: number, { lineY, topY }: PictureFrame) => {
  const onLine = lineY - zoom * (her.feetY - her.headY);
  return onLine + sink(toMiddle(topY + zoom * (her.headY - her.crownY)) - onLine);
};
/** `raw` inside the range, where `own` (without the user's camera) is always allowed. */
const keep = (raw: number, own: number, [lo, hi]: readonly [number, number]) => Math.min(Math.max(hi, own), Math.max(Math.min(lo, own), raw));

export function facePlace(p: PlaceInput): { x: number; y: number } {
  const { own, turned, frame, zoom } = p;
  const inset = (z: number) => 0.5 - Math.max(EDGE, Math.min(0.42, p.halfWidth * z));
  const draw = zoom > 1 ? inset(zoom) / inset(1) : 1;
  // What her own framing does beyond the rule (her face lower, on its way to the middle, when she is near): kept as far as the setup says, and
  // let go as the user draws back, so that her feet come to the line.
  const own1 = (own.headY - rule(own, 1, frame)) * p.keepOwn * Math.exp(-((Math.min(0, Math.log(zoom)) / 0.16) ** 2));
  const y = rule(turned, zoom, frame) + own1;
  return { x: keep(0.5 + (own.headX - 0.5) * draw + p.panX / frame.aspect, own.headX, FACE_X), y: keep(y + p.panY, own.headY, FACE_Y) };
}

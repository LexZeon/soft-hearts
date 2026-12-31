/**
 * 表演层 × 软软的 (the soft layer, src/stage/deform/, README there): the seam where a beat may drive the soft layer too, not only bones
 * and morphs. 变形器"" — every motion system asks what the soft layer can do.
 *
 * Step 1 builds no drive: `PERFORMANCE_KNOBS.soft.enabled` is false and the window's performance frame carries `soft: null`. What already
 * reaches the soft layer through its own inputs, with no code here: the face frame's `softFace` (盒 reads laugh and surprise, window-face.ts
 * boxFace) and `puff` (鼓 reads the pout) are taken from the expression the layer plays, so they follow its timing (the lead face).
 *
 * Planned (each through an input the soft layer already reads or a new input field of that tool, never shader code here; the tool's
 * tier caps, 0.3 s fades, nothing below the hips and nothing on vertices physics owns all stay the soft layer's):
 *   - anticipation before a big beat (a laugh, a nod down): a small squash, 盒 box, 'acted' tier;
 *   - the settle after a stop or a landing: a bounce, 盒 box, 'acted' tier (the box has a landing already: `lift`);
 *   - a smile's rise: cheeks lifting, 鼓 puff (a cheek lift drive, not the pout's swell), 'acted' tier;
 *   - a surprise beat: the pupil contracting and the highlight lagging, 眼 eyes, 'acted' tier;
 *   - a head turn's end: loose hair trailing and landing, 晃 sway (R-zzz-motion 第 4 条: a designed landing, then the springs).
 * A beat names its tool and a share of the tier's cap (0..1); the soft layer clamps it to its tier.
 *
 * Order (R-deform-usage 12-14, 第 1 条): core motion → physics → squash and secondary bounce; a soft beat is the last stage and stays small.
 * Starting values for when these are built (R-deform-usage 第 4 条, inferred, to be tuned in the real render; frames at 30 fps):
 *   - smile cheek lift (鼓): 1–2% of head width, up in 3–5 frames, down in 6–8; on a squint the eyes lead the cheeks by about 2 frames;
 *   - anticipation squash (盒): 30–50% of the move for 2–4 frames;
 *   - follow-through bounce (盒): 15–25% for 6–10 frames;
 *   - a contact dent (a poke, a pat; 贴): 3–6%, in 2–3 frames, back in 6–10 with one 15–20% rebound;
 *   - breathing (盒's breath input, 第 3 条): hips → chest (a slight swell, 100–200 ms before the shoulders) → shoulders → arms about
 *     100 ms later; the in-breath about 55–60% of the cycle.
 * Later tools named there (room only): a view-angle face correction, a smear on the fastest 1–2 frames, head squash-stretch as the last stage.
 */
export type SoftTool = 'box' | 'puff' | 'eyes' | 'sway';
export interface SoftBeatDrive {
  tool: SoftTool;
  /** What it does in that tool ('squash', 'bounce', 'cheekLift', 'pupil', 'trail'). */
  kind: 'squash' | 'bounce' | 'cheekLift' | 'pupil' | 'trail';
  /** Share of the tool's 'acted' tier cap now (0..1, eased in and out by the beat's envelope). */
  amount: number;
}
/** What the performance asks of the soft layer this frame; null: nothing (always, in step 1). */
export type PerformanceSoft = readonly SoftBeatDrive[] | null;

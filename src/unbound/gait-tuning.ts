/**
 * The gait's tuning (moved out of gait.ts on 2026-12-14, I-192 step in, to keep gait.ts under the 40 KB file limit; values unchanged).
 * gait.ts imports them; nothing else should.
 */
/** In the air her feet tuck up by this much of the apex height (knees bend a little), on a bump that is still at both ends. */
export const HOP_TUCK = 0.3;
/** Take-off on her toes: this much of the full toe rise (hop.ts plans the path). */
export const HOP_TAKEOFF_TOES = 0.85;

// ---- tuning (first picks; Codex c228 §7 candidates where it has them) --------------------------------------------------------
/** Farther than this, she turns and walks; nearer, she steps sideways or back without turning (m, with hysteresis below). */
export const TRAVEL_START_M = 0.6, TRAVEL_END_M = 0.12;
export const SIDE_STEP_MAX_MPS = 0.35;
export const BRAKE_MPS2 = 0.6;
/** I-203: a brisk step (GaitKnobs.brisk, only while an action asks): it brakes this hard and its speed follows this spring. Never by default. */
export const BRISK_BRAKE_MPS2 = 1.6, BRISK_ARRIVE_GAIN = 4, BRISK_VELOCITY_SPRING = { hz: 2.0, eased: true } as const;
/** Final approach gain (1/s): speed = gain × distance near the goal, so she arrives without a jolt. */
export const ARRIVE_GAIN = 2;
export const VELOCITY_SPRING = { hz: 1.2, eased: true } as const;
export const HEADING_SPRING = { hz: 0.55, eased: true } as const;
export const MIN_DOUBLE_SUPPORT_S = 0.05;
export const START_STEP_M = 0.02, START_STEP_AFTER_S = 0.5;
/** Her root's speed is predicted this far ahead when braking (the velocity springs' lag), so she stops on the goal, not past it. */
export const BRAKE_LOOKAHEAD_S = 0.3;
/** Her root is farther than this from its goal: she puts a raised foot down and walks there (nearer, a single stance holds her where she is). */
export const STANCE_TRAVEL_M = 0.03;
/** I-292: a step onto a foothold while she stands: slower and lower than a walking step; a foothold is never farther than this from the foot's place (m, rad). */
export const FOOTHOLD_OFF_M = 0.02, FOOTHOLD_OFF_YAW = 0.12; // a foot this far off its own spot steps there (any size of her stance; under her: SETTLE_ERROR_M, SETTLE_YAW)
/** Its lift goes by how far it goes (of that way), at least so much: 2 cm up for 5 cm along was a foot that started for no reason, its shadow with it (I-312, 2026-12-27). */
export const FOOTHOLD_LIFT = 0.3, FOOTHOLD_LEAST_M = 0.01;
export const FOOTHOLD_STEP_S = 0.68, FOOTHOLD_CLEARANCE_M = 0.022, FOOTHOLD_MAX_M = 0.08, FOOTHOLD_MAX_YAW = 0.6;
export const SETTLE_ERROR_M = 0.035, SETTLE_YAW = 0.17, MOVING_YAW = 0.3;
/** Fraction of the step length a foot lands ahead of her hips at cruising speed (and falls behind before it steps). */
export const LEAD = 0.6;
export const STAND_CROUCH_M = 0.006;
export const BOB_M = 0.008;
export const SWAY = 0.45;
export const WEIGHT_SHIFT_M = 0.018, WEIGHT_SHIFT_HZ = 0.075;
export const RAISE_M = 0.07, RAISE_S = 0.5, LOWER_S = 0.45, SHIFT_MIN_S = 0.6, SHIFT_TIMEOUT_S = 2.5;
export const SINGLE_MARGIN_M = 0.012;
export const COM_GAIN = 1.5, COM_LIMIT_M = 0.05;
/** Heel-off: none until the ankle is this far behind its hip, full pitch (rad) by the second distance. */
export const HEEL_FROM_M = 0.06, HEEL_FULL_M = 0.24, HEEL_MAX = 0.45;
/** Heel-off counts only walking forward: her velocity along her facing over max(speed, this) (m/s), 0..1. */
export const HEEL_SPEED_MPS = 0.05;
/** A foot that has just landed eases into its heel-off over this long (s), so landing never snaps the ankle. */
export const LAND_ROLL_S = 0.15;
/**
 * I-203: a foot that lands while she is up on her toes eases onto them over this long (s). It used to take the whole tiptoe pitch the frame it
 * landed: the ankle jumped up ~4 cm and her hips with it (measured: a kiss whose step in ended on her toes, 4 cm in one frame).
 */
export const TOE_LAND_S = 0.4;
/** U2 (peek-lens): up on her toes, both planted feet rolled about their toes by up to this much (rad); her hips rise by the same lift. */
export const TIPTOE_MAX = 0.5;
export const TIPTOE_SPRING = { hz: 1.0, eased: true } as const;
export const LOOSE_HEEL_SPRING = { hz: 1.3, eased: true } as const, LOOSE_HEEL_MAX = 0.6; // a loose leg's heel (GaitKnobs.heels)
/** A step's horizontal travel runs between these fractions of the swing (lift first, place last). */
export const STEP_LIFT_FIRST = 0.1, STEP_PLACE_FROM = 0.85;

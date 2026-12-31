/**
 * The soft dark of her own underside while she is down (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md). Drawn figures are lit
 * alike from top to bottom: lying on her side she looked like a cut-out laid on the floor. Whatever of her is near the floor gets a little of its
 * dark, more where it faces down, the way a round body does. Only how it is coloured: nothing moves, and it comes and goes with how far down she is.
 */
/** Darkest at the floor, how high it reaches (of her height), and how much of it a side that faces up still gets. */
export const UNDERSIDE = Object.freeze({ dark: 0.42, high: 0.17, up: 0.35 });
const MARK = '/* soft-hearts underside v1 */', COMMON = '#include <common>', PROJECT = '#include <project_vertex>', f = (n: number) => n.toFixed(3);

/** How much of its light a place keeps: `high` over the floor (of her height), `facing` up 1 .. down -1 (the shader's own sum; tests read this one). */
export function keepsLight(high: number, facing: number, share: number): number {
  const t = Math.min(1, Math.max(0, high / UNDERSIDE.high)), near = 1 - t * t * (3 - 2 * t), under = 0.5 - 0.5 * facing;
  return 1 - share * UNDERSIDE.dark * near * (UNDERSIDE.up + (1 - UNDERSIDE.up) * under);
}

/** Both sources changed, or null: the shader lacks the places. `shLie` (sleep-ground.ts): x the floor, y how far she is down, z a 400th of her height. */
export function injectUnderside(vertex: string, fragment: string): { vertex: string; fragment: string } | null {
  if (vertex.includes(MARK)) return { vertex, fragment };
  const end = fragment.lastIndexOf('}'); if (end < 0 || !vertex.includes(COMMON) || !vertex.includes(PROJECT) || !fragment.includes(COMMON) || !fragment.includes('gl_FragColor')) return null;
  const lit = /\bvNormal\b|<normal_pars_fragment>/.test(fragment);
  return {
    vertex: vertex.replace(COMMON, () => `${COMMON}\n${MARK}\nvarying float shHigh;`).replace(PROJECT, () => `${PROJECT}\nshHigh = ((modelMatrix * vec4(transformed, 1.0)).y - shLie.x) / max(1e-6, shLie.z * 400.0);`),
    fragment: `${fragment.slice(0, end)}
if (shLie.y > 0.0) {
  float shUnder = 0.5;
  ${lit ? `#ifndef FLAT_SHADED
  shUnder = 0.5 - 0.5 * dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
  #endif` : ''}
  float shKeep = 1.0 - shLie.y * ${f(UNDERSIDE.dark)} * (1.0 - smoothstep(0.0, ${f(UNDERSIDE.high)}, shHigh)) * mix(${f(UNDERSIDE.up)}, 1.0, shUnder);
  gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.9, 1.06), 1.0 - shKeep) * shKeep;
}
${fragment.slice(end)}`.replace(COMMON, () => `${COMMON}\nvarying float shHigh; uniform vec4 shLie;`),
  };
}

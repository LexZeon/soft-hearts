/**
 * What a name says a thing is, by the words models use (Japanese, English, Chinese). Materials, meshes and bones are read the same
 * way; a name is only a hint: the finders combine it with where the points are and what moves them.
 */

export const ROLE_HAIR = 1, ROLE_EYE = 2, ROLE_FACE_DETAIL = 4, ROLE_SKIRT = 8, ROLE_CLOTH = 16, ROLE_HIGHLIGHT = 32, ROLE_OVER_EYE = 64;

// Order matters in `roleOfName`: brows, lashes and eye lines are the face's own decoration, not the eye.
const FACE_DETAIL = /eyeline|eyelash|eyebrow|eyebrows|brow|lash|まつ毛|まつげ|睫毛|眉|アイライン|eyeshadow|アイシャドウ/iu;
const EYE = /iris|pupil|eyewhite|eyeball|eye_?white|eye_?highlight|瞳|目(?!元)|眼球|白目|ハイライト|hitomi|(?:^|[_\s.-])eyes?(?:$|[_\s.-])|_eye(?:[_\s]|$)|eye_00/iu;
// A light by its own name (many MMD models draw the eye's light as a material of its own: 目光, ハイライト). The word alone says little
// (hair, cheeks and lips have highlights too): parts/eyes.ts asks where it is before it believes it.
const HIGHLIGHT = /highlight|hi_?light|ハイライト|目光|眼光|瞳光|高光|キャッチライト|catch_?light/iu;
// Worn or lying over an eye and not the eye: glasses, tears. Their lights (a lens's glint, a tear's shine) are named highlights too and sit
// right over the iris (12-04, Codex C-460): parts/eyes.ts does not take them as the eye's, and the iris takes nothing of theirs. "lens" is
// left out on purpose: some models name a layer of the eye itself that way.
const OVER_EYE = /glass|megane|眼鏡|眼镜|メガネ|めがね|goggle|ゴーグル|tear|涙|泪|なみだ/iu;
const HAIR = /髪|髮|頭髪|ヘア|hair|bang|fringe|ponytail|twintail|ahoge|アホ毛|あほ毛|前毛|後毛|もみあげ|头发|頭發|发/iu;
const SKIRT = /skirt|スカート|裙|すそ|裾|pleat|プリーツ|petticoat|パニエ/iu;
const CLOTH = /cloak|クローク|cape|マント|coat|コート|scarf|マフラー|muffler|リボン|ribbon|hood|フード|apron|エプロン|necktie|ネクタイ|sash|帯|しっぽ|尻尾|tassel/iu;

/** Role bits for one name (a material, a mesh or a bone). 0 when it says nothing. */
export function roleOfName(name: string): number {
  const text = String(name ?? '').normalize('NFKC');
  if (!text) return 0;
  let role = 0;
  if (FACE_DETAIL.test(text)) role |= ROLE_FACE_DETAIL;
  else if (EYE.test(text)) role |= ROLE_EYE;
  if (HAIR.test(text) && !(role & ROLE_FACE_DETAIL)) role |= ROLE_HAIR;
  if (SKIRT.test(text)) role |= ROLE_SKIRT;
  if (CLOTH.test(text) && !(role & ROLE_HAIR)) role |= ROLE_CLOTH;
  if (HIGHLIGHT.test(text)) role |= ROLE_HIGHLIGHT;
  if (OVER_EYE.test(text)) role |= ROLE_OVER_EYE;
  return role;
}

/** The same for a bone: only the loose-kind words count (a bone named for an eye is not an eye-material hint). */
export function roleOfBoneName(name: string): number { return roleOfName(name) & (ROLE_HAIR | ROLE_SKIRT | ROLE_CLOTH); }

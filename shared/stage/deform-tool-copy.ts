/**
 * The soft layer's tools in the user's words, both languages, one line each (the settings page lists `DEFORM_TOOLS` and reads this for the
 * name and the one-sentence note of every row; src/stage/deform/README.md says how to add a tool, and this is one of the places it lists).
 * A tool with no entry is a type error here, so a new tool cannot be listed without its words.
 */
import type { DeformToolName } from './deform-tuning';

export interface DeformToolCopy {
  readonly name: { readonly zh: string; readonly en: string };
  readonly note: { readonly zh: string; readonly en: string };
}

export const DEFORM_TOOL_COPY: Readonly<Record<DeformToolName, DeformToolCopy>> = Object.freeze({
  grab: { // ui-zh-ok: the registry of the tools' names and notes, both languages together
    name: { zh: '抓', en: 'Grab' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '捏脸：脸颊跟着手走，越拉越难拉，松手弹回。', en: 'Pinching her cheek: it follows your hand, harder the farther, and springs back.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  puff: {
    name: { zh: '鼓', en: 'Puff' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '鼓腮、撅嘴、嚼东西时，脸颊从里往外鼓一点（模型自己有鼓腮的形状就用它自己的）。', en: 'Her cheeks swell a little from inside when she puffs, pouts or chews (a model with its own cheek-puff shape uses that instead).' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  spot: {
    name: { zh: '拉', en: 'Pull' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '拉身体和衣服：抓住的那一小块先跟手，再带动身体；松手弹回，轻点会凹一下。', en: 'Pulling her body and clothes: the piece you hold goes with your hand first, then her body; let go and it springs back, and a light tap dents it.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  box: {
    name: { zh: '盒', en: 'Box' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '头和身体的肉感：转头时头顶和发边晚一点跟上，呼吸看得见，心情有一点形状。', en: 'Flesh on her head and body: the outside follows a moment later, her breath shows, and her mood has a little shape.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  press: {
    name: { zh: '贴', en: 'Press' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '亲亲时她再靠近一点，鼻尖和嘴碰到屏幕这一面被压平一点；眼睛不压扁，头发不动，抱抱不压。', en: 'When she kisses you she comes a little closer, and the tip of her nose and her lips touch the screen and flatten a little; her eyes keep their shape, her hair stays as it is, and a hug does not press.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  eyes: {
    name: { zh: '眼', en: 'Eyes' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '近看时眼睛更活：亮点比眼珠晚半拍，难过时轻轻发颤，惊讶时瞳孔收一下。', en: 'Livelier eyes up close: the highlight follows the eyeball a beat later, trembles a little when she is sad, and the pupil draws in when she is surprised.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
  sway: {
    name: { zh: '晃', en: 'Sway' }, // ui-zh-ok: the registry of the tools' names and notes
    note: { zh: '没有物理带着的头发：她转头、移动时发梢慢半拍、轻轻晃回来。', en: 'Hair that no physics carries: when she turns or moves, the tips trail a moment behind and swing gently back.' }, // ui-zh-ok: the registry of the tools' names and notes
  },
});

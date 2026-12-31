// Real-picture shots of a VRM in soft hearts (docs/claude/2026-12-08-vrm-real-shots.md): the pure parts. scripts/model-shots/vrm-real-shots.mjs
// drives the app, real-shots-page.mjs runs inside its window, tests/vrm-real-shots.test.mjs covers this file. Maintainer tooling, no Electron,
// no I/O except reading a VRM's own JSON header (read only). Importing this module starts nothing.

/** The fixed camera set. `window`: the companion window as it opens (default size, default framing); `face`: the face close-up (recentred on her head). */
export const CAMERAS = Object.freeze([
  { id: 'window-front', kind: 'window', yaw: 0, title: '小窗 · 正面（默认镜头）' },
  { id: 'face-front', kind: 'face', yaw: 0, title: '脸部近景 · 正面' },
  { id: 'window-q', kind: 'window', yaw: 35, title: '小窗 · 四分之三侧（约 35°）' },
  { id: 'face-q', kind: 'face', yaw: 35, title: '脸部近景 · 四分之三侧（约 35°）' },
  { id: 'window-side', kind: 'window', yaw: 90, title: '小窗 · 正侧面（90°）' },
  { id: 'face-side', kind: 'face', yaw: 90, title: '脸部近景 · 正侧面（90°）' },
]);

/** Her small actions (test commands, developer mode) and the word the shot gets. 转头 is the app's 摇头 (the head turns left and right). */
export const HEAD_ACTIONS = Object.freeze([
  { id: 'nod', command: '点头', title: '点头（幅度最大的一帧）' },
  { id: 'tilt', command: '歪头', title: '歪头（幅度最大的一帧）' },
  { id: 'turn', command: '摇头', title: '转头（摇头，幅度最大的一帧）' },
]);

/**
 * Her arm actions (test commands, developer mode). Her idle never lifts her arms, so sleeves running through a cloak, or a torn shoulder, only
 * show here. `action` is the app's own action id; `frames` and `rate` its length at 30 fps and its playback rate (shared/actions/her-actions.ts;
 * a test keeps them equal and checks each command plays that action and is allowed in the small window: 抱抱 is not, so it is not here).
 * `pick` is the moment the shot keeps, by humanoid bone names (C-487: a summed angle kept the clap with the arms flung open, not the palms
 * together): 'highest' (the lower of `points` at its highest), 'apart' / 'together' (the two points furthest apart / nearest), 'to-face'
 * (a point nearest `ref`); null: the frame where the arms' own joints turned furthest, added up. `moment` says it in words for the README.
 */
export const ARM_ACTIONS = Object.freeze([
  { id: 'wave', action: 'hello-wave', command: '挥手打招呼', frames: 112, rate: 1, title: '挥手打招呼', moment: '手举到最高', pick: { kind: 'highest', points: ['rightHand'] } },
  { id: 'open-arms', action: 'open-arms', command: '张开手臂', frames: 89, rate: 1, title: '张开手臂', moment: '两手离得最开', pick: { kind: 'apart', points: ['leftHand', 'rightHand'] } },
  { id: 'clap', action: 'clap', command: '鼓掌', frames: 163, rate: 1, title: '鼓掌', moment: '两手合上', pick: { kind: 'together', points: ['leftHand', 'rightHand'] } },
  { id: 'cheer', action: 'cheer', command: '欢呼', frames: 120, rate: 1, title: '欢呼（双手举高）', moment: '两只手都举到最高', pick: { kind: 'highest', points: ['leftHand', 'rightHand'] } },
  { id: 'akimbo', action: 'hands-on-hips', command: '叉腰', frames: 141, rate: 1, title: '叉腰', moment: '手臂的关节转得最多', pick: null },
  { id: 'cover-face', action: 'cover-face', command: '捂脸', frames: 123, rate: 1, title: '捂脸', moment: '手离脸最近', pick: { kind: 'to-face', points: ['leftHand', 'rightHand'], ref: 'head' } },
  // The two arm actions that turn 手捩 the most on One (128 and 113 degrees, AKIMBO8 F48): where a VRM's forearm shows its share of the
  // twist (src/unbound/model/twist-share.ts), the elbow's skin is turned the most.
  { id: 'hide-laugh', action: 'hide-laugh', command: '遮嘴笑', frames: 96, rate: 1, title: '遮嘴笑', moment: '手臂的关节转得最多', pick: null },
  { id: 'point', action: 'point', command: '指一指', frames: 109, rate: 1, title: '指一指', moment: '手臂的关节转得最多', pick: null },
]);
/** Where the arm actions are shot from: her default view, and three-quarter (a sleeve against the cloak shows from the side). */
export const ARM_CAMERAS = Object.freeze([
  { id: 'window', yaw: 0, title: '小窗' },
  { id: 'window-q', yaw: 35, title: '小窗 · 四分之三侧' },
]);
/** The VRM humanoid arm bones an arm shot watches (their own joint turns: did the action play, and, without a `pick`, which frame). */
export const ARM_BONES = Object.freeze(['leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand']);
/**
 * A frame counts for an arm action only once some arm bone turned this far (degrees) from where it started. The bundled idles sway at most
 * 8.7° in 0.7 s; the actions turn a bone well over 50° (C-487's measurements). Below it: her idle, or an action that never played.
 */
export const ARM_MIN_MOVED_DEG = 12;
/** How long to watch an arm action after asking for it (ms): its playback length (frames at 30 fps, slowed by its rate) and 0.8 s for the cue. */
export const armWatchMs = action => Math.round(action.frames / 30 * 1000 / (action.rate ?? 1)) + 800;
/** What the page tracker gets for one arm action on one model (scene names from `vrmFacts`); a pick whose bones the model lacks falls back to the joint turns. */
export function armTrack(action, facts) {
  const names = facts?.boneNodeNames ?? {}, pick = action.pick;
  const usable = !!pick && pick.points.every(bone => names[bone]) && (!pick.ref || !!names[pick.ref]);
  return { bones: [...(facts?.armNodeNames ?? [])], pick: usable ? { kind: pick.kind, points: pick.points.map(bone => names[bone]), ref: pick.ref ? names[pick.ref] : null } : null, minMoved: ARM_MIN_MOVED_DEG };
}
/** The shot id of one arm action from one camera (`window-arm-wave`, `window-q-arm-wave`). */
export const armShotId = (camera, action) => `${camera.id}-arm-${action.id}`;

/** The vowel and expression names a mouth shot is made of. `role` names the morph the engine writes (src/unbound/mouth.ts vowelIndices). */
export const VOWEL_ROLES = Object.freeze(['aa', 'ih', 'ou', 'ee', 'oh']);
/** Names of the same shape in other exporters (VRM presets, VRoid, the Japanese names, the exporter's EA_ prefix). */
export const MORPH_ALIASES = Object.freeze({
  aa: ['EA_aa', 'aa', 'Fcl_MTH_A', 'あ'],
  ih: ['EA_ih', 'ih', 'Fcl_MTH_I', 'い'],
  ou: ['EA_ou', 'ou', 'Fcl_MTH_U', 'う'],
  ee: ['EA_ee', 'ee', 'Fcl_MTH_E', 'え'],
  oh: ['EA_oh', 'oh', 'Fcl_MTH_O', 'お'],
});

/** The morph name of a role among a mesh's morph names (exact, then case-insensitive); null when the mesh lacks it. */
export function morphNameFor(role, names) {
  const list = [...names];
  for (const alias of MORPH_ALIASES[role] ?? []) {
    if (list.includes(alias)) return alias;
    const loose = list.find(name => name.toLowerCase() === alias.toLowerCase());
    if (loose) return loose;
  }
  return null;
}

/**
 * The mouth shots. `mood`: a test command that puts her in a mood first (null: leave her as she is); `vowel`: the role forced on top
 * of whatever her face then shows; the amplitude comes from `peaks` (what the engine really wrote while she spoke, see `peakFor`).
 */
export const MOUTH_SPECS = Object.freeze([
  { id: 'aa', title: 'aa', vowel: 'aa', mood: null },
  { id: 'ih', title: 'ih', vowel: 'ih', mood: null },
  { id: 'ou', title: 'ou', vowel: 'ou', mood: null },
  { id: 'ee', title: 'ee', vowel: 'ee', mood: null },
  { id: 'oh', title: 'oh', vowel: 'oh', mood: null },
  { id: 'happy-aa', title: 'happy + aa', vowel: 'aa', mood: '开心' },
  { id: 'relaxed-ih', title: 'relaxed + ih', vowel: 'ih', mood: '满足' },
]);

/**
 * How far the engine opened a vowel while she spoke: the largest value seen for that role's morph (`peaks`: morph name -> largest value, from
 * the page). A vowel she never reached (the engine leans on あ unless her face leans elsewhere) takes the あ peak: the same flap, another
 * vowel. Returns { value, source: 'measured' | 'aa-peak' | 'fallback' }. 0.6 is only the last resort when she never opened her mouth.
 */
export function peakFor(role, names, peaks, fallback = 0.6) {
  const own = morphNameFor(role, names), seen = own ? Number(peaks?.[own]) : NaN;
  if (Number.isFinite(seen) && seen >= 0.05) return { value: round3(Math.min(1, seen)), source: 'measured' };
  const aa = morphNameFor('aa', names), open = aa ? Number(peaks?.[aa]) : NaN;
  if (Number.isFinite(open) && open >= 0.05) return { value: round3(Math.min(1, open)), source: 'aa-peak' };
  return { value: fallback, source: 'fallback' };
}
const round3 = value => Math.round(value * 1000) / 1000;

/** three.js GLTFLoader's node-name rule (PropertyBinding.sanitizeNodeName): whitespace to _, and [ ] . : / removed. */
export function sanitizeNodeName(name) { return String(name).replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, ''); }

/** The humanoid bones whose scene names vrmFacts reads (the arms, and the head a 'to-face' pick measures to). */
const NAMED_BONES = Object.freeze([...ARM_BONES, 'head']);

/**
 * What the page needs from a VRM file's own JSON: the head and arm bones' node names, and the face meshes' morph names. Read only. A
 * malformed humanoid (a VRM 0.x humanBones that is not a list, a broken entry, a node index that is not one) names no bone instead of
 * throwing, as the app's own reader (shared/stage/vrm/vrm-read.ts) treats it. Names are three.js's (sanitizeNodeName); the suffix the loader
 * gives a repeated name (Arm_1) is the page's to resolve (real-shots-page.mjs prefers a bone).
 */
export function vrmFacts(bytes) {
  const buffer = Buffer.from(bytes);
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== 0x46546c67) throw new Error('not a binary glTF (.vrm / .glb) file');
  const json = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString('utf8'));
  const human = json.extensions?.VRMC_vrm?.humanoid?.humanBones;
  const humanV0 = json.extensions?.VRM?.humanoid?.humanBones;
  const listV0 = Array.isArray(humanV0) ? humanV0 : [];
  const nodeNameOf = bone => {
    const index = human?.[bone]?.node ?? listV0.find(entry => entry?.bone === bone)?.node;
    const node = Number.isInteger(index) && Array.isArray(json.nodes) ? json.nodes[index] : undefined;
    return typeof node?.name === 'string' && node.name ? node.name : null;
  };
  const headName = nodeNameOf('head');
  const boneNodeNames = Object.fromEntries(NAMED_BONES.map(bone => [bone, nodeNameOf(bone)]).filter(([, name]) => name).map(([bone, name]) => [bone, sanitizeNodeName(name)]));
  const armNodeNames = ARM_BONES.map(bone => boneNodeNames[bone]).filter(Boolean);
  const meshes = (json.meshes ?? []).map((mesh, index) => ({ index, name: mesh.name ?? '', targets: mesh.extras?.targetNames ?? [] })).filter(mesh => mesh.targets.length);
  const presets = Object.keys(json.extensions?.VRMC_vrm?.expressions?.preset ?? {});
  return { version: json.extensions?.VRMC_vrm ? '1.0' : json.extensions?.VRM ? '0.x' : 'plain', headName, headNodeName: headName ? sanitizeNodeName(headName) : null, boneNodeNames, armNodeNames, meshes, presets };
}

/**
 * A PMX model's facts (2026-12-08: Gene and Mumi in the arm shots): an MMD model names its bones by the standard Japanese names the stage
 * itself reads, so nothing is read from the file. No face meshes listed: the mouth shots read the morph names the page sees.
 */
// ui-zh-ok: MMD bone names inside the model file, not interface text
const PMX_BONES = Object.freeze({ leftUpperArm: '左腕', leftLowerArm: '左ひじ', leftHand: '左手首', rightUpperArm: '右腕', rightLowerArm: '右ひじ', rightHand: '右手首', head: '頭' });
/** What the page needs from a model file: a VRM's header (vrmFacts), or a PMX's standard bone names. */
export function modelFacts(file, bytes) {
  if (!/\.pmx$/i.test(String(file))) return vrmFacts(bytes);
  return { version: 'pmx', headName: PMX_BONES.head, headNodeName: PMX_BONES.head, boneNodeNames: { ...PMX_BONES }, armNodeNames: ARM_BONES.map(bone => PMX_BONES[bone]), meshes: [], presets: [] };
}
/** An arm action's shot (`--only arms` keeps these). */
export const isArmShot = id => /-arm-/.test(String(id));

/* ---------------------------------------------------------------- camera maths (the app's own camera: shared/foundation/settings.ts CameraConfig) */

const radians = degrees => degrees * Math.PI / 180;
/** The app's cameraBasis (src/stage/CameraController.ts), copied so this script needs no TypeScript. */
export function cameraBasis(camera) {
  const yaw = radians(camera.yaw), pitch = radians(camera.pitch ?? 0);
  return {
    forward: { x: -Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) },
    right: { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) },
    up: { x: -Math.sin(yaw) * Math.sin(pitch), y: Math.cos(pitch), z: -Math.cos(yaw) * Math.sin(pitch) },
  };
}
const normalizeYaw = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The same camera orbited to another side: she is at the camera's target, so the camera stays as far away and looks at the same point from
 * `yaw` degrees round. yaw +: the camera goes to her left (she turns her left side to us); -: her right.
 */
export function orbitCamera(base, yaw) {
  return { ...base, yaw: normalizeYaw(yaw), pitch: base.pitch ?? 0 };
}

/**
 * One step towards a face close-up: re-aim the camera at her face and move it nearer (or further) until her head is `unitFraction` of the
 * window's height. `region` is the app's head diagnostics in window pixels ({ x, y } the head, { axisXX, axisXY, axisYX, axisYY } its axes), the
 * same readout the pretrial's face crops use; her face centre is a little below it (0.9 head units, as expression-reel.mjs). Pure.
 *
 * `fixedScale`: the camera keeps its distance (the front close-up's, orbited round her head) and only re-aims. The region is a patch of her
 * scalp, so its projected size shrinks as she turns (at 90° the size step drove the camera into her hair, every run until 2026-12-08); at
 * the front close-up's distance her head is `unitFraction` of the window from any side, and that is the unit the face offset uses.
 */
export function faceStep(camera, region, window, { unitFraction = 0.28, minDistance = 1.5, gain = 1, fixedScale = false } = {}) {
  const unit = faceUnit(region, window, { unitFraction, fixedScale });
  if (!(unit > 1)) return camera;
  const dx = region.x - window.width / 2, dy = region.y + unit * 0.9 - window.height / 2;
  const { right, up } = cameraBasis(camera);
  const scale = 2 * camera.distance * Math.tan(radians(camera.fov / 2)) / Math.max(1, window.height);
  const distance = fixedScale ? camera.distance : clamp(camera.distance * (unit / (window.height * unitFraction)) ** gain, minDistance, 500);
  const move = { x: (dx * right.x - dy * up.x) * scale * gain, y: (-dy * up.y) * scale * gain, z: (dx * right.z - dy * up.z) * scale * gain };
  return { ...camera, distance: round3(distance), targetX: round3(camera.targetX + move.x), targetY: round3(camera.targetY + move.y), targetZ: round3((camera.targetZ ?? 0) + move.z) };
}

/**
 * Is this head readout one to act on? It must have been computed with the camera the page is drawing with (`fresh`: the app's stamp equals the
 * page's own camera key) and that camera must have stopped moving (the same key as the read before). Without a before-read: not yet. Pure.
 */
export function readoutTrusted(before, now) {
  return !!now && now.fresh === true && !!before && before.camNow === now.camNow;
}

/** The mean of several head readouts (x, y and the four axes); the cheeks are the first reading's. One reading: itself. Pure. */
export function meanRegion(regions) {
  const keys = ['x', 'y', 'axisXX', 'axisXY', 'axisYX', 'axisYY'];
  const mean = Object.fromEntries(keys.map(key => [key, regions.reduce((sum, region) => sum + region[key], 0) / regions.length]));
  return { ...regions[0], ...mean };
}

/** Are two saved cameras the same view (within the rounding the app stores)? */
export function sameCamera(a, b) {
  if (!a || !b) return false;
  return ['yaw', 'pitch', 'distance', 'fov', 'targetX', 'targetY', 'targetZ'].every(key => Math.abs((a[key] ?? 0) - (b[key] ?? 0)) < 1e-3);
}

/** How far a face is from centred and from the wanted size, in the units faceStep works in (0 = done). */
export function faceError(region, window, { unitFraction = 0.28, fixedScale = false } = {}) {
  const unit = faceUnit(region, window, { unitFraction, fixedScale });
  const centre = Math.hypot(region.x - window.width / 2, region.y + unit * 0.9 - window.height / 2) / window.height;
  // fixedScale: the size is the front close-up's by construction, so it is not an error here
  return { centre: round3(centre), size: fixedScale ? 0 : round3(Math.abs(unit / (window.height * unitFraction) - 1)) };
}

/** Her head's size in window pixels for the face steps: read from the region, or (fixedScale) the front close-up's target size. Pure. */
function faceUnit(region, window, { unitFraction, fixedScale }) {
  return fixedScale ? window.height * unitFraction : Math.max(Math.hypot(region.axisXX, region.axisXY), Math.hypot(region.axisYX, region.axisYY));
}

/* ---------------------------------------------------------------- the sheets */

/** Row layout of a mosaic: `count` panels of `width` x `height` side by side with a label strip under each and a title strip on top. */
export function mosaicLayout({ count, width, height, label = 22, title = 30, gap = 6 }) {
  const cells = Array.from({ length: count }, (_, index) => ({ x: gap + index * (width + gap), y: title + gap }));
  return { width: gap + count * (width + gap), height: title + gap + height + label + gap, label, title, cells };
}

/** A file name safe on Windows for a model label. */
export function safeName(text) { return String(text).replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 60) || 'model'; }

/** Distinct, ordered folder names for the model files given (the file's own name; a repeated name gets -2, -3). */
/**
 * The app's own physics switches a model can be shot with (「头发物理」 and 「胸部弹性」). On a VRM 「头发物理」 runs every spring chain
 * but the chest's: hair and clothes (a cloak, sleeves, a skirt); 「胸部弹性」 the chest's chains. None given: the app's defaults (both off).
 */
export const PHYSICS_PARTS = Object.freeze(['hair', 'chest']);
const PHYSICS_TITLES = Object.freeze({ hair: '头发物理', chest: '胸部弹性' });

/**
 * One model argument: `a.vrm`, or `a.vrm@hair` / `@chest` / `@hair,chest` to shoot it with those switches on (the same file may come
 * twice, once per set, so they stand side by side in the mosaics). A suffix is read without regard to case (`@Hair` is hair too: a
 * switch is never silently taken as part of the file name); a suffix that is not plain words is part of the file name.
 */
export function parseModelArg(arg) {
  const text = String(arg), at = text.lastIndexOf('@'), suffix = at > 0 ? text.slice(at + 1) : '';
  if (!/^[A-Za-z]+(,[A-Za-z]+)*$/.test(suffix)) return { file: text, physics: [] };
  const parts = [...new Set(suffix.toLowerCase().split(','))];
  for (const part of parts) if (!PHYSICS_PARTS.includes(part)) throw new Error(`unknown physics part "${part}" in ${text} (known: ${PHYSICS_PARTS.join(', ')})`);
  return { file: text.slice(0, at), physics: PHYSICS_PARTS.filter(part => parts.includes(part)) };
}

/** What the controls send the app (window.desktop.setModelPhysicsSettings): only the switches; strengths stay as saved. */
export function physicsSwitches(physics = []) { return Object.fromEntries(PHYSICS_PARTS.map(part => [part, { enabled: physics.includes(part) }])); }

/** 「头发物理 开，胸部弹性 关」 */
export function physicsLine(physics = []) { return PHYSICS_PARTS.map(part => `${PHYSICS_TITLES[part]} ${physics.includes(part) ? '开' : '关'}`).join('，'); }

/** The folder and mosaic label of each model: its file name, `-hair` / `-chest` / `-hair-chest` for the switches on, and `-2` for a repeat that one Windows folder would hold (a differently cased or already suffixed name gets `-2`, `-3`). */
export function modelLabels(files, physics = []) {
  const used = new Set();
  return files.map((file, index) => {
    const on = physics[index] ?? [];
    const base = safeName(String(file).split(/[\\/]/).pop()) + (on.length ? `-${on.join('-')}` : '');
    let label = base, count = 1;
    // Windows folder names are case-insensitive, and a generated `-2` may itself be another model's name: keep the labels distinct as folders.
    while (used.has(label.toLowerCase())) label = `${base}-${++count}`;
    used.add(label.toLowerCase());
    return label;
  });
}

/** The shot ids of one model, in the order they are taken (the file name stem is `<order>-<id>`). */
export function shotList() {
  const out = [];
  const add = (id, title) => out.push({ id, order: String(out.length + 1).padStart(2, '0'), title });
  for (const camera of CAMERAS) add(`${camera.id}`, camera.title);
  for (const action of HEAD_ACTIONS) add(`window-${action.id}`, `小窗 · ${action.title}`);
  for (const spec of MOUTH_SPECS) { add(`window-mouth-${spec.id}`, `小窗 · 说话口型 ${spec.title}`); add(`face-mouth-${spec.id}`, `脸部近景 · 说话口型 ${spec.title}`); }
  add('window-pinch-left', '小窗 · 捏左脸（按住的那一刻）');
  add('window-pinch-right', '小窗 · 捏右脸（按住的那一刻）');
  // After the older shots, so their numbers stay what earlier sheets used.
  for (const camera of ARM_CAMERAS) for (const action of ARM_ACTIONS) add(armShotId(camera, action), `${camera.title} · ${action.title}（${action.moment}的一帧）`);
  return out;
}

/** README text. `models`: [{ label, file, physics, physicsRead, facts, capability, pinch, peaks, mouth, notes, missing }]; `shots`: shotList(). */
export function renderReadme({ when, commit, models, shots, bg, window: win, mosaics }) {
  const lines = [
    '# VRM 真实画面实拍', '',
    `时间：${when}　构建：${commit}　背景：${bg}（桌宠窗口本身是透明的，拍下来的画布合成到这个底色上）`,
    `桌宠小窗大小：${win?.width ?? '?'} x ${win?.height ?? '?'}（页面像素），默认镜头、默认取景；每个模型都是隔离的一次性配置里载入的，假 Claude，不联网，不用付费语音。`, '',
    '## 每张图', '',
    '| 文件 | 是什么 |', '|---|---|',
    ...shots.map(shot => `| \`${shot.order}-${shot.id}.png\` | ${shot.title} |`), '',
    '说明：', '- 侧面和四分之三是把应用自己的镜头设置（yaw）转到那个角度（+ = 镜头去她的左边，看到她的左侧），不是改她的身体。',
    '- 脸部近景：正面先把镜头对准她的头、拉近到头占窗口高度约 28%（`faceStep`，用应用自己的头部读数，最多六轮收敛）；四分之三侧和正侧面绕着正面近景的对准点转过去，保持正面那个距离，只重新对准，所以三个角度头大致一样大（对准点是脸，不是头的转轴，正侧面会小一点，约 5～15%）。正面没找到头时，侧面各自按大小走，备注里写明。同样的取景所有模型一样。读数没确认是这个镜头算的，就再等一轮（同一个镜头最多两轮），不拿它收尾；动作和捏脸之后，等她重新全部站定再拍近景。',
    '- 点头、歪头、转头：用开发者模式里的“测试：点头 / 歪头 / 摇头”触发；每一帧渲染前读头骨的世界朝向，和动作开始前比，取偏离最大的那一帧。',
    `- 手臂动作（${ARM_ACTIONS.map(action => action.title).join('、')}）：同样用“测试：…”触发，正面和四分之三侧各拍一遍。每个动作取它自己的那一刻（每一帧渲染前读手骨、头骨的位置）：${ARM_ACTIONS.map(action => `${action.title}取${action.moment}`).join('，')}。只有两条手臂（上臂、前臂、手，共 ${ARM_BONES.length} 根骨）里有一根相对上一节转过 ${ARM_MIN_MOVED_DEG}° 以上的帧才算；待机的小晃动、没播出来的动作不会被当成动作拍下来，那时记进“没拍成的”。待机时手臂不抬，袖子和斗篷、肩膀在手臂动起来时有没有穿插或撕开，只在这几张里看得到。“抱抱”在小窗里是关着的，不拍。`,
    '- 每个模型载入后，她的待机都定格在同一个起始姿势（测试命令“待机定格”），她自己的站姿也一起停住（站姿的摇晃、重心左右移、呼吸、程序化小动作给头和眼神的部分、头的节奏、她自己的小动作、自动身体动作和聊天手势、心情给的动头和抬眼、看鼠标），等应用读数说全部站定了（`settled`）才拍，所以各模型的正面、侧面图姿势和头的位置一样，动作播完也回到这个姿势。表情、眨眼照常。没定格成或没站定的，备注里会写。',
    `- 物理开关：应用自己的「头发物理」「胸部弹性」（VRM 上「头发物理」管头发和衣服的弹簧骨，斗篷、袖子、裙摆都在里面；「胸部弹性」管胸的链）。没特别写的模型按应用的默认拍：${physicsLine([])}；文件名后面带 \`@hair\`、\`@chest\`、\`@hair,chest\` 的，拍它时打开那几个，标签后面也带上（如 \`-hair\`）。每个模型的开关和应用读回来的值写在它自己那一节。`,
    '- 口型：先让她真的说几句话（本机替身朗读器，无声），每帧渲染前读模型网格上的表情目标值，记下引擎写过的最大值（下表“测得的最大值”）；然后在渲染前一刻把这个口型按那个幅度写到模型网格上画一帧，画完立刻放回（所以是“引擎真实会用的最大权重”，不是随便定的数）。`happy+aa` 先把她放到“开心”心情、`relaxed+ih` 放到“满足”心情，再叠口型。', '',
    '## 拼版图', '', ...mosaics.map(name => `- \`${name}\``), '',
  ];
  for (const model of models) {
    lines.push(`## ${model.label}`, '', `文件：\`${model.file}\`（只读，没有复制进仓库）`, '', `物理开关：${physicsLine(model.physics ?? [])}${model.physicsRead ? `（应用读回：${model.physicsRead}）` : ''}`, '');
    if (model.facts) lines.push(`格式 ${model.facts.version === 'pmx' ? 'PMX' : `VRM ${model.facts.version}`}；头骨 \`${model.facts.headName ?? '?'}\`；预设表情：${model.facts.presets.join('、') || '无'}`, '');
    lines.push('### 这个模型能做什么（角色页体检）', '', ...(model.capability?.lines?.length ? model.capability.lines.map(line => `- ${line}`) : ['- （没读到）']), '');
    if (model.capability?.rows?.length) lines.push('| 项 | 状态 |', '|---|---|', ...model.capability.rows.map(row => `| ${row.title} | ${row.enabled ? '开' : '关'}${row.disabled ? '（没有需要的部位）' : ''}；${row.detail} |`), '');
    if (model.capability?.status) lines.push(`状态行：${model.capability.status.replace(/\s+/g, ' ')}`, '');
    lines.push('### 捏脸', '', ...(model.pinch?.length ? model.pinch.map(row => `- ${row.side}：${row.note}`) : ['- （没做）']), '');
    lines.push('### 说话口型的幅度', '');
    if (model.mouth?.length) lines.push('| 口型 | 写入的表情目标 | 幅度 | 来源 |', '|---|---|---|---|', ...model.mouth.map(row => `| ${row.title} | ${row.names} | ${row.value} | ${row.source === 'measured' ? '测得的最大值' : row.source === 'aa-peak' ? '没出现过，用 aa 的最大值' : '她没张过嘴，兜底 0.6'} |`), '');
    else lines.push('（没做）', '');
    if (model.missing?.length) lines.push('### 没拍成的', '', ...model.missing.map(row => `- ${row}`), '');
    if (model.notes?.length) lines.push('### 备注', '', ...model.notes.map(row => `- ${row}`), '');
  }
  return `${lines.join('\n')}\n`;
}

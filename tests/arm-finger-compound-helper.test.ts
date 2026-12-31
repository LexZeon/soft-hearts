// T-1348: synthetic mixed names. A compound helper label is one token; a namespace that only contains a
// helper-like substring must not erase a real joint. No bundled models.
// ui-zh-ok: synthetic bone names inside a model file
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Skeleton } from 'three';
import { boneByNames } from '../shared/foundation/bone-lookup';
import { fingerPartOfName } from '../shared/foundation/universal-skeleton';
import { ArmReach } from '../src/unbound/arm-reach';
import { mouthRig } from './helpers/mouth-cover-rig';

// Every helper word, alone and with a bone-like suffix glued on, in the script it is written in.
const CJK_HELPERS = ['捩', 'ねじり', '補助', '补助', '辅助', '輔助', 'ダミー', '調整', '调整', '扭转', '扭轉', '物理'];
const ASCII_HELPERS = ['twist', 'twst', 'roll', 'helper', 'help', 'aux', 'adj', 'adjust', 'ik', 'fk', 'ctrl', 'control', 'target', 'pole', 'dummy', 'null',
  'mch', 'offset', 'fix', 'corrective', 'share', 'jiggle', 'phys', 'physics', 'socket', 'collider'];
for (const name of ['RightMiddle1捩', 'RightMiddle1Twist', 'RightMiddle1捩骨', 'RightMiddle1補助骨', 'RightMiddle1辅助骨', 'Right_Middle1_ねじり用', '右Middle1捩り']) {
  test('exclude helper ' + name, () => assert.equal(fingerPartOfName(name), null));
}
test('every CJK helper word marks a helper, bare and as a compound', () => {
  for (const word of CJK_HELPERS) for (const tail of ['', '骨', 'ボーン', '用', '_L'])
    assert.equal(fingerPartOfName('RightMiddle1' + word + tail), null, word + tail);
});
test('every ASCII helper word marks a helper, bare and with a bone-like suffix', () => {
  for (const word of ASCII_HELPERS) for (const tail of ['', 'bone', 'Bone', 'joint', 'Jnt', 'node'])
    assert.equal(fingerPartOfName('RightMiddle1_' + word + tail), null, word + tail);
  for (const name of ['RightMiddle1Twistbone', 'Middle1_R_IKJoint', 'LeftIndex2RollBone']) assert.equal(fingerPartOfName(name), null, name);
});

for (const name of ['右中指１', 'RightMiddle1', 'mixamorig:RightHandMiddle1', 'Controller:RightMiddle1', 'Offsetting:RightMiddle1', 'Roller:RightMiddle1', 'Ikebana:RightMiddle1', 'Helpful:RightMiddle1', 'RightMiddle1Bone']) {
  test('keep root ' + name, () => {
    assert.deepEqual(fingerPartOfName(name), { side: 'right', finger: 'middle', joint: 1, tip: false });
  });
}

for (const suffix of ['捩', '捩骨']) for (const present of [true, false]) {
  test('right hand ' + suffix + (present ? ' with root' : ' missing root'), () => {
    const { mesh, bone } = mouthRig({ R: 100, eye: 31, shoulder: 160, digit: 1, english: true });
    try {
      const wrist = bone['wrist-1'], root = bone['finger-1中0'];
      const helper = new Bone();
      helper.name = 'RightMiddle1' + suffix;
      helper.position.copy(root.position).multiplyScalar(0.45);
      wrist.add(helper);
      const bones = mesh.skeleton.bones.slice(), at = bones.indexOf(root);
      // Only the head and body are skinned, before the hand. Remove the whole middle chain when absent.
      assert.ok(at > bones.indexOf(bone.head));
      if (!present) wrist.remove(root);
      bones.splice(at, present ? 0 : 3, helper);
      mesh.updateMatrixWorld(true);
      mesh.skeleton.dispose();
      mesh.bind(new Skeleton(bones));
      const reach = new ArmReach(mesh);
      const found = boneByNames(bones, ['右中指１']);
      assert.equal(reach.can('left', 'vsign'), true);
      assert.deepEqual({
        joint: found === root ? 'real' : found === helper ? 'helper' : found ? 'other' : null,
        wave: reach.can('right', 'wave-small'), v: reach.can('right', 'vsign'), mouth: reach.can('right', 'mouth'),
      }, { joint: present ? 'real' : null, wave: true, v: present, mouth: present });
    } finally {
      mesh.skeleton.dispose();
      mesh.geometry.dispose();
    }
  });
}

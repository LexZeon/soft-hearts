import test from 'node:test';
import assert from 'node:assert/strict';
import { poseDetailsText, poseNoticeText, posePromptText, poseStatusText } from '../src/senses/PoseSensingPanel';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { POSE_NOTICES, POSE_PHASES, type PoseSensingView } from '../shared/senses/pose-signals';

const view: PoseSensingView = { phase: 'not-installed', prompt: true, downloadBytes: 170_023_451, installedBytes: 0, progress: null, route: null, level: null, componentVersion: 1, notice: '' };

test('the one question: plain words, the real size, local-only, nothing saved', () => {
  setUiLanguage('zh-CN');
  // I-081: the question lists everything pose sensing recognises (the position and the body points included), local-only, nothing kept.
  assert.equal(posePromptText(view), '想让我看见你，需要先下载约 170 MB 的本地识别组件。它会识别你在不在、朝向、坐着还是站着、动作幅度、挥手、点头摇头、画面里有几个人，以及你在画面里的位置、离屏幕大概多远和身体各个点的坐标；画面和坐标只在这台电脑上算，不保存、不上传；认出来的结果会用一句话告诉她，跟着聊天发出去（比如你挥手了、旁边还有别人；她问你时你点头或摇头，会当成你的回答发出去）；体验记录开着时，也会在这台电脑上记一个词。现在下载吗？');
  assert.equal(poseStatusText({ ...view, phase: 'downloading', progress: 0.42 }), '正在下载本地识别组件… 42%');
  assert.equal(poseStatusText({ ...view, phase: 'running' }), '摄像头感知开启中 · 画面只在本机处理，不保存、不上传');
  assert.equal(poseDetailsText({ ...view, phase: 'running', installedBytes: 132_492_252, route: 'gpu' }), '已安装 132 MB · 组件版本 1 · 加速：显卡');
  for (const phase of POSE_PHASES) assert.equal(typeof poseStatusText({ ...view, phase }), 'string');
  for (const notice of POSE_NOTICES) if (notice) assert.ok(poseNoticeText(notice).length > 4, notice);
  assert.ok(!/DirectML|onnx|DLL|error/i.test(POSE_NOTICES.map(n => poseNoticeText(n)).join()), 'no technical words in what the user reads');
});

test('English copy exists for the question and the states', () => {
  setUiLanguage('en');
  try {
    assert.match(posePromptText(view), /^To see you I first need a local recognition component of about 170 MB\./);
    assert.match(poseStatusText({ ...view, phase: 'idle' }), /^The local recognition component is ready/);
    for (const notice of POSE_NOTICES) if (notice) assert.ok(!/[一-鿿]/.test(poseNoticeText(notice)), notice);
  } finally { setUiLanguage('zh-CN'); }
});

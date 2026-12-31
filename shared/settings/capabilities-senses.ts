// What she can see and hear of the user, in the capability list (./capabilities.ts spreads these in place: the order is part of the list):
// the screen, the camera's switches, 认出是不是你, the computer's sound, posture sensing. Moved out as they were, 2026-12-21 (size).
import type { CapabilityEntry } from './capabilities';
import { gap, never, setting } from './capability-parts';

const ON_OFF = '开 / 关';

export const SENSE_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  { id: 'screen_sharing', label: '屏幕共享', description: '让她看到桌宠所在的屏幕。默认关。', category: 'privacy', values: ON_OFF, level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'screen' }, read: 'get_status → perception.screen' }, controls: ['#runtime-screen'] },
  // I-036: the camera is two independent switches; this row is the old single one (on: 姿势识别; off: both off).
  { id: 'camera_sharing', label: '摄像头共享', description: '两个开关任一开着就算开：发图片、姿势识别。用这一项打开等于打开姿势识别；关掉两个都关。用户自己锁屏时先停，解锁再接着看（电脑没人动自己锁的照旧，分不清时当成用户自己锁的）。默认关。', category: 'privacy', values: ON_OFF, level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'camera' }, read: 'get_status → perception.camera' }, controls: ['#runtime-camera', '#runtime-camera-images'] },
  { id: 'camera_images', label: '摄像头发图片', description: '开着时她能看你：用户和她说话时带一张很小的摄像头图，叫她看或她想看清时发清楚的一张；不用下载。用户自己锁屏时先停，解锁再接着看（电脑没人动自己锁的照旧，分不清时当成用户自己锁的）。默认关。', category: 'privacy', values: ON_OFF, level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'camera_images' }, read: 'get_status → perception.cameraImages' }, controls: ['#runtime-camera-images'] },
  { id: 'camera_pose', label: '摄像头姿势识别', description: '识别你在不在、朝向、坐着还是站着、动作幅度、挥手、点头摇头、画面里有几个人，以及你在画面里的位置、离屏幕大概多远和身体各个点的坐标（她用来看向你）；画面和坐标只在这台电脑上算，不保存、不上传；认出来的结果会用一句话告诉她，跟着聊天发出去（比如你挥手了、旁边还有别人；她问你时你点头或摇头，会当成你的回答发出去）；体验记录开着时，也会在这台电脑上记一个词。打开就算用户同意她用这些；第一次要下载组件。用户自己锁屏时先停，解锁再接着看（电脑没人动自己锁的照旧，分不清时当成用户自己锁的）。默认关。', category: 'privacy', values: ON_OFF, level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'camera_pose' }, read: 'get_status → perception.cameraPose' }, controls: ['#runtime-camera'] },
  // I-135 认出"不是你": only the user's own face, as numbers, encrypted, on this computer; only "is it you".
  { id: 'face_check', label: '认出是不是你', description: '摄像头开着时，她在这台电脑上看一眼坐在电脑前的是不是你；明显不是你时她会客气疏远一点，偏爱只给你，拿不准都当成是你。只记你自己的脸（一串数字，不是照片），加密存在这台电脑上，随时一键删除；不认别人是谁，也不存别人。第一次打开要下载识别组件；登记要在控制窗口里看着摄像头几秒。默认关。', category: 'privacy', values: ON_OFF, level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'face_check' }, read: 'get_status → perception.faceCheck' }, controls: ['#face-check-toggle', '@face-check 「重试下载」'] },
  never('face_check_data', '登记、删除我的脸部数据', 'privacy', ['@face-check 「登记我的脸」', '@face-check 「取消」', '@face-check 「删除我的脸部数据」', '@face-check 「删除识别组件」'],
    '登记要你本人看着摄像头；删除脸部数据和识别组件是永久删除。都只能你自己在控制窗口里点，不开放给内部通道和聊天。'),
  { id: 'system_audio', label: '电脑声音（陪听音乐 / 陪看视频）', description: '让她听到电脑里放的声音。开关在桌宠上。默认关。', category: 'privacy',
    values: 'music（陪听音乐）/ movie（陪看视频）开 / 关', level: 'user-words', levelNote: '打开时需要；关掉直接改',
    channel: { tool: 'set_perception', args: { kind: 'system_audio' }, read: 'get_status → perception.systemAudio' }, controls: [] },
  setting('pose_sensing', 'privacy', ['@pose-sensing 「下载」', '@pose-sensing 「重试」', '@pose-sensing 「取消」', '@pose-sensing 「删除感知组件」'],
    { levelNote: '下载、取消和删除都需要' }),
  gap('pose_redetect', '重新检测姿态感知硬件', 'privacy', '重新检测能不能用显卡做姿态感知。', '一次操作', 'direct', ['@pose-sensing 「重新检测硬件」'],
    '诊断用的操作，还没有通道接口。'),
  setting('proactive_vision', 'privacy', ['[data-screen-option]'], { levelNote: '打开时需要；关掉直接改' }),
]);

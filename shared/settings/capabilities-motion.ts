// 动作库的登记（从 capabilities.ts 拆出来，顺序不变）：预装动作的启用、个人 tag 权重、浏览和对比。
import { gap, ui } from './capability-parts';
import type { CapabilityEntry } from './capabilities';

export const MOTION_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  gap('motion_library', '预装动作库：启用动作', 'appearance', '把预装的动作启用到身体姿态、手势或面部表情通道，或清除一个通道。', '动作和通道；清除', 'direct',
    ['#motion-target-layer', '#motion-layer-*', '#motion-install-*', '#motion-cancel-*'], '要先在控制窗口里试播、确认适合这个模型，还没有通道接口。'),
  gap('motion_tag_weights', '动作的个人 tag 权重', 'appearance', '给动作加自己的标签和权重，影响她挑动作。', '标签和权重', 'direct',
    ['@motion-library 「添加标签」', '@motion-library 「保存权重」', '@motion-library 「放弃草稿并重读」'], '是一份草稿式的编辑，还没有通道接口。'),
  ui('motion_library_browse', '动作库的浏览、筛选、试播和对比', 'appearance', ['@motion-library'], '筛选、搜索、试播预览和轨道对比只在设置窗口里看，不改她用的动作。'),
]);

/** Whether a picked model really came (src/stage/model-load-words.ts, the tray's line). */
export const MODEL_LOAD_EN: Readonly<Record<string, string>> = {
  '模型关联已变化，请重新载入。': 'The model link has changed. Please load the model again.',
  '「{0}」还在载入，她站上来以后角色卡会跟着换。': '"{0}" is still loading. The character card follows once she is on the stage.',
  '「{0}」没能载入，文件可能坏了，或者不是能用的模型。还是原来的「{1}」，角色也没有换。': '"{0}" could not be loaded. The file may be damaged, or not a model that works here. "{1}" is still there, and the character has not changed.',
  '「{0}」没能载入，文件可能坏了，或者不是能用的模型。': '"{0}" could not be loaded. The file may be damaged, or not a model that works here.',
  '模型已载入，但有 {0} 张贴图没读到：{1}。贴图要和模型放在原来的目录里。': 'Model loaded, but {0} texture file(s) could not be read: {1}. Keep the textures in their original folder beside the model.',
  '「{0}」没能载入': '"{0}" could not be loaded',
  '{0} · {1} 张贴图没读到：{2}': '{0} · {1} texture file(s) not read: {2}',
  '模型「{0}」没能载入': 'The model "{0}" could not be loaded',
};

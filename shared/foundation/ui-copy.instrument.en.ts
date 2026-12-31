/** English copy for the instrument-voice developer test commands (I-288, electron/safety/test-commands/entries-instrument.ts). Fixed application copy only. */
export const ENGLISH_INSTRUMENT_UI_COPY: Readonly<Record<string, string>> = {
  '乐器声': 'Instrument voice (8-bit square)', '乐器声陶笛': 'Instrument voice: ocarina', '乐器声大提琴': 'Instrument voice: cello', '乐器声哼哼': 'Instrument voice: hum',
  // I-299: the settings row 「乐器声怎么演」.
  '乐器声怎么演': 'How her instrument voice plays', '逐字（默认）': 'Letter by letter (default)', '旋律': 'Melody', '旋律加和声': 'Melody with harmony', '原来的': 'The original',
  '只管她自己的乐器声：逐字是一个字一个短声；旋律是按乐句写的曲子；加和声是长音底下多一层很轻的和声；原来的是以前的演法。从下一条回复起生效。':
    'Only her own instrument voice: letter by letter is one short sound per character; melody is a tune written phrase by phrase; harmony adds a very light second voice under the long notes; the original is how she sounded before. Applies from the next reply.',
  // on 「她的声音」 (src/cards/CharacterVoicePlayStyle.ts) and the settings row's way there.
  '怎么演': 'How it plays', '一个字一声，平平的': 'One short sound per character, level', '照着句子哼小曲': 'Each phrase hummed as a tune',
  '小曲加一层轻和声': 'The tune with a light harmony', '以前那样，忽高忽低': 'As before, up and down',
  '用乐器声的角色一起换；点了就算，不用保存。': 'Changes every character who uses an instrument voice. Takes effect as you pick; nothing to save.',
  '她现在用的是别的声音，换回乐器声才听得到。': 'She uses another voice now; you hear this once she is back on the instrument voice.',
  '没有存进去，还是原来的那一种。': 'It was not saved, so it is still the one from before.', '去「她的声音」': 'Go to “Her voice”',
  // Batch 2: her instrument voice as a reading voice (the character page's provider list, the journal, the read-aloud panel).
  '她自己的乐器声': 'Her own instrument voice', '她自己的乐器声（免费）': 'Her own instrument voice (free)',
  '不念字，字在气泡里；免费，不联网。想听她念字，可以换别的声音。': 'It does not read the words (they are in the bubble); free, and it never goes online. To hear her read, pick another voice.',
  // Batch 2: the line under 「声音」 after the move from the system voice (src/voice/instrument/migration-row.ts).
  '换回系统语音': 'Switch back to the system voice',
  // Batch 3: 「她的声音」 on the character page (src/cards/CharacterVoiceInstrument.ts, shared/voice/instrument-form.ts).
  '乐器': 'Instrument', '方波': 'Square', '方波（8bit）': 'Square wave (8-bit)', '哼哼': 'Hum', '大提琴': 'Cello', '陶笛': 'Ocarina', '音高': 'Pitch', '{0} 半音': '{0} semitones', '自动': 'auto',
  '回到自动': 'Back to auto',
  '试听：平静': 'Preview: calm', '试听：开心': 'Preview: happy',
  '没保存也能试听；速度和轻重会跟着她的心情变。': 'You can preview before saving; speed and strength follow her mood.',
  // Review round: the merged first-use line and the home card.
  '「{0}」的 Drama 3 还没填 Key，先用她自己的乐器声说话：不念字，字在气泡里。': 'The Drama 3 key for “{0}” is not filled in yet, so her own instrument voice speaks for now: it does not read the words, which are in the bubble.',
  '「{0}」的百炼还没填连接和 Key，先用她自己的乐器声说话：不念字，字在气泡里。': 'The Bailian connection and key for “{0}” are not filled in yet, so her own instrument voice speaks for now: it does not read the words, which are in the bubble.',
  '不念字，字在气泡里。': 'It does not read the words, which are in the bubble.',
  '我刚泡好茶，坐下喝一口吧？': 'I just made some tea. Here, have a sip.',
  '她现在用自己的乐器声说话：不念字，字在气泡里。想听她念字，可以选 Drama 3、百炼或系统声音。': 'She now speaks in her own instrument voice: it does not read the words, which are in the bubble. To hear her read them, choose Drama 3, Bailian or the system voice.',
  '她先用自己的乐器声说话，不念字；想让她念出来，可以从「她的声音」那一页去填付费声音的 Key。':
    'For now she speaks in her own instrument voice and does not read the words. To have her read them aloud, you can go from the “Her voice” page to fill in a paid voice’s key.',
  '看看她的乐器': 'Show her instrument', '收起她的乐器': 'Hide her instrument',
  'Drama 3 的 Key 还没有填：先用她自己的乐器声读（你可以在「Drama 3 语音」里填）。': 'The Drama 3 key is not filled in yet, so her own instrument voice speaks for now (you can fill it in under “Drama 3 voice”).',
  '百炼的连接和 Key 还没有填：先用她自己的乐器声读（你可以在「百炼语音」里填）。': 'The Bailian connection and key are not filled in yet, so her own instrument voice speaks for now (you can fill them in under “Bailian voice”).',
  // Batch 3 (Codex T-693): the notice before a paid voice makes her short sounds for a call, which had no English.
  'Drama 3（Fish Audio）': 'Drama 3 (Fish Audio)',
  '通话里，她会在回答前先用自己的声音轻轻"嗯"一下。这几声要用{0}现在的声音生成一次：约 {1} 次很短的朗读调用（会产生少量费用），之后存在这台电脑上反复用，换声音时才重新生成。通话本身每句回复的朗读也照常计费。':
    'In a call she first makes a soft “mm” in her own voice before answering. These sounds are made once with the current {0} voice: about {1} very short read-aloud call(s) (a small charge), then kept on this computer and reused. They are made again only when the voice changes. Each reply in the call is also read aloud at the usual charge.',
  // Batch 2: in a call (src/voice/voice-call/call-controls.ts).
  '通话中她每句回复照常用Drama 3朗读，会计费；她自己的乐器声免费。': 'In a call each of her replies is still read with Drama 3, which is billed; her own instrument voice is free.',
  '通话中她每句回复照常用百炼朗读，会计费；她自己的乐器声免费。': 'In a call each of her replies is still read with Bailian, which is billed; her own instrument voice is free.',
  '已把 {0} 个角色从系统语音换成她自己的乐器声。': 'Moved {0} characters from the system voice to their own instrument voice.',
  '默认声音已从系统语音换成她自己的乐器声。': 'The default voice moved from the system voice to her own instrument voice.',
  '默认声音没有存上。': 'The default voice was not saved.',
  '已换回系统语音（{0} 个角色）。': 'Switched back to the system voice ({0} character(s)).',
  '没能全部换回系统语音：{0}': 'Could not switch everything back to the system voice: {0}',
  '她用 8bit 方波乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动': 'She says one fixed line in the 8-bit square instrument voice (made by the program on the spot, not reading words); her mouth follows the notes',
  '她用陶笛乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动': 'She says one fixed line in the ocarina instrument voice (made by the program on the spot, not reading words); her mouth follows the notes',
  '她用大提琴乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动': 'She says one fixed line in the cello instrument voice (made by the program on the spot, not reading words); her mouth follows the notes',
  '她用哼哼乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动，带一点元音的嘴形': 'She says one fixed line in the hum instrument voice (made by the program on the spot, not reading words); her mouth follows the notes and takes a little of the vowel shapes',
  '（测试：已请她用 8bit 方波说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声陶笛”或“测试：乐器声哼哼”。）':
    '(Test: requested the 8-bit square-wave sample. The app makes it on the spot, a little quieter than cloud speech. Her mouth follows the notes. For another sound, keep the same prefix and type “instrument voice ocarina” or “instrument voice hum” after it.)',
  '（测试：已请她用陶笛说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）或“测试：乐器声哼哼”。）':
    '(Test: requested the ocarina sample. The app makes it on the spot, a little quieter than cloud speech. Her mouth follows the notes. For another sound, keep the same prefix and type “instrument voice square” or “instrument voice hum” after it.)',
  '（测试：已请她用大提琴说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）、“测试：乐器声陶笛”或“测试：乐器声哼哼”。）':
    '(Test: requested the cello sample. The app makes it on the spot, a little quieter than cloud speech. Her mouth follows the notes. For another sound, keep the same prefix and type “instrument voice square”, “instrument voice ocarina” or “instrument voice hum” after it.)',
  '（测试：已请她用哼哼说一句固定的话：嘴会跟着音动，带一点元音的嘴形。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）或“测试：乐器声陶笛”。）':
    '(Test: requested the hum sample. The app makes it on the spot, a little quieter than cloud speech. Her mouth follows the notes with a little of the vowel shapes. For another sound, keep the same prefix and type “instrument voice square” or “instrument voice ocarina” after it.)',
};

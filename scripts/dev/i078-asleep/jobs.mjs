// The pictures of the comparison page, for ./run.mjs: node scripts/dev/i078-asleep/jobs.mjs <jobs.json>
import fs from 'node:fs';
const night = [[0, 'awake', 0], [1, 'drowsy', 0], [3, 'falling-asleep', 0], [33, 'asleep', 0], [46, 'micro-awake', 0.3], [58, 'asleep', 0], [66, 'awake', 0.5]];
const names = ['改前', '改后'], base = { model: 'gene', crop: 'bedface', w: 300, h: 270, night, columns: [{ on: false }, { on: true }], times: [] };
const film = (from, seconds, captions, fps = 24) => ({ film: { from, seconds, fps, names, captions } });
const under = { heads: ['坐着点头', '头更低', '躺好挪一挪', '再挪一下', '看你最后一眼', '合眼', '睡着'], names }, small = { ...base, w: 190, h: 190 }, down = [11.2, 15.2, 23.4, 25.2, 31.5, 34.2, 42];
fs.writeFileSync(process.argv[2], JSON.stringify([
  { name: 'v1-under', ask: { ...base, ...film(4, 32, [[0, '她困了，坐下来'], [10, '坐着头一点一点'], [18, '躺下，挪一挪，找个舒服的姿势'], [29, '看你最后一眼，慢慢合上眼']]) } },
  { name: 'v2-called', ask: { ...base, ...film(44, 14, [[0, '她睡着了'], [46, '你轻声叫她一声：先迷糊一下'], [48.7, '认出是你'], [53.2, '又慢慢睡回去']]) } },
  { name: 'v3-woken', ask: { ...base, ...film(65, 9, [[0, '她睡着了'], [66, '你说“醒醒”'], [69, '坐起来时才认出你']]) } },
  { name: 'p-under', ...under, ask: { ...small, times: down } },
  { name: 'p-called', heads: ['睡着', '听见了', '眼睛睁一条缝', '认出你', '看着你', '又睡回去'], names, ask: { ...small, times: [45.8, 46.9, 47.6, 50, 52, 55.4] } },
  { name: 'p-one', ...under, ask: { ...small, model: 'one', times: down } },
  { name: 'p-moods', heads: ['躺好挪一挪', '再挪一下', '睡前那一眼', '被叫到', '认出你', '看着你'], names: ['平常', '紧张', '亲近', '委屈'], ask: { ...small, times: [22.6, 25.2, 32.2, 47, 50.4, 53],
    columns: [{ on: true }, { on: true, her: { values: { C: 88, N: 70 } } }, { on: true, her: { values: { O: 90, D: 75 } } }, { on: true, her: { values: { C: 75, O: 30 } } }] } },
]));

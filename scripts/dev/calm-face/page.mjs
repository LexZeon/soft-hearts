// Lays the calm-face pictures out on one page the user picks from (docs/claude/2026-12-23-calm-face.md).
//   node scripts/dev/calm-face/page.mjs <folder of ./run.mjs> [<html file to put under the heading>] [<folder for pictures of the page itself>]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const out = path.resolve(process.argv[2]), look = process.argv[4], numbers = JSON.parse(fs.readFileSync(path.join(out, 'numbers.json'), 'utf8'));
const intro = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : '';
const MODELS = { gene: 'Gene（随包 PMX）', mumi: 'Mumi（随包 PMX）', one: 'One（随包 VRM）' };
const KINDS = { gloomy: ['忧郁', 'D34 O46 E40 N42 C58'], nervous: ['容易紧张', 'D46 O50 E38 N64 C66'], cool: ['冷淡', 'D40 O34 E52 N40 C44'], sunny: ['开朗', 'D68 O62 E64 N56 C38'], asked: ['随包卡', ''] };
const CARDS = { gene: 'D62 O56 E62 N55 C40，表情强度 90', one: 'D42 O50 E50 N55 C40，表情强度 35', mumi: 'D35 O62 E38 N38 C60，表情强度 50' }; // shared/cards/presets
const CENTRES = { fixed: 'A 现在的', between: 'B 折中', own: 'C 完全以她的平常为中点' };
const percent = n => `${Math.round(n * 100)}%`;
const has = (model, set, kind) => !!numbers[`${model}-${set}-${kind}-fixed`];

function table(model, set) {
  const rows = Object.entries(KINDS).filter(([kind]) => has(model, set, kind)).map(([kind, [name, base]]) => {
    const file = centre => `img/${model}-${set}-${kind}-${centre}.jpg`;
    const cells = Object.keys(CENTRES).map(centre => {
      const n = numbers[`${model}-${set}-${kind}-${centre}`];
      const mix = [n.calm > 0.005 && `平静 ${percent(n.calm)}`, n.glad > 0.005 && `愉快 ${percent(n.glad)}`, n.down > 0.005 && `低落或担心 ${percent(n.down)}`].filter(Boolean).join('，');
      return `<td><img src="${file(centre)}" alt="${name} ${CENTRES[centre]}"><p>${mix}<br>愁眉 ${(n.morphs['困る'] ?? 0).toFixed(2)}，嘴角笑 ${(n.morphs['にっこり'] ?? 0).toFixed(2)}，笑眼 ${(n.morphs['笑い'] ?? 0).toFixed(2)}</p></td>`;
    }).join('');
    return `<tr><th>${name}<small>${base || CARDS[model]}</small></th>${cells}<td><div class="flip"><img src="${file('fixed')}" alt=""><img class="top" src="${file('own')}" alt=""><b class="a">A</b><b class="c">C</b></div><p>A 和 C 来回切换，看眉毛和嘴角</p></td></tr>`;
  }).join('');
  return `<div class="wide"><table><thead><tr><td></td>${Object.values(CENTRES).map(c => `<th>${c}</th>`).join('')}<th>来回切换</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function section(set, title, note, open) {
  const models = Object.entries(MODELS).filter(([m]) => Object.keys(KINDS).some(kind => has(m, set, kind)));
  if (!models.length) return '';
  return `<h2>${title}</h2><p>${note}</p>` + models.map(([m, name]) => `<details ${open ? 'open' : ''}><summary>${name}</summary>${table(m, set)}</details>`).join('');
}

const STYLE = `
body{font:16px/1.6 "Microsoft YaHei",sans-serif;margin:0 auto;max-width:1560px;padding:24px;background:#fafaf8;color:#222}
h1{font-size:26px;margin:0 0 8px}h2{font-size:21px;margin:36px 0 4px}p{margin:6px 0}table{border-collapse:collapse}.wide{overflow-x:auto}
td,th{padding:6px;vertical-align:top;text-align:center;font-weight:normal}thead th{font-weight:bold;font-size:17px}
tbody th{width:110px;vertical-align:middle;font-weight:bold;font-size:18px}small{display:block;font-weight:normal;font-size:12px;color:#666}
td p{font-size:13px;color:#444;line-height:1.4}td img{width:336px;height:336px;display:block;border-radius:6px}
.flip{position:relative;width:336px;height:336px}.flip img{position:absolute;inset:0}.flip b{position:absolute;left:8px;top:6px;background:#222;color:#fff;border-radius:4px;padding:0 8px}
.flip .top,.flip .c{animation:swap 2s step-end infinite}.flip .a{animation:swap 2s step-end infinite;animation-delay:-1s}
@keyframes swap{0%{opacity:1}50%{opacity:0}100%{opacity:0}}
summary{font-size:18px;font-weight:bold;cursor:pointer;margin:14px 0 4px}
.intro table{margin:10px 0}.intro td,.intro th{border:1px solid #ccc;text-align:left;padding:5px 10px;font-size:15px;width:auto}.intro li{margin:4px 0}`;
const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>平静时的脸</title><style>${STYLE}</style>
<h1>平静时的脸：拿谁的“平常”当中点</h1><div class="intro">${intro}</div>
${section('calm', '一、平静，现在真正会看到的力度', '每一行只有“中点”不同，其他都一样，同一个时刻拍的。', true)}
${section('strong', '二、平静，表情画到 3 倍（示意，软件里没有）', '只为看清三档差在哪。另一条线（让心情看得出来）加强的是“比她平时多出来的”那部分，平静时不加，所以它不会把平静的脸变成这样。', true)}
${section('shipped', '三、随包的三张卡自己：平静（真实力度）', '三张很不一样：Gene 平静时带着笑，Mumi 平静时挂着愁，One 略带一点愁。', true)}
${section('shippedSad', '随包的三张卡自己：难过（真实力度）', '和上面的平静对着看：B 和 C 里，Mumi 难过和平静才差得开。', true)}
${section('happy', '四、开心（真实力度）', '离她自己的平常一样远的开心。', false)}
${section('sad', '五、难过（真实力度）', '离她自己的平常一样远的难过。', false)}
</html>`;
fs.writeFileSync(path.join(out, 'index.html'), html);

if (look) { // the page as it is seen, for checking it
  const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.goto('file:///' + path.join(out, 'index.html').replaceAll('\\', '/'));
  await page.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; });
  await page.waitForFunction(() => [...document.images].every(i => i.complete));
  console.log('pictures missing', await page.evaluate(() => [...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute('src'))));
  fs.mkdirSync(look, { recursive: true });
  await page.screenshot({ path: path.join(look, 'top.png') });
  for (const [n, box] of (await page.$$('details')).entries()) await box.screenshot({ path: path.join(look, `look-${n}.png`) });
  await browser.close();
  process.exit(0);
}

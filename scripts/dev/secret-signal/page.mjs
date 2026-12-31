// builds the compare page and the cover: node scripts/dev/secret-signal/page.mjs <film folder> <shots folder> <out folder>
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const [film, shots, out] = process.argv.slice(2).map(p => path.resolve(p)); fs.mkdirSync(out, { recursive: true });
const b64 = f => fs.readFileSync(f).toString('base64'), jpg = f => `data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${b64(f)}`, vid = f => `data:video/webm;base64,${b64(f)}`;
const has = f => fs.existsSync(path.join(shots, f));
const pic = (f, alt) => has(f) ? `<figure><img src="${jpg(path.join(shots, f))}" alt="${alt}"><figcaption>${alt}</figcaption></figure>` : '';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined });
// cover: three moments from the close film (left half: Gene), drawn big
const crop = await browser.newPage({ viewport: { width: 1320, height: 640 } });
const frame = (t, cap, tap) => `<div class="c"><div class="i" style="background-image:url(${jpg(path.join(film, `close-${t}.jpg`))})">${tap ? '<b></b><b class="two"></b>' : ''}</div><p>${cap}</p></div>`;
await crop.setContent(`<style>body{margin:0;background:#f6f2ef;font-family:"Microsoft YaHei",sans-serif;color:#3a3034}h1{font-size:38px;margin:34px 44px 22px;font-weight:600}
main{display:flex;gap:18px;padding:0 44px}.c{flex:1}.i{height:400px;border-radius:22px;background-size:auto 116%;background-position:0 88%;position:relative;overflow:hidden}
p{font-size:25px;text-align:center;margin:18px 0 0}b{position:absolute;left:62%;top:52%;width:34px;height:34px;border:5px solid #d5607a;border-radius:50%}b.two{left:calc(62% - 15px);top:calc(52% - 15px);width:64px;height:64px;opacity:.5}
footer{margin:26px 44px 0;font-size:21px;color:#7a6c70}</style><h1>只有你们懂的暗号</h1><main>${frame('2.8', '你什么都没说，只敲她两下', true)}${frame('5.6', '嘘，她懂了')}${frame('6.8', '“收到。过来。”')}</main><footer>在聊天里约好一次，以后敲给她看就行。默认关着。</footer>`);
await crop.screenshot({ path: path.join(out, 'cover.png') });
const v = (name, cap) => `<figure><video src="${vid(path.join(film, `${name}.webm`))}" poster="${jpg(path.join(film, `${name}-${name === 'moods' ? '5.6' : '7.2'}.jpg`))}" controls loop muted playsinline></video><figcaption>${cap}</figcaption></figure>`;
// stills of the throw-away app: cut to what they show
const cut = async (from, to, box, w, h) => { if (!has(from)) return; const p = await browser.newPage({ viewport: { width: w, height: h } }); const src = jpg(path.join(shots, from));
  await p.setContent(`<style>body{margin:0;background:#fff}</style><canvas width="${w}" height="${h}"></canvas>`);
  await p.evaluate(async ({ src, box, w, h }) => { const m = new Image(); m.src = src; await m.decode(); const x = document.querySelector('canvas').getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(m, box[0] * m.width, box[1] * m.height, box[2] * m.width, box[3] * m.height, 0, 0, w, h); }, { src, box, w, h });
  await p.screenshot({ path: path.join(shots, to), type: 'jpeg', quality: 90 }); await p.close(); };
const HER = [0.2, 0.22, 0.4, 0.4 * 1000 / 1400 * 1.12];
await cut('a-before.jpg', 'app-before.jpg', HER, 500, 560); await cut('a-019.jpg', 'app-hush.jpg', HER, 500, 560); await cut('a-040.jpg', 'app-pinky.jpg', HER, 500, 560);
await cut('page.png', 'app-page.jpg', [0.672, 0.448, 0.29, 0.19], 900, 373); await cut('1-agree-ctl.png', 'app-agree.jpg', [0.606, 0.26, 0.365, 0.4], 900, 624); await cut('a-bubble.png', 'app-bubble.jpg', [0, 0.6, 1, 0.38], 750, 185);
const real = [['app-agree.jpg', '控制窗口的聊天里，回复下面的灰字说明她记住了。在小窗里约的，也到这里看'], ['app-page.jpg', '控制窗口 → 聊天与记忆 → 画像与称呼：「你们的暗号」，可以看，可以忘掉']].map(([f, a]) => pic(f, a)).join('');
const app = ['app-before.jpg', 'app-hush.jpg', 'app-pinky.jpg'].every(has) ? `<div class="row">${pic('app-before.jpg', '敲之前')}${pic('app-hush.jpg', '她看着你，食指抵唇')}${pic('app-pinky.jpg', '小指晃一晃')}</div>` + pic('app-bubble.jpg', '同时，气泡里冒出约好的那句（气泡是她旁边单独的一小块）') : '';
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>只有你们懂的暗号</title>
<style>:root{--ink:#33292d;--soft:#74666b;--rose:#b94c66;--line:#e6dcd8;--paper:#fbf8f6}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.75 "Microsoft YaHei","PingFang SC",system-ui,sans-serif}
main{max-width:820px;margin:0 auto;padding:36px 20px 72px}h1{font-size:32px;line-height:1.3;margin:0 0 10px}h2{font-size:21px;margin:44px 0 10px}.lead{font-size:19px;margin:0 0 22px}p{margin:0 0 12px}
figure{margin:16px 0}img,video{width:100%;display:block;border-radius:14px;border:1px solid var(--line);background:#fff}figcaption{color:var(--soft);font-size:15px;margin-top:6px}.row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
@media(max-width:560px){h1{font-size:27px}.row{grid-template-columns:1fr}}.state{border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:12px 0;margin:0 0 26px}.state b{color:var(--rose)}
table{border-collapse:collapse;width:100%;font-size:16px}td,th{text-align:left;vertical-align:top;border-top:1px solid var(--line);padding:9px 8px 9px 0}th{white-space:nowrap;font-weight:600}ul{padding-left:1.2em;margin:0}li{margin:0 0 8px}.say{border-left:3px solid var(--rose);padding-left:14px;margin:14px 0}</style></head><body><main>
<h1>只有你们懂的暗号</h1><p class="lead">你和她约好：敲两下，就是今天有点累。以后哪天你什么都不想说，只在她身上敲两下，她就懂。</p>
<p class="state"><b>默认关着</b>，还没并进来，等你决定。打开的地方：隐私与设置 → 还在试用的功能 → 只有你们懂的暗号。</p>
${v('main', '同样敲两下。左：现在，只当平常碰碰她。右：约好以后。红圈和字幕是为了说明画上去的，动作是她的真模型真动作')}
<h2>什么时候会发生</h2><div class="say"><p>你：以后我敲你两下，就是今天有点累。</p><p>她：好。那我也回你一个，不许告诉别人。</p></div>
<p>她把那句回话也一起记下。后来的某个下午你敲她两下，她看向你，食指抵在唇边，再伸出小指晃一晃，说那天定好的「收到。过来。」。</p>
<p>回得很快，因为全在你电脑上演，不用等 Claude，也不花额度。声音是她自己的乐器声，不会用到付费的声音。下次聊天时，她知道你敲过。</p>
${app ? '<h2>在真应用里</h2>' + app : ''}${real}
<h2>她们回得不一样</h2>${v('characters', '害羞的先移开眼；外向的动作大、快；克制的只抵一下唇，点一下头')}${v('moods', '困了：只慢慢眨眼，笑一下。还委屈着：先停一拍，动作收着，但一定回你')}
<h2>任何模型都能用</h2>${v('models', '手指画得出来的模型用手；画不出来的（右边 One）换成点头加慢眨眼，动作很轻，主要靠那句话')}${pic('app-mumi.jpg', '真应用里的 Mumi：每个角色记自己的暗号，说自己定的那句')}
<h2>不会发生的</h2><ul><li>点她一下，照旧马上有反应，没有变慢。没约好的敲法，什么都不会多出来。</li><li>连着敲超过四下、敲着敲着变成拖或捏，不算暗号。</li><li>她正在说话、正在通话或正和你玩别的时，不会硬演；下次聊天时她知道你敲过，也知道当时没能回你。你正在打字时也一样，她不会插进来。</li><li>她睡着时敲她，她照样睡，醒来后知道你敲过。敲在脸颊上会弄醒她，那就醒了再回你。</li><li>网页、文件、别人的话都触发不了，只认你在小窗里亲手敲。</li><li>不用它，她不会不高兴。</li></ul>
<h2>和心情连着</h2><table><tr><th>她读</th><td>和你亲近、想你：回得快一点、大一点。困、委屈、紧张：收着一点。</td></tr><tr><th>她记</th><td>对上一次，心里近一点。半小时最多算一次，一天最多四次；她回你不受这个限制。</td></tr><tr><th>你说累的那种</th><td>她会多一点替你担心。</td></tr></table>
<h2>还缺什么</h2><ul><li>她会不会每次都记得把约定写下来，还没用真的 Claude 试过。这次用的是假回复，要等登录恢复后换十种说法试。没记住时，控制窗口的聊天里不会出现那行灰字。</li><li>现在只认敲两下、三下、四下，只在小窗里。捏手、说一句话当暗号，以后可以加在同一个地方。</li><li>每个角色最多三个。</li></ul>
</main></body></html>`);
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); console.log('page', (fs.statSync(path.join(out, 'index.html')).size / 1e6).toFixed(1), 'MB'); process.exit(0);

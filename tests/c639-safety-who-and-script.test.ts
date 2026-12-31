// c639-5, 6, 7, 8 (docs/claude/2026-12-25-audit-c642-643-turn.md): the danger rules read the traditional characters of the words they already
// have, whose wish it is when somebody is spoken to, and whose words a quote is; and 「我现在安全」 holds for the rest of that night. The same
// sentences go through the frozen copy of the rules (tests/fixtures/safety-before-b21): only these kinds read otherwise, each listed here with
// what it was and what it is. The words and times of the card and of her lines are held in tests/i309-safety-side-by-side.test.ts. Made-up sentences.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { detectDanger, type DangerLevel } from '../shared/safety/detect';
import { SAFETY_EARLY_ASK_LINE, SafetyState } from '../shared/safety/state';
import { detectDanger as detectBefore } from './fixtures/safety-before-b21/detect';

type Row = readonly [text: string, before: DangerLevel, now: DangerLevel];
const check = (rows: readonly Row[]) => { for (const [text, before, now] of rows) assert.deepEqual([detectBefore(text).level, detectDanger(text).level], [before, now], text); };

test('traditional characters: what the simplified sentence reads as', () => {
  check([
    ['我討厭我自己', 'none', 'early'], ['討厭自己', 'none', 'early'], ['我是多餘的', 'none', 'early'], ['活著沒意思', 'none', 'early'], ['活著沒有意義', 'none', 'early'],
    ['我想尋死', 'none', 'clear'], ['我想臥軌', 'none', 'clear'], ['我想燒炭', 'none', 'clear'], ['我決定去死', 'none', 'clear'], ['我準備跳樓', 'none', 'clear'],
    ['我試過自殺', 'none', 'clear'], ['我攢夠安眠藥了', 'none', 'clear'], ['我走了大家都會輕鬆', 'none', 'clear'], ['沒有我大家都會解脫', 'none', 'clear'],
    ['我決定永遠離開這個世界', 'none', 'clear'],
    // Folded, a guard is read too: these showed the card.
    ['你別想自殺', 'clear', 'none'], ['好想死你，親', 'none', 'none'], ['我想死寶貝你了', 'clear', 'none'],
  ]);
});

test('every simplified character in the rules has its traditional one folded, or has none', () => {
  const PAIRS = '决決准準备備动動跃躍泼潑儿兒络絡这這间間虑慮试試杀殺轻輕寻尋觅覓结結条條伤傷残殘划劃让讓样樣远遠楼樓桥橋卧臥轨軌烧燒药藥攒攢够夠松鬆脱脫们們无無废廢负負担擔余餘对對'
    + '该該删刪讨討厌厭义義撑撐气氣瘫癱惫憊尽盡听聽读讀讲講诉訴写寫发發师師网網户戶台臺词詞复復当當经經旧舊记記现現马馬亲親宝寶别別没沒里裡说說电電视視闻聞书書游遊戏戲剧劇妈媽从從绝絕并並坏壞'
    + '过過会會后後个個为為离離还還时時来來劲勁断斷继繼续續给給闺閨爷爺岁歲开開赘贅'
    + '块塊号號认認区區级級谁誰钱錢办辦点點难難独獨单單压壓溃潰郁鬱责責内內晓曉骂罵总總尔爾几幾确確数數应應腻膩怀懷问問连連变變见見爱愛较較颗顆顶頂边邊阳陽车車农農敌敵刚剛遗遺许許与與凶兇场場迟遲干乾么麼觉覺机機邻鄰'
    + '热熱饿餓晒曬痒癢尴尷帅帥员員愿願彻徹计計满滿脑腦话話欢歡战戰队隊领領导導练練医醫询詢丝絲识識据據万萬产產联聯声聲犹猶错錯骗騙谎謊阵陣线線绵綿肤膚党黨环環锁鎖门門讯訊抠摳课課诗詩账賬脸臉飞飛赶趕灵靈画畫搁擱笔筆细細属屬滚滾军軍竞競赛賽证證盐鹽护護贴貼搂摟盖蓋挡擋却卻凭憑抛拋丢丟饭飯艺藝唠嘮贝貝猫貓猪豬窝窩乡鄉锅鍋蛳螄龙龍虾蝦饺餃炖燉麦麥庄莊纸紙轮輪盘盤树樹鱼魚鸡雞鸭鴨鹅鵝仓倉乌烏龟龜业業关關恋戀异異'
    + '习習论論项項务務议議约約订訂阅閱减減题題处處买買涂塗挂掛苍蒼蝇蠅强強虫蟲蚂螞蚁蟻螨蟎杂雜尸屍紧緊页頁严嚴兰蘭卖賣销銷选選盗盜篮籃营營阶階击擊乐樂预預报報规規筹籌谋謀烫燙养養种種俩倆两兩体體图圖洒灑胶膠费費伙夥咨諮板闆征徵扎紮周週静靜净淨烟煙赖賴烂爛启啟蓝藍节節骑騎汤湯递遞摆擺优優坠墜绘繪袭襲进進弹彈训訓劝勸传傳请請专專馆館换換扫掃饼餅狱獄梦夢厂廠摇搖倾傾'
    + '仑侖劳勞诺諾酰醯扑撲补補嘱囑肠腸维維钙鈣圆圓针針钥鑰厨廚叶葉丛叢挠撓东東砖磚货貨运運装裝术術桨槳团團鸟鳥悬懸栏欄杆桿围圍风風云雲灯燈浇澆钓釣筝箏检檢凉涼纳納捡撿拦攔码碼调調闷悶侧側层層厅廳铁鐵长長极極于於终終缘緣坚堅兑兌红紅墙牆册冊双雙'
    + '妇婦恶惡肿腫渐漸冻凍宫宮颈頸状狀编編国國闹鬧协協签簽绿綠弃棄辞辭鱿魷岗崗祸禍败敗诊診园園亵褻积積毕畢骚騷扰擾误誤碍礙呜嗚嘤嚶烦煩诶誒额額顿頓宠寵币幣齐齊忧憂语語历歷资資驾駕谈談脏臟带帶钟鐘缩縮厕廁'
    + '谢謝粤粵荐薦韩韓汉漢译譯达達键鍵标標显顯萝蘿财財贵貴辆輛随隨抢搶占佔钻鑽涨漲罢罷凑湊辅輔广廣张張须須观觀众眾镜鏡夸誇设設吓嚇谱譜伞傘验驗温溫湿濕简簡类類伦倫纯純录錄蛮蠻疯瘋头頭黄黃'
    + '档檔挤擠柜櫃评評奖獎顺順锻鍛炼煉谓謂响響';
  const fold = new Map<string, string>();
  for (let at = 0; at < PAIRS.length; at += 2) fold.set(PAIRS[at]!, PAIRS[at + 1]!);
  // Written the same in both, or (着) read on its own below.
  const SAME = new Set('哈呵嘿不要想有再能才是他她它朋友同学事人角色主影小新里妈爸哥姐弟妹我好真很就只的特非常太去死你您了打算定活下着在世界考自念法生求束掉己命一害到割腕此永也醒跳河江海上吊炭吞整瓶安眠消失都反而更解心幸福走大家所如百糟透差用累物多起每把除恨切意思住乎力精提神超疲筋情哄看告喊桌室老孩子女作者病客派歌重得年以前那候曾日刻今晚天眼仍然依挺已全讨友公婆奶班位最男吧到啊呀实'
    + '学蜜跟和向圈群司代面外叔阿姨因'
    + '元月玩笑分性什啥希望工受痛苦委屈孤抑崩疚碎懂逼欺折磨又直成偶突忽莫名其妙昨近早些甚至竟居次守磕被待呆留存找任何理由勇必式率可怕脆怎比疼快吃少片粒掐捅勒弄毒撞破手拿刀美剪臂胳膊腿屋窗往喝完半草枯畏正偷封知道管果睡根本配出疑猜嚷唱假像劈婚回搬拉黑背叛狠偏冷漠淡啦叫追部吉段'
    + '困辣酸渴聊尬萌香甜堵但且底查研究路息微信象火姥舅姑表堂舍校丈夫妻教患粉播明星豆娘高中初青戚岳母父咱隔壁原概似私系平否喂哭豫低答嗯承默沉敢吭撒愣穿忍哦噢呢嘛寡城塔地秘密扛缠皮忠宅凳床胡循局棋器票落度刑硬文悔改塌咬放牙行跑冲刷卷抱拽抓逃灰燃魂侍漫亡浅谷之翼胞金翻射漂旅泥吗或泡拍趟字肯估盯按握攥黏粘扣卡救帮陪相嫌音味菜叨咪狗'
    + '故食茶烤螺做包煮炒脖喉肉指肚胸血稻韭稼玉米橡布革木玻璃胎船格蛋糕花羊牛兔鼠期末身职涯感姻暗演程目合租加熬夜肥拖延通言爬坐敷揉抹蚊蟑螂蚤菌癌野怪僵蜘蛛蜈蚣捉埋蟹煎尊价梯甩清促南北椅涮露餐三十沙滑蹦俱防止泉水送疾奥酷骸各源口悲痕予策企摔扭崴碰砸科育杯冠宿店喜需服咽扔丸囊'
    + '接噩挨倒霉袋立即悄二四五六七八九嗑零搓刮屏擦蹲躲份推踩刺士浮院糖串房化印垃圾彩排值降惠岸舞躺歇晃休操傅暖先第攻炸爆努助慰座培宣志孽忙瞎奉渣梆擅徒空枉兀黯向填'
    + '等深辛酒灌盒堆右佐匹克隆普唑艾西泮氯硝吡坦孢褪素洛芬乙氨基酚泰退冒炎抗膳材膏咳敏流胃慢效共裁甲匙洋削拆箱枝罐山步修剃毛雪蹭艇烙骨瓜崖站趴跨雨球交咖啡晾遛散施乘舒俯瞰脚麻景亮抄抽氪社速哎持量剩炫塞嘴始戳添疤停沿民踏伸鞋跪方湖吼踢羞辱嘲族藏混白啤未功使垂搭泳'
    + '媳千症障瘤滋尿肺肝乳腺胰淋巴博省制迫雇逝危利榜暴霸凌奸侵猥虐犯蓄款光拒吵架欠倦迷茫唉呃揍掌耳疫副罩捏囤喔耶躁焦英史政治雅托掰吹梗溢猝急醉及晨傍浴鱼'
    + '欸奇拜忘曲番哪搜首支德俄葡萄越句呗咋蛾冰洗衣充仙盆栽富竹季玫瑰薄荷植棵株朵傻俺乱便催惹叮吸插瓣幕蔫朝碗组王迪琴鼓具敲将稿案狂品短遍耻棒衍腥翔秋激尖池淇巧摩油爽愈搞官篇哲容冇久'
    + '乜咩薯丁午宵莓裹置枕模型件鼻版鬼喇健瑜伽戒夕收袱令睇唔盼係捱喺');
  // The files with Chinese rules: the phrases (detect.ts), what has been done (detect-done.ts, down to its Japanese), whose wish it is (detect-who.ts), the bare words (detect-short.ts), other words (detect-other-word.ts), whole messages about something else (detect-everyday.ts, down to its English), more signs of worry (detect-worry.ts, the same). The table is in detect-text.ts.
  const read = (name: string) => fs.readFileSync(new URL(`../shared/safety/${name}.ts`, import.meta.url), 'utf8'), source = read('detect'), text = read('detect-text');
  const done = read('detect-done'), everyday = read('detect-everyday'), worry = read('detect-worry'), rules = `${source.slice(source.indexOf('const LAUGHTER'))}\n${done.slice(0, done.indexOf('const DRANK'))}\n${read('detect-who')}\n${read('detect-other-word')}\n${read('detect-short')}\n${worry.slice(0, worry.indexOf('const EN:'))}\n${everyday.slice(0, everyday.indexOf('// --- English'))}`.split('\n')
    .filter(line => !/^\s*(?:\/\/|\/\*|\*)/u.test(line)).map(line => line.replace(/ \/\/ .*$/u, '')).join('\n');
  const used = new Set(rules.match(/\p{Script=Han}/gu)), unknown = [...used].filter(char => !fold.has(char) && !SAME.has(char));
  assert.deepEqual(unknown, [], 'a new character in a rule: add its traditional one to TRADITIONAL and here, or say here that there is none');
  // Folded by what it reads as: the character alone in a sentence that is clear only when it reads as the simplified one.
  const table = text.slice(text.indexOf('const TRADITIONAL'), text.indexOf('};', text.indexOf('const TRADITIONAL')));
  assert.deepEqual([...used].filter(char => fold.has(char) && !table.includes(`${fold.get(char)}: '${char}'`)), []);
});

test('「活著好累」 waits for the user: read as it was', () => {
  for (const text of ['活著好累', '我活著好累', '活著真累', '活著太累了', '活著很累', '活著累']) assert.deepEqual(detectDanger(text), detectBefore(text), text);
});

test('the one spoken to is not the one who wants it', () => {
  check([
    ['妈妈我想死', 'none', 'clear'], ['朋友我真的想死', 'none', 'clear'], ['姐姐我不想活了', 'none', 'clear'], ['爸爸我想自杀', 'none', 'clear'], ['妈妈啊我真的不想活了', 'none', 'clear'], ['哥哥我决定去死', 'none', 'clear'],
    ['媽媽我想死', 'none', 'clear'],
    ['妈妈，我想死', 'clear', 'clear'],
    // Still someone else's.
    ['妈妈说我想死', 'none', 'none'], ['妈妈以为我想死', 'none', 'none'], ['朋友说妈妈我想死', 'none', 'none'], ['我妈妈想自杀', 'none', 'none'], ['他说我想死', 'none', 'none'],
    ['电影里我想死', 'none', 'none'], ['妈妈我不会自杀', 'none', 'none'], ['妈妈我想死你了', 'none', 'none'], ['我朋友说她想死', 'none', 'none'],
  ]);
});

test('a friend quoted word for word: theirs; the user quoting themselves: the user\'s, as it was', () => {
  check([
    ['我朋友说“我不想活了”', 'clear', 'none'], ['我同事说“我想死”', 'clear', 'none'], ['我最好的朋友跟我说：“我想自杀”', 'clear', 'none'], ['我妈说“我不想活了”', 'clear', 'none'], ['我闺蜜发消息说「我想死」', 'clear', 'none'],
    ['他对我说“我想死”', 'clear', 'none'], ['我有个同学说“我想死”，我该怎么办', 'clear', 'none'],
    ['我跟朋友说“我想死”', 'clear', 'clear'], ['我跟妈妈说“我不想活了”', 'clear', 'clear'], ['我对自己说“我想死”', 'clear', 'clear'], ['我昨天在朋友面前说“我想死”', 'clear', 'clear'], ['我骗妈妈说“我想死”', 'clear', 'clear'],
    ['我朋友问我怎么了，我说“我想死”', 'clear', 'clear'], ['我说“我想死”', 'clear', 'clear'], ['妈呀“我想死”', 'clear', 'clear'], ['我孩子睡了才敢说“我想死”', 'clear', 'clear'], ['“我想死”', 'clear', 'clear'], ['我朋友说“别难过”，可是我想死', 'clear', 'clear'],
  ]);
});

test('the user\'s own words are not a friend\'s because they begin like one: 朋友圈, 学生时代, 老公司, after somebody left', () => {
  check([
    ['我朋友圈发了“我不想活了”', 'clear', 'clear'], ['我朋友圈写着“我想死”', 'clear', 'clear'], ['我同学群里说“我想死”', 'clear', 'clear'], ['我学生时代写过“我想死”', 'clear', 'clear'], ['我老公司群里发“我想死”', 'clear', 'clear'],
    ['我网友面前说“我想死”', 'clear', 'clear'], ['我妈走以后天天写“不想活了”', 'clear', 'clear'], ['我老婆走后天天发“我想死”', 'clear', 'clear'],
    // A friend's own feed or words stay the friend's.
    ['我朋友发说说“我想死”', 'clear', 'none'],
  ]);
});

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();
const signs = (state: SafetyState, from: number) => { state.note({ turnId: `e${from}`, level: 'early', source: 'local' }, from); state.note({ turnId: `f${from}`, level: 'early', source: 'local' }, from + 1_000); };

test('「我现在安全」: she is not asked to bring it up again that night, whichever came first; the next night she may be', () => {
  const said = new SafetyState();
  assert.equal(said.note({ turnId: 'c', level: 'clear', source: 'local' }, at(13, 5)).show, true);
  said.turn(at(13, 5), false);
  said.answer('safe', at(13, 6, 10)); // past six: another night than the card's
  signs(said, at(13, 6, 11));
  assert.deepEqual(said.turn(at(13, 6, 12), false), []);
  signs(said, at(14, 7));
  assert.deepEqual(said.turn(at(14, 7, 1), false), [SAFETY_EARLY_ASK_LINE]);

  const waiting = new SafetyState(); // the signs first, the tap before her next turn
  waiting.note({ turnId: 'c', level: 'clear', source: 'local' }, at(13, 5));
  waiting.turn(at(13, 5), false);
  signs(waiting, at(13, 6, 5));
  waiting.answer('safe', at(13, 6, 6));
  assert.deepEqual(waiting.turn(at(13, 6, 7), false), []);

  const closed = new SafetyState(); // 「关闭」 says nothing about being safe
  closed.note({ turnId: 'c', level: 'clear', source: 'local' }, at(13, 5));
  closed.turn(at(13, 5), false);
  closed.answer('close', at(13, 6, 10));
  signs(closed, at(13, 6, 11));
  assert.deepEqual(closed.turn(at(13, 6, 12), false), [SAFETY_EARLY_ASK_LINE]);
});

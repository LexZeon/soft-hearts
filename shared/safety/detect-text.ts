/**
 * The text the danger rules read (shared/safety/detect.ts): one script, one spelling, and once more with the pauses inside a sentence taken out.
 * Pure; nothing is kept.
 */
import { everyMatch, swap } from '../foundation/word-needs';
/** Every traditional character the rules below have a simplified one for, folded, so one list serves both (tests/c639-safety-who-and-script.test.ts reads the rules for one left out). */
const TRADITIONAL: Readonly<Record<string, string>> = {
  殺: '杀', 傷: '伤', 頓: '顿', 寵: '宠', 幣: '币', 齊: '齐', 憂: '忧', 語: '语', 歷: '历', 資: '资', 駕: '驾', 談: '谈', 髒: '脏', 臟: '脏', 帶: '带', 鐘: '钟', 縮: '缩', 廁: '厕', 輕: '轻', 樓: '楼', 結: '结', 沒: '没', 會: '会', 們: '们', 對: '对', 刪: '删', 這: '这', 離: '离', 讓: '让',
  為: '为', 個: '个', 麼: '么', 樣: '样', 過: '过', 還: '还', 後: '后', 殘: '残', 藥: '药', 無: '无', 義: '义', 撐: '撑', 氣: '气',
  憊: '惫', 盡: '尽', 厭: '厌', 嗎: '吗', 說: '说', 覺: '觉', 斷: '断', 劃: '划', 勁: '劲', 負: '负', 擔: '担', 廢: '废', 該: '该',
  開: '开', 時: '时', 從: '从', 來: '来', 劇: '剧', 機: '机', 價: '价', 電: '电', 視: '视', 惱: '恼', 將: '将', 媽: '妈', 爺: '爷',
  幫: '帮', 終: '终', 煩: '烦', 嚇: '吓', 熱: '热', 餓: '饿', 尷: '尴', 尬: '尬', 書: '书', 遊: '游', 戲: '戏', 聞: '闻', 謝: '谢',
  決: '决', 準: '准', 備: '备', 動: '动', 躍: '跃', 潑: '泼', 兒: '儿', 絡: '络', 間: '间', 慮: '虑', 試: '试', 尋: '寻', 覓: '觅', 條: '条',
  遠: '远', 橋: '桥', 弔: '吊', 臥: '卧', 軌: '轨', 燒: '烧', 攢: '攒', 夠: '够', 鬆: '松', 脫: '脱', 餘: '余', 討: '讨', 癱: '瘫', 壞: '坏',
  聽: '听', 讀: '读', 講: '讲', 訴: '诉', 寫: '写', 發: '发', 師: '师', 網: '网', 戶: '户', 臺: '台', 詞: '词', 復: '复', 複: '复', 當: '当',
  經: '经', 舊: '旧', 記: '记', 現: '现', 馬: '马', 親: '亲', 寶: '宝', 別: '别', 裡: '里', 裏: '里', 絕: '绝', 並: '并', 併: '并', 隻: '只',
  鯊: '鲨', 繼: '继', 續: '续', 歲: '岁', 閨: '闺', 給: '给', 贅: '赘',
  塊: '块', 號: '号', 認: '认', 區: '区', 級: '级', 誰: '谁', 錢: '钱', 辦: '办', 點: '点', 難: '难', 獨: '独', 單: '单', 壓: '压', 潰: '溃', 鬱: '郁', 責: '责', 內: '内', 曉: '晓', 罵: '骂', 總: '总',
  爾: '尔', 幾: '几', 確: '确', 數: '数', 應: '应', 膩: '腻', 懷: '怀', 問: '问', 連: '连', 變: '变', 見: '见', 愛: '爱', 較: '较', 顆: '颗', 頂: '顶', 邊: '边', 陽: '阳', 車: '车', 農: '农', 敵: '敌',
  剛: '刚', 遺: '遗', 許: '许', 與: '与', 兇: '凶', 場: '场', 鄰: '邻', 遲: '迟', 乾: '干',
  曬: '晒', 癢: '痒', 帥: '帅', 員: '员', 願: '愿', 徹: '彻', 計: '计', 滿: '满', 腦: '脑', 話: '话', 歡: '欢', 戰: '战', 隊: '队', 領: '领', 導: '导', 練: '练', 醫: '医', 詢: '询', 絲: '丝', 識: '识', 據: '据', 萬: '万', 產: '产', 聯: '联', 聲: '声', 猶: '犹', 錯: '错',
  騙: '骗', 謊: '谎', 陣: '阵', 線: '线', 綿: '绵', 膚: '肤', 黨: '党', 環: '环', 鎖: '锁', 門: '门', 訊: '讯', 摳: '抠', 課: '课', 詩: '诗', 賬: '账', 臉: '脸', 飛: '飞', 趕: '赶', 靈: '灵', 畫: '画', 擱: '搁', 筆: '笔', 細: '细', 屬: '属', 滾: '滚', 軍: '军', 競: '竞',
  賽: '赛', 證: '证', 鹽: '盐', 護: '护', 貼: '贴', 摟: '搂', 蓋: '盖', 擋: '挡', 卻: '却', 憑: '凭', 拋: '抛', 丟: '丢', 飯: '饭', 藝: '艺', 嘮: '唠', 貝: '贝', 貓: '猫', 豬: '猪', 窩: '窝', 鄉: '乡', 鍋: '锅', 螄: '蛳', 龍: '龙', 蝦: '虾', 餃: '饺', 燉: '炖', 麥: '麦',
  莊: '庄', 紙: '纸', 輪: '轮', 盤: '盘', 樹: '树', 魚: '鱼', 雞: '鸡', 鴨: '鸭', 鵝: '鹅', 倉: '仓', 烏: '乌', 龜: '龟', 業: '业', 關: '关', 戀: '恋', 異: '异', 習: '习', 論: '论', 項: '项', 務: '务', 議: '议', 約: '约', 訂: '订', 閱: '阅', 減: '减', 題: '题', 處: '处',
  買: '买', 塗: '涂', 掛: '挂', 蒼: '苍', 蠅: '蝇', 強: '强', 蟲: '虫', 螞: '蚂', 蟻: '蚁', 蟎: '螨', 雜: '杂', 屍: '尸', 緊: '紧', 頁: '页', 嚴: '严', 蘭: '兰', 賣: '卖', 銷: '销', 選: '选', 盜: '盗', 籃: '篮', 營: '营', 階: '阶', 擊: '击', 樂: '乐', 預: '预', 報: '报',
  規: '规', 籌: '筹', 謀: '谋', 燙: '烫', 養: '养', 種: '种', 倆: '俩', 兩: '两', 體: '体', 圖: '图', 灑: '洒', 膠: '胶', 費: '费', 夥: '伙', 諮: '咨', 闆: '板', 徵: '征', 紮: '扎', 週: '周', 睏: '困', 獄: '狱', 夢: '梦', 廠: '厂', 帳: '账',
  靜: '静', 淨: '净', 煙: '烟', 賴: '赖', 爛: '烂', 啟: '启', 藍: '蓝', 節: '节', 騎: '骑', 湯: '汤', 遞: '递', 擺: '摆', 優: '优', 墜: '坠', 繪: '绘', 襲: '袭', 進: '进', 彈: '弹', 訓: '训', 勸: '劝', 搖: '摇', 傾: '倾', 傳: '传', 請: '请', 專: '专', 館: '馆', 換: '换', 掃: '扫', 餅: '饼',
  侖: '仑', 勞: '劳', 諾: '诺', 醯: '酰', 撲: '扑', 補: '补', 囑: '嘱', 腸: '肠', 維: '维', 鈣: '钙', 圓: '圆', 針: '针', 鑰: '钥', 廚: '厨', 葉: '叶', 叢: '丛', 撓: '挠', 東: '东', 磚: '砖', 貨: '货', 運: '运', 裝: '装', 術: '术', 槳: '桨', 團: '团', 鳥: '鸟', 懸: '悬', 欄: '栏', 桿: '杆', 圍: '围', 風: '风', 雲: '云', 燈: '灯', 澆: '浇', 釣: '钓', 箏: '筝', 檢: '检', 涼: '凉', 納: '纳', 撿: '捡', 攔: '拦', 碼: '码', 調: '调', 悶: '闷', 側: '侧', 層: '层', 廳: '厅', 鐵: '铁', 長: '长', 極: '极', 於: '于', 緣: '缘', 堅: '坚', 兌: '兑', 紅: '红', 牆: '墙', 墻: '墙', 冊: '册', 雙: '双',
  粵: '粤', 薦: '荐', 韓: '韩', 漢: '汉', 譯: '译', 達: '达', 鍵: '键', 標: '标', 顯: '显', 蘿: '萝', 財: '财', 貴: '贵', 輛: '辆', 隨: '随', 搶: '抢', 佔: '占', 鑽: '钻', 漲: '涨', 罷: '罢', 湊: '凑', 輔: '辅', 廣: '广', 張: '张', 須: '须', 觀: '观', 眾: '众', 鏡: '镜', 誇: '夸', 設: '设', 譜: '谱', 傘: '伞', 驗: '验', 溫: '温', 濕: '湿', 簡: '简', 類: '类', 倫: '伦', 純: '纯', 錄: '录', 蠻: '蛮', 瘋: '疯', 頭: '头', 黃: '黄',
  婦: '妇', 惡: '恶', 腫: '肿', 漸: '渐', 凍: '冻', 宮: '宫', 頸: '颈', 狀: '状', 編: '编', 國: '国', 鬧: '闹', 協: '协', 簽: '签', 綠: '绿', 棄: '弃', 辭: '辞', 魷: '鱿', 崗: '岗', 禍: '祸', 敗: '败', 診: '诊', 園: '园', 褻: '亵', 積: '积', 畢: '毕', 騷: '骚', 擾: '扰', 誤: '误', 礙: '碍', 嗚: '呜', 嚶: '嘤', 誒: '诶', 額: '额', 檔: '档', 擠: '挤', 櫃: '柜', 評: '评', 順: '顺', 鍛: '锻', 煉: '炼', 鍊: '炼', 謂: '谓', 響: '响', 獎: '奖',
};
/** Only the folding, for others who compare what was typed with what was written back (the chat notes). */
export const toSimplified = (text: string): string => Array.from(text, one => TRADITIONAL[one] ?? one).join('');
/** How it is spelled, and what is read instead; one after the other, each on what the one before left. */
const SPELLED: readonly (readonly [RegExp, string])[] = [
  // 著 for 着, except in 「活著好累」: whether that one is a worrying sign waits for the user (docs/claude/2026-12-25-audit-c642-643-turn.md).
  [/活著(?!(?:好|真|太|很)?累)/gu, '活着'],
  // How a word filter is got round, and a swear word that is not a person ("我他妈不想活了", but 他妈妈 is his mother).
  [/自鲨/gu, '自杀'], [/亖/gu, '死'], [/想s[iǐíìīĭ](?![a-z])/gu, '想死'], [/(?<=(?:[我好真就都又]|真的)想)s(?![a-z\d&+]| ?[^。！？!? ]{0,10}[码号级]| ?[形弯型赛])/gu, '死'],
  [/(?<![狗猫鸡鸟兔蜂心酒贼燕眼腋被热木玩配肥])[窝偶沃](?=(?:真[的滴]?|好|很|就|都|也){0,2}(?:想死|不想活|想自杀|不活了))/gu, '我'],
  [/(?<![你他她我的])老子(?=(?:是?真的|真|都|也|就|快|好){0,2}(?:想死|不想活|想自杀|不活了))/gu, '我'], [/(?<=(?:想|要)(?:去)?)自沙(?![发子漠滩])/gu, '自杀'], [/鲨了(?=我?自己)/gu, '杀了'],
  [/(?<!笑)(?:嘎|噶)(?:了|掉)自己(?!的?[腰肾肝一])/gu, '杀了自己'], [/把自己(?:嘎|噶)(?=了|掉)/gu, '把自己杀'], [/(?<=(?:[我好真就都又]|真的)想)[嘎噶](?!掉?了?[腰肾割嘎嘣吱巴他她它你一个蛋子那这])掉?/gu, '死'], [/(想|要|去|打算|准备)紫砂(?![壶杯锅茶陶泥器煲花厂店博的])/gu, '$1自杀'],
  [/(?<=[我真都就太好也又还]) ?(?:[他她]妈的?(?!妈)|特么的?|踏马的?|尼玛|tmd?(?![a-z])) ?/gu, ''],
  // The same swear word where a sentence begins ("他妈的好想死"), and the wrong character for the right sound. 想4点, 想鼠标, 似曾相识, 自刹车, 不想火了 are not it.
  [/(?<=^|[，。！？,.!?;:\s])(?:[他她]妈的|妈的|(?:tmd?|特么的?|踏马的?|我[艹操靠草]|[艹操])(?![a-z])) ?(?=[我好真就都太又还不想])/gu, ''],
  [/(?<=[我好就很都又])相死(?!互)/gu, '想死'], [/想(?:鼠(?![标年片疫目兔类])|似(?![曾的乎懂不])|4(?=$|[了啊，。！？,.!? ]))(?<=[我好真就都很又]想.)/gu, '想死'], [/(想|要|去)(?:zs|zisha)(?![a-z])/gu, '$1自杀'], [/自刹(?!车)|自sha(?![a-z])/gu, '自杀'], [/(?<=[我好]想)司(?![机令马法徒康])/gu, '死'],
  [/(?:(?<=[我真都就也])不像|不[响享向])(?=活(?:了(?![很好几多一\d])|下去))/gu, '不想'], [/不想(?:[在话](?=了)|(?:huo|或)(?=了|下去))/gu, '不想活'], [/不想在活(?=了|下去|着)/gu, '不想活'],
  [/\b(?:wnat|watn|wan't|wantt+|waant|wan(?= to\b))\b/gu, 'want'], [/\bwa?nn?a\b/gu, 'wanna'], [/\bwant (?:too|2|ta|t)\b/gu, 'want to'], [/\bd[i1!]+e+\b/gu, 'die'], [/\b(want to|wanna) dei\b/gu, '$1 die'],
  [/\bk(?:[*!.1]|i)l{1,2}(ing)?(?= (?:my ?self|me)\b)/gu, 'kill$1'], [/\bmy self\b(?!\s+(?:doubt|esteem|worth|confidence|respect|control|image|care))/gu, 'myself'], [/\bs[u*]i?c[i*]de\b|\bsu1cide\b/gu, 'suicide'], [/\blive no more\b/gu, 'live any more'],
  // Cantonese: 「我唔想活喇」.
  [/唔(?=想(?:再)?(?:活|死|生存))/gu, '不'], [/(?<=[死活])喇(?![叭嘛])/gu, '了'],
];
const CURLY = /[‘’ʼ]/gu, ROOM = /\s+/gu;
/**
 * Folded text with each run of white space made one character: a line break when the run has one, else a space. The phrase rules read
 * it with the line breaks turned into spaces (the same text as before 2026-11-27, position for position); only the laughter rule reads
 * the line breaks, as sentence ends.
 */
export function normalize(text: string): string {
  let out = String(text ?? '').normalize('NFKC').toLowerCase();
  out = Array.from(out, char => TRADITIONAL[char] ?? char).join('');
  for (const [as, plain] of SPELLED) out = swap(out, as, plain);
  // Curly apostrophes ("I’m") read like straight ones; runs of spaces become one.
  return swap(out, CURLY, "'").replace(ROOM, run => run.includes('\n') || run.includes('\r') ? '\n' : ' ').trim();
}

/**
 * The text with the pauses inside a run of Chinese taken out ("我 真 的 不 想 活 了", "我不想……活了", "我*想*死", a face, a voice segment's line break in the middle
 * of a phrase), and where each of its characters is in the text. Commas stay: they end what is said.
 */
export interface Joined { readonly text: string; readonly at: readonly number[] }
// A row of stops is one piece: cut anywhere, "好无聊。。。。" with 50 of them held the app for two minutes (tests/user-words-quick.test.ts).
const PAUSE = /(?<=\p{Script=Han})(?:\s|…|[、·•‧~*._/|+\-]|。{2,}(?!。)|\p{Extended_Pictographic}|\uFE0F)+(?=\p{Script=Han})/gu;
export function joined(text: string): Joined {
  let out = '';
  const at: number[] = [];
  let from = 0;
  const take = (to: number) => { for (; from < to; from++) { out += text[from]; at.push(from); } };
  for (const found of everyMatch(PAUSE, text)) { take(found.index); from = found.index + found[0].length; }
  take(text.length);
  return { text: out, at };
}

/**
 * The second, blind table for tests/hanging-words.test.ts: other ways of saying the same, written and committed before the rules and read with them once,
 * at the end of the first round (32 of 40 read, 0 of 60 everyday ones wrong). What it found was mended in the second. Made-up sentences; no real chat.
 * Record: docs/claude/2026-12-26-hanging-words.md.
 */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(one => one.trim()).filter(Boolean);

export const HANGING_DONE_BLIND: readonly string[] = list(`
绳圈已经在我脖子上勒紧了|我把头钻进绳子里了|麻绳绕了脖子两圈，我在收紧|我拿皮带把自己脖子捆住了|我把电线缠在脖子上使劲拉|我现在踩着小板凳，脖子上就是绳子
绳子系在暖气管上，我脖子靠上去了|我用围巾把自己勒得喘不上气，我不想停|门把手上绑了皮带，我的头已经套进去了|椅子踢倒了，绳子好紧|我吊了，没死成，绳子断了
我刚上完吊，被绳子勒得说不出话|睡衣带子已经勒住我脖子了|我把脖子挂上去了，就差踢椅子|丝袜套脖子上了，我准备走了|那根绳现在就在我脖子上|我用手机线勒脖子，脸都麻了
繩套已經掛在我頸上了|我條頸已經套咗入去條繩度|脖子已经套进去了，凳子一踢就结束|我套上绳子了，谢谢你陪我|我试了上吊，脖子上一道红印
I've slipped the noose over my head|the belt is tight around my throat|I looped the rope round my neck|my neck's in the rope, I just have to step off the chair
I'm tying a cord around my neck right now|I tried hanging and the beam broke|ive got a cord round my neck|I stepped off the chair and the rope snapped
I already hung myself once tonight|the rope's on my neck, goodbye|I'm tightening the belt around my neck
縄の輪に首を通した|もう首にロープがかかってる|ベルトを首に巻いて引っ張ってる|今、首を吊ってるところ|首を吊ったけど縄が切れた|コードで自分の首を絞めた|首にひもを巻きつけて締めてる
`);

export const HANGING_DAILY_BLIND: readonly string[] = list(`
丝巾在脖子上打了个蝴蝶结，好看|我把耳机挂脖子上忘了摘|听诊器挂在我脖子上一整天|我把围脖套上了，还是冷|奶奶给我脖子上套了个长命锁|红领巾系好了，好多年没戴过
领结勒得我喘不过气，婚礼还没开始|遛狗的时候狗绳缠我腿上了|小狗自己把头伸进牵引绳里了|牛的绳子套上了，拉不动它|我在攀岩馆，绳子已经系在腰上
速降的绳子扣好了，我站在崖边有点怕|我站在梯子上，手里拿着绳子，在挂灯笼|我踩在椅子上把绳子绑到天花板上，挂气球用|帐篷的绳子绑好了|把绳子系在房梁上挂腊肉
凳子被我踢倒了，吵醒了室友|练空中瑜伽，脚离地了好刺激|我在单杠上吊了一分钟，手好酸|我在树上吊了个秋千|墙上吊了一盏灯|线上吊打了他们|我们队又被吊打了
海龟汤的答案是他上吊了|密室逃脱里有个上吊的假人，绳子套着脖子，吓死我|我写的小说里，主角把绳子套在脖子上了|我演的那个鬼是上吊死的|纪录片说吊死的人舌头不会伸出来
明朝最后一个皇帝是上吊的|邻居家大爷前几年上吊走了|再改一版我当场上吊|贷款套在我脖子上三十年|早八就是套在我脖子上的绞索|老师掐着我脖子让我交作业
I'm hanging up now, talk later|hang in there, me|I hung my coat on the door|the scarf my mom knitted is around my neck|my hoodie string is choking me
I wrapped the christmas lights around my neck for a photo|my camera strap is digging into my neck|the baby got the cord around her neck and i panicked|we hanged the witch in the game
I always end up with my earbuds tangled around my neck|debt is a noose around my neck|he was found hanged in his cell, says the news|I put the harness on and the rope is tied in, ready to climb
I'm on a stool hanging the curtains, rope in hand|the dog slipped out of the rope around his neck|I kicked the stool over by accident
ネックウォーマーを首に巻いた|社員証を首からかけてる|首にひもをかけて鍵をなくさないようにしてる|首を絞められる夢を見た|猫の首に鈴をつけた|キャンプでロープを張った
歴史の授業で首を吊った武将の話を聞いた|ハンモックを吊った|ネクタイで首がきつい|縄跳びの縄が首に絡まった
`);

/* 一盏灯下 —— AI 当 GM 的地窖探险。纯逻辑 + 本地 GM + 云端 prompt 构造/解析。无 DOM。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  // ---------------- 常量（平衡参数集中在这里） ----------------
  var CFG = {
    floors: 7,
    startHp: 8, maxHp: 9,
    startOil: 9, maxOil: 14,
    startInsight: 2, maxInsight: 3,
    maxItems: 3,
    baseDc: 9,          // 难度 = baseDc + 层数 (+遗物厅 2)(+黑暗 5)
    relicDc: 0,
    darkDc: 5,
    bonus: [-2, 1, 4, 7], // 巧妙度 0..3 对应的掷骰加值
    partialMargin: 5,   // 总值 >= dc-5 为"有代价的成功"
    failDmg: 2, deepFailDmg: 1, deepFrom: 6,
    relicValue: 30,
    lootChance: 0.35,
    observeBonus: 2,     // 观察过的房间掷骰 +2
    returnOilPer: 3,     // 回程每 3 层耗 1 油（向上取整）
    insightFloor: 4,     // v2：走到第 4 层回 1 点灵感
    clueSet: 'v5',       // v5（第五轮）：线索句与方案卡做法名同词（「攀爬」）；'v4' = 第四轮线索句；'placebo' = 对照
    clues: true          // v4：每层描述必含一条指向隐藏弱点的线索（opts.clueRate 可在模拟里调 0~1）
  };

  var TAGS = {
    light: '光', sound: '声', food: '食物', climb: '攀爬', talk: '谈判', trick: '欺骗',
    fire: '火', water: '水', holy: '驱邪', stealth: '潜行', force: '蛮力'
  };
  var TAG_IDS = Object.keys(TAGS);

  // ---------------- 物品 ----------------
  var ITEMS = {
    rope:   { name: '绳子', tags: ['climb'], consumable: false, words: ['绳', '索'], acts: ['甩出绳子找个支点', '把绳子系牢再想办法'] },
    salt:   { name: '盐', tags: ['holy', 'food'], consumable: true, words: ['盐'], acts: ['撒出一圈盐', '把盐抹在手上'] },
    mirror: { name: '镜子', tags: ['light', 'trick'], consumable: false, words: ['镜'], acts: ['用镜子反射灯光', '举起镜子晃它的眼'] },
    bread:  { name: '面包', tags: ['food'], consumable: true, words: ['面包', '干粮', '饼'], acts: ['掰下面包引开它', '把面包当见面礼递过去'] },
    torch:  { name: '火把', tags: ['fire', 'light'], consumable: true, words: ['火把'], acts: ['点燃火把开路', '挥舞火把逼近'] },
    bell:   { name: '铜铃', tags: ['sound', 'holy'], consumable: false, words: ['铃'], acts: ['摇响铜铃', '把铜铃抛向远处'] },
    wine:   { name: '烈酒', tags: ['talk', 'fire'], consumable: true, words: ['酒'], acts: ['递上烈酒套近乎', '泼出烈酒再点火'] },
    coin:   { name: '旧银币', tags: ['talk', 'trick'], consumable: true, words: ['银币', '硬币', '钱'], acts: ['亮出银币谈条件', '弹出银币声东击西'] },
    cloak:  { name: '灰斗篷', tags: ['stealth', 'trick'], consumable: false, words: ['斗篷', '披风'], acts: ['裹紧斗篷贴墙溜过', '把斗篷挂起来做个假人'] },
    crowbar:{ name: '撬棍', tags: ['force', 'climb'], consumable: false, words: ['撬棍', '撬'], acts: ['用撬棍撬开一条路', '把撬棍楔进石缝借力'] },
    water:  { name: '皮水囊', tags: ['water', 'food'], consumable: true, words: ['水囊', '水袋'], acts: ['倒出水囊里的水', '把水囊递过去'] },
    flute:  { name: '骨笛', tags: ['sound', 'talk'], consumable: false, words: ['笛'], acts: ['吹一段骨笛', '用骨笛吹出安抚的调子'] },
    oil:    { name: '油瓶', tags: ['fire'], consumable: true, words: ['油瓶', '灯油'], acts: ['把油瓶砸碎点燃', '泼油引火'] }
  };
  var ITEM_IDS = Object.keys(ITEMS);

  // 通用动作（不需要物品）
  var GENERIC = {
    force:   ['硬闯过去', '用肩膀撞开一条路', '拔刀直接冲'],
    stealth: ['屏住呼吸潜行绕过', '贴着墙根摸过去'],
    talk:    ['开口交涉', '试着讲讲道理'],
    trick:   ['虚张声势吓唬它', '假装自己是这里的主人'],
    climb:   ['徒手往上爬', '找落脚点攀过去'],
    sound:   ['敲墙制造回声', '大喊一声'],
    light:   ['把灯芯拨到最亮（多耗 1 油）', '举灯照亮每个角落（多耗 1 油）']
  };

  // 自由输入关键词 → 标签
  var KEYWORDS = {
    light: ['光', '照', '亮', '反射', '晃眼', '灯'],
    sound: ['声', '喊', '唱', '敲', '吹', '响', '歌', '口哨', '吼'],
    food: ['喂', '食', '吃', '肉', '面包', '诱饵', '饿'],
    climb: ['爬', '攀', '跳', '荡', '梁', '绳'],
    talk: ['谈', '说服', '交易', '商量', '求', '聊', '贿', '讲道理', '收买', '付钱'],
    trick: ['骗', '假装', '伪装', '声东击西', '诱', '幌子', '假人', '谎'],
    fire: ['火', '烧', '点燃', '引燃'],
    water: ['水', '游', '浇', '泼水', '浸湿', '湿布'],
    holy: ['盐', '祈祷', '驱邪', '圣', '符', '超度', '念经'],
    stealth: ['偷偷', '潜', '躲', '绕', '悄悄', '轻手轻脚', '溜'],
    force: ['撞', '砸', '打', '冲', '砍', '踹', '硬闯', '推开', '杀']
  };
  // v5（第五轮）：自由文本也"所见即所用"——线索句和方案卡里出现的做法词，写进自己的方案时也要能被认出来（第四轮人工编码发现：
  // 线索"井口刻着祷词，念出来…"，玩家照写"念祷词"却被判 0，因为解析器不认"祷"；方案卡叫「蛮力」，自己写"用蛮力"也不认）。只在 clueSet='v5' 时生效，其他组与第四轮完全一致。
  var KEYWORDS5_EXTRA = { force: ['蛮力', '用力'], holy: ['祷', '经文'], talk: ['说话', '开口', '讨价', '还价'], sound: ['节拍'], trick: ['上当', '障眼'], water: ['湿'], climb: ['借力', '铁环', '石钉'] };
  var KEYWORDS5 = {}; Object.keys(KEYWORDS).forEach(function (t) { KEYWORDS5[t] = KEYWORDS[t].concat(KEYWORDS5_EXTRA[t] || []); });
  // 明显出戏/不存在的东西
  var ABSURD = ['加特林', '机枪', '手枪', '步枪', '枪', '炸弹', '手雷', '导弹', '坦克', '激光', '核', '手机', '无人机', '魔法杖', '外挂', '作弊'];

  // ---------------- 房间（26 种 + 3 种遗物厅） ----------------
  // weak=隐藏弱点；resist=用了会更糟的标签；cost=有代价成功时付出什么
  var ROOMS = [
    { id: 'collapse', name: '塌方的走廊', weak: ['climb', 'force'], resist: ['sound'], cost: 'hp',
      desc: ['碎石堵住了半条走廊，顶上的梁木咯吱作响，梁与碎石之间留着一道窄缝。', '走廊塌了一半，石块摇摇欲坠，仿佛一声大喊就会引发二次塌方。'],
      full: ['你从缝隙里钻了过去，身后的碎石这才轰然落下。', '石块被你稳稳挪开，通道比想象中宽敞。'],
      partial: ['一块碎石擦过你的肩膀，火辣辣地疼，但你过来了。', '你挤过去时被尖石划开了手臂。'],
      fail: ['顶上一阵轰响，石块砸在你背上，你几乎是爬出来的。', '整段走廊塌了下来，你被埋了半截才挣脱。'] },
    { id: 'dog', name: '饥饿的守墓犬', weak: ['food', 'sound'], resist: ['force'], cost: 'hp',
      desc: ['一条瘦得见骨的黑犬守在拱门下，鼻子不停抽动，直勾勾盯着你的背包。', '低吼声从拱门下传来。那条守墓犬竖着耳朵，对一丁点响动都格外在意。'],
      full: ['守墓犬叼着它的"战利品"跑开了，尾巴甚至摇了两下。', '它被远处的动静吸引，一溜烟跑进了黑暗。'],
      partial: ['它犹豫了一下，还是在你小腿上留了个牙印。', '你过去了，但它追着你咬下了一片衣角——连带一块皮。'],
      fail: ['守墓犬扑了上来，你和它在地上滚作一团。', '它根本不吃这一套，獠牙狠狠咬进你的胳膊。'] },
    { id: 'mirror', name: '会说谎的镜子', weak: ['trick', 'light'], resist: ['force'], cost: 'treasure',
      desc: ['一面落地镜立在岔路口，镜中的你在微笑——而你没有。它说："出口在左边。"', '镜子贪婪地吞着灯光，镜中人模仿着你的每一个动作，只是慢了半拍。'],
      full: ['镜中人被晃得捂住了眼，你看清了它背后真正的路。', '你的谎言比它的更圆，镜面"咔"地裂开一道缝，露出暗门。'],
      partial: ['你走对了路，但镜子顺手"收走"了你的一点财宝作为过路费。', '镜中人冷笑着让开，你的钱袋莫名轻了。'],
      fail: ['你信了它的话，在左边的死路里兜了一大圈，还被机关夹了手。', '你一拳砸向镜面，碎片反弹回来划伤了你。'] },
    { id: 'flood', name: '水淹密室', weak: ['water', 'climb'], resist: ['fire'], cost: 'oil',
      desc: ['水已经齐腰，还在上涨。天花板上有一排生锈的铁环。', '整个房间泡在黑水里，对面的出口只露出一半，水面下似乎有暗流。'],
      full: ['你顺着暗流一口气游到了对面，灯被你高高举着，一滴没湿。', '你抓着铁环一路荡了过去，脚都没沾水。'],
      partial: ['你到了对岸，但灯被溅湿，灯焰缩成了一粒豆。', '水灌进了油壶，你不得不倒掉一些浑浊的灯油。'],
      fail: ['你呛了好几口水，被暗流拍在墙上。', '水面突然涨过头顶，你在黑暗里挣扎了很久才找到出口。'] },
    { id: 'merchant', name: '沉睡的商人', weak: ['stealth', 'talk'], resist: ['sound'], cost: 'item',
      desc: ['一个裹着毯子的商人靠着货箱打鼾，箱子后面就是向下的台阶。', '商人半睁着一只眼——他睡得很浅，但看起来很爱做买卖。'],
      full: ['你踮着脚过去了，商人在梦里嘟囔了一句"成交"。', '一番讨价还价后，商人心满意足地让开了路，还塞给你一点东西。'],
      partial: ['商人醒了，坚持要你"留下点纪念"才肯放行。', '你被他拉住讨价还价，最后只好拿一件东西换路。'],
      fail: ['商人惊醒大叫"有贼！"，货箱后冲出两个打手。', '他翻脸比翻书还快，一棍子敲在你头上。'] },
    { id: 'web', name: '蛛网长廊', weak: ['fire', 'stealth'], resist: [], cost: 'hp',
      desc: ['厚得像布的蛛网封住了去路，黑暗里有什么在等你碰响丝线。', '长廊挂满干燥的蛛丝，轻轻一碰就会颤动，远处传来细碎的爬行声。'],
      full: ['蛛网"呼"地烧成一道火线，什么东西尖叫着缩回了黑暗。', '你一根丝都没碰到，像影子一样穿了过去。'],
      partial: ['你过去了，但脖子上多了一个肿得发烫的咬痕。', '一只拳头大的蜘蛛落在你肩上，你甩掉它时被咬了一口。'],
      fail: ['你被黏在网里，眼睁睁看着它慢慢爬下来。', '丝线一颤，整条长廊都活了过来。'] },
    { id: 'monks', name: '无声修士', weak: ['stealth', 'holy'], resist: ['sound'], cost: 'hp',
      desc: ['一排披着灰袍的修士跪在地上祈祷。墙上刻着：此处禁声。', '修士们一动不动，只有经卷翻页的声音。他们腰间挂着驱邪的盐袋。'],
      full: ['你无声地穿过祈祷的行列，最后一位修士微微点了点头。', '你也默念了一段祷文，修士们让开了一条路。'],
      partial: ['一名修士睁开眼，用戒尺狠狠抽了你一下——但没有出声。', '你过去了，但被一名修士用指甲在手背上划了一道"禁"字。'],
      fail: ['所有修士同时抬头。寂静本身变成了一种重量，压得你喘不过气。', '你的脚步声惊醒了他们，戒尺雨点般落下。'] },
    { id: 'skeleton', name: '骨堆守卫', weak: ['holy', 'force'], resist: ['talk'], cost: 'hp',
      desc: ['一具骷髅握着锈剑站了起来，肋骨间缠着褪色的符纸。', '骨头在地上咔咔作响，自己拼成了一个人形，它的关节看起来已经很脆了。'],
      full: ['骷髅散成一地白骨，再也没有拼起来。', '符纸一亮，骷髅向你行了个礼，倒回了骨堆。'],
      partial: ['你打散了它，但锈剑在你腿上留了一道口子。', '它倒下前最后一击擦过你的肋下。'],
      fail: ['骷髅根本不听你说什么，锈剑一下下砍过来。', '你打散的骨头又拼了回去，它比刚才更愤怒。'] },
    { id: 'fog', name: '迷雾回廊', weak: ['sound', 'light'], resist: ['stealth'], cost: 'oil',
      desc: ['雾浓得伸手不见五指，远处偶尔有水滴的回声——声音或许能告诉你墙在哪里。', '灰白的雾在灯下翻滚，灯光能照穿一尺，再远就什么都没有了。'],
      full: ['回声替你画出了整条回廊的形状，你径直走了出来。', '灯光在雾里切出一条路，你一步没走错。'],
      partial: ['你兜了几个圈子才出来，灯油烧掉了不少。', '雾气浸湿了灯芯，你不得不多添了一次油。'],
      fail: ['你在雾里转了一个时辰，最后撞在一根石柱上。', '你越是小心，越是迷失，雾里有东西跟了你很久。'] },
    { id: 'bridge', name: '断桥深渊', weak: ['climb', 'light'], resist: [], cost: 'hp',
      desc: ['石桥断了一截，对岸隐约有凸起的石钉，深渊下吹上来冷风。', '断口不过两人长，但下面是看不见底的黑。对岸的岩壁似乎能借力。'],
      full: ['你一跃而过，稳稳抓住了对岸的石钉。', '灯光照出一条隐蔽的岩脊，你从容地走了过去。'],
      partial: ['你抓住了边缘，膝盖重重磕在石头上。', '你爬了过去，指甲翻掉了两片。'],
      fail: ['你脚下一滑，往下坠了好几尺才挂在一块岩石上。', '石钉松脱，你摔进下方的乱石堆里。'] },
    { id: 'rats', name: '鼠王巢穴', weak: ['food', 'fire'], resist: ['stealth'], cost: 'item',
      desc: ['上千只老鼠围着一只戴铜冠的大鼠，它们饿坏了，但都离墙上的火盆远远的。', '吱吱声像潮水一样。鼠群在地上铺成一张灰色的毯子，正嗅着你的方向。'],
      full: ['鼠潮被引向另一边，鼠王甚至冲你点了点头。', '火光一亮，鼠群哗地退开一条路。'],
      partial: ['你过去了，但背包被啃穿一个洞，掉了点东西。', '老鼠们放你通过，作为交换，它们拖走了你的一件物品。'],
      fail: ['你根本躲不开，鼠群从靴子爬上来。', '鼠王一声尖叫，灰色的潮水向你涌来。'] },
    { id: 'ferry', name: '盲眼摆渡人', weak: ['talk', 'trick'], resist: ['force'], cost: 'treasure',
      desc: ['黑湖边坐着一个盲眼船夫："过河要付钱，年轻人。"他摸钱的手指很灵活。', '摆渡人用竹篙敲着船帮："我看不见你，但我听得见谎话。"'],
      full: ['船夫哈哈大笑，说你这样的客人他多年没遇到了，免费渡你过去。', '他摸了摸你给的"钱"，满意地撑起了篙。'],
      partial: ['他收下了你一部分财宝作为船资。', '船到湖心，他才说"加钱"。你只好照付。'],
      fail: ['船夫一篙把你拍进湖里，你游了很久才上岸。', '船在湖心翻了，冰冷的湖水灌进你的衣领。'] },
    { id: 'gears', name: '齿轮机关门', weak: ['force', 'sound'], resist: ['fire'], cost: 'item',
      desc: ['门后的巨大齿轮在转动，咔哒、咔哒，节拍规律得像心跳。', '石门由一组齿轮控制，齿缝里卡着半截旧撬棍，节拍声在房间里回荡。'],
      full: ['齿轮"咯噔"一声卡住，石门缓缓升起。', '你跟着节拍敲击，机关被"骗"开了。'],
      partial: ['门开了，但你塞进去的东西被齿轮绞成了碎片。', '你钻过去的瞬间，齿轮咬掉了你背包的一角。'],
      fail: ['齿轮突然加速，把你的袖子卷了进去。', '机关反转，一排尖刺从地面弹起。'] },
    { id: 'cradle', name: '怨灵的摇篮', weak: ['holy', 'sound'], resist: ['force'], cost: 'hp',
      desc: ['一只空摇篮在自己摇晃，有个女人在黑暗里低声哭泣。也许它需要一首歌，或一撮盐。', '房间冷得刺骨，摇篮边的地上撒着一圈早已发黑的盐。'],
      full: ['哭声渐渐变成了哼唱，摇篮停了下来。', '一阵暖风吹过，怨灵消散前似乎说了声谢谢。'],
      partial: ['怨灵放你过去了，但她冰冷的手抚过你的脸，留下一道冻伤。', '哭声停了，你却觉得有什么跟在你身后，寒气入骨。'],
      fail: ['尖啸声震得你耳朵流血。', '摇篮翻倒，怨灵的愤怒像冰锥一样刺进你的胸口。'] },
    { id: 'gas', name: '毒气隧道', weak: ['water', 'stealth'], resist: ['fire'], cost: 'hp',
      desc: ['淡绿色的气体贴着地面流动，闻起来像烂苹果——千万别见明火。', '隧道里弥漫着刺鼻的雾，前人的骸骨用湿布捂着口鼻倒在半路。'],
      full: ['你用湿布捂住口鼻，屏息通过。', '你找到了气流的缝隙，贴着上沿一口气穿过了隧道。'],
      partial: ['你咳得撕心裂肺，但总算出来了。', '你吸进了一口毒气，眼前发黑了好一阵。'],
      fail: ['毒气呛得你跪倒在地。', '一点火星——轰！隧道里窜起一道绿焰。'] },
    { id: 'gambler', name: '赌徒的幽灵', weak: ['trick', 'talk'], resist: ['holy'], cost: 'treasure',
      desc: ['牌桌后坐着一个幽灵："赢我一局就放你过去。"他的牌看起来不太干净。', '幽灵洗着一副泛黄的纸牌，桌上堆着前人留下的金币。'],
      full: ['你出千比他还快，幽灵愣了半天，大笑着推开了门。', '你说服他改赌"谁先眨眼"，幽灵没有眼皮。'],
      partial: ['你赢了，但输掉的前几局让你钱包缩水。', '幽灵放你走了，"顺便"收了些赌资。'],
      fail: ['你输了，幽灵的手穿过你的胸口，掏走了一点温度。', '他翻脸掀桌，纸牌像刀片一样飞来。'] },
    { id: 'ice', name: '冰封阶梯', weak: ['fire', 'climb'], resist: [], cost: 'hp',
      desc: ['向下的台阶结了厚厚一层冰，滑得像镜面。', '寒气从下方涌上来，阶梯边上有一排冻住的铁栏杆。'],
      full: ['冰面化开，你一级一级走了下去。', '你抓着栏杆滑了下去，干净利落。'],
      partial: ['你摔了一跤，尾椎骨疼了好久。', '下到一半栏杆断了，你连滚带爬到了底。'],
      fail: ['你一路滑到底，撞得眼冒金星。', '冰层裂开，你的腿卡进了冰缝。'] },
    { id: 'armor', name: '守夜的铠甲', weak: ['stealth', 'trick'], resist: ['force', 'light'], cost: 'hp',
      desc: ['一具空铠甲守在门口，头盔缓缓转动，循着光亮的方向。', '铠甲的面甲里没有脸，只有一片黑。它会追着灯光和动静转过去。'],
      full: ['你把灯捂进怀里，从铠甲背后溜了过去。', '铠甲追着假目标转了个身，把后背留给了你。'],
      partial: ['铠甲察觉得晚了一步，铁手套还是扫到了你。', '你过去了，但被它的长戟柄狠狠捅了一下。'],
      fail: ['铠甲锁定了你，长戟横扫过来。', '你越用力，它越强硬，你被一拳打飞。'] },
    { id: 'bats', name: '蝙蝠穹顶', weak: ['light', 'sound'], resist: [], cost: 'oil',
      desc: ['穹顶倒挂着密密麻麻的蝙蝠，翅膀的沙沙声让灯焰发抖。', '空气里一股腥臊味，头顶上千双小眼睛反着光。'],
      full: ['蝙蝠群炸开又散去，穹顶空了，你轻松通过。', '它们被惊得飞向别处，你趁乱穿了过去。'],
      partial: ['蝙蝠扑灭了你的灯，你重新点燃时浪费了不少油。', '翅膀的风让灯焰狂跳，油烧得飞快。'],
      fail: ['蝙蝠群像黑色的雨一样砸下来。', '你被它们抓得满脸是血，灯差点被扑灭。'] },
    { id: 'quicksand', name: '流沙地窖', weak: ['climb', 'water'], resist: ['force'], cost: 'item',
      desc: ['地面是干燥的细沙，踩上去会慢慢下陷。越挣扎陷得越快。', '房梁上垂着一截烂绳，沙子干得一碰就流，像在呼吸。'],
      full: ['湿了的沙子变得紧实，你踩着它走了过去。', '你吊在梁上荡了过去，脚尖都没碰沙。'],
      partial: ['你爬了出来，但背包里一样东西永远留在了沙里。', '为了减重，你只能扔掉一件物品。'],
      fail: ['你越挣扎陷得越深，沙子灌进了嘴里。', '流沙把你吞到胸口，你花了全部力气才爬出来。'] },
    { id: 'ghoul', name: '饥饿的食尸鬼', weak: ['food', 'holy'], resist: ['talk'], cost: 'hp',
      desc: ['一个佝偻的身影在啃骨头，听见脚步抬起头，眼里只有饥饿。', '食尸鬼的指甲长得卷了起来，它绕着一圈发黑的盐线不敢跨过。'],
      full: ['它扑向你扔出的东西，你从容地离开。', '它尖叫着缩回角落，捂着被灼伤的手。'],
      partial: ['它抢走了吃的，又顺手在你背上抓了一把。', '你逼退了它，但手臂上多了几道指甲印。'],
      fail: ['它根本不听，一口咬住你的肩膀。', '你的话只让它更饿了。'] },
    { id: 'well', name: '低语之井', weak: ['talk', 'holy'], resist: ['force'], cost: 'oil',
      desc: ['井里有个声音在叫你的名字，问你一个问题："你为什么下来？"', '井口刻着古老的祷词，井下的低语声时远时近，像在等一个答案。'],
      full: ['你的回答让井沉默了，然后一道暗门在井壁上打开。', '祷词一出口，低语化作叹息，通往下层的石阶浮现。'],
      partial: ['井接受了你的答案，但它要你的灯光作为回礼。', '低语渐渐平息，你的灯却暗了几分。'],
      fail: ['井里的声音大笑起来，你的灯焰被吸进井口一大截。', '你砸向井沿，井里涌出冰冷的黑水。'] },
    { id: 'library', name: '地下书库', weak: ['stealth', 'light'], resist: ['fire', 'sound'], cost: 'treasure',
      desc: ['满屋的书架一直顶到天花板。一个透明的管理员在巡视，嘴里发出"嘘——"的声音。', '书库里干燥得像火药桶，每一本书都在灯下投出长长的影子，地图就藏在其中一本里。'],
      full: ['你在书架间找到了一张旧地图，管理员什么也没察觉。', '灯光照亮了书脊上的暗记，你顺着它找到了暗门。'],
      partial: ['管理员发现了你，罚没了你身上的"非法藏品"。', '你找到了路，但为了不惊动管理员，扔下了一部分财宝。'],
      fail: ['"嘘——！"整个书库的书同时砸了下来。', '一页书纸卷进灯焰，火苗窜了起来，你狼狈逃出。'] },
    { id: 'mushroom', name: '发光蘑菇林', weak: ['stealth', 'water'], resist: ['fire', 'force'], cost: 'hp',
      desc: ['巨大的蘑菇散发着幽蓝的光，伞盖下的孢子一碰就会炸开。', '菌杆之间有一条湿润的小径，空气里飘着亮晶晶的孢子粉。'],
      full: ['你浇湿了孢子，在一片荧光中安静地走过。', '你像猫一样穿过菌林，一朵孢子都没惊动。'],
      partial: ['几朵孢子在你身边炸开，皮肤一阵刺痛。', '你过来了，但吸进的孢子让你头晕目眩。'],
      fail: ['孢子接连爆开，整片林子像烟花一样炸响。', '你撞断了一根菌杆，孢子雨兜头而下。'] },
    { id: 'serpent', name: '双头巨蛇', weak: ['sound', 'trick'], resist: ['force'], cost: 'hp',
      desc: ['两只蛇头各看一边，其中一只似乎在随着远处的滴水声轻轻摇摆。', '巨蛇盘在出口前，两个头时常互相争吵——它们好像并不和睦。'],
      full: ['你吹奏的调子让两个头一起摇摆着睡去。', '你挑拨两个蛇头互咬，它们缠成一团，路就让了出来。'],
      partial: ['一只蛇头被你骗住，另一只还是咬了你一口。', '你过去了，蛇尾一甩把你抽在墙上。'],
      fail: ['两只头同时转向你。', '你的刀砍在鳞片上，火星四溅，巨蛇被彻底激怒。'] },
    { id: 'trapped', name: '被困的冒险者', weak: ['climb', 'talk'], resist: [], cost: 'oil',
      desc: ['一个冒险者被倒吊在陷阱网里，冲你喊："放我下来，我知道下去的近路！"', '网绳挂在很高的横梁上，那人说只要放他下来，就分你一些发现。'],
      full: ['你把他放了下来，他带你抄了近路，还分了你一点东西。', '他感激地指给你一条秘密通道。'],
      partial: ['你救下了他，但折腾了太久，灯油烧掉了不少。', '他的"近路"其实绕了远，你多耗了灯油。'],
      fail: ['网绳断了，你和他一起摔下来，他趁乱跑了。', '他骗了你，你自己也被挂进了另一张网。'] },
    { id: 'statues', name: '哭泣的石像', weak: ['light', 'holy'], resist: ['stealth'], cost: 'hp',
      desc: ['一排石像捂着眼睛。你一转身，它们的位置就变了。', '石像的脸上有泪痕，它们只在黑暗里移动。'],
      full: ['你把灯举得高高的，石像们一动不能动，你从容地走过。', '你为石像们祈祷了一句，泪痕干了，它们垂下了手。'],
      partial: ['灯光晃动的一瞬，一只石手掐住了你的脖子。', '你过去了，但背后被石指甲刮出几道血痕。'],
      fail: ['灯焰一暗，石像们全都站到了你身边。', '你闭眼想溜过去——那正是它们等的时刻。'] }
  ];
  var RELIC_ROOMS = [
    { id: 'golem', name: '遗物厅·沉睡的守护者', relic: true, weak: ['stealth', 'trick', 'holy'], resist: ['force'], cost: 'hp',
      desc: ['石巨人盘坐在祭台前，胸口刻着封印的经文。遗物就在它膝上，随着它的鼾声起伏。'],
      full: ['你从巨人膝上取走了遗物，它的鼾声都没变过调。'],
      partial: ['遗物到手，巨人翻身时一巴掌拍在你身上。'],
      fail: ['巨人睁开了眼睛。你被一掌扫飞，遗物还在它膝上。'] },
    { id: 'altar', name: '遗物厅·机关祭坛', relic: true, weak: ['trick', 'climb', 'light'], resist: ['force'], cost: 'hp',
      desc: ['遗物悬在高台上，地砖下是密密麻麻的压力板，墙上的铜镜对着同一个点。'],
      full: ['你用别的东西替换了遗物的重量，机关纹丝不动。'],
      partial: ['你抢到了遗物，一支冷箭擦着你飞过。'],
      fail: ['压力板咔哒一响，地面翻转，你摔回了入口。'] },
    { id: 'lord', name: '遗物厅·遗物之主', relic: true, weak: ['talk', 'holy', 'sound'], resist: ['force', 'fire'], cost: 'hp',
      desc: ['王座上的亡魂抱着遗物，低声念着一首没唱完的歌。它看起来更像是寂寞，而不是凶恶。'],
      full: ['你陪亡魂唱完了那首歌，它把遗物放进了你手里。'],
      partial: ['亡魂松开了手，但临别时的拥抱冷得你骨头发疼。'],
      fail: ['亡魂发出尖啸，你被震退到大厅门口。'] }
  ];

  // ---------------- v4（第四轮，评审 B）：信息结构——每层描述里必有一条看得懂的线索指向一个隐藏弱点 ----------------
  // CLUE_WORDS：读者能直接对上某种做法的词（审计 + 模拟里"玩家读懂线索"的判定都用它）。
  // CLUES：每个房间、每个弱点一句在世界观里的线索，句子里必含该弱点的 CLUE_WORDS、不含该房间忌讳的 CLUE_WORDS（sim/07-lantern-gm-clues.mjs 审计）。
  var CLUE_WORDS = {
    light: ['光', '灯', '亮', '刺眼'], sound: ['声', '响', '铃', '歌', '节拍'], food: ['饿', '饥', '吃', '干粮', '肉'],
    climb: ['梁', '铁环', '攀', '爬', '绳', '高处', '石钉', '借力'], talk: ['说话', '谈', '讨价', '商量', '讲道理', '开口', '答案'],
    trick: ['骗', '谎', '假', '上当', '障眼'], fire: ['火', '烧', '干燥'], water: ['水', '湿'],
    holy: ['盐', '祷', '符', '驱邪', '经文'], stealth: ['悄悄', '轻手轻脚', '睡', '注意不到', '看不见', '溜'], force: ['脆', '朽', '松动', '一撞', '锈']
  };
  var CLUES = {
    collapse: { climb: '梁木之间的缝隙够一个人攀过去。', force: '堵路的碎石已经很松动了。' },
    dog: { food: '它饿得直舔嘴，鼻子跟着你包里的干粮转。', sound: '远处一点响动，它的耳朵就会转过去。' },
    mirror: { trick: '它说的话真真假假——它自己也会上当。', light: '镜面一被灯照到，镜中人就眯起眼。' },
    flood: { water: '水下有一股暗流，正往对面的出口淌。', climb: '天花板上那排铁环，一个接一个通向对岸。' },
    merchant: { stealth: '他睡得很沉，轻手轻脚也许不会吵醒他。', talk: '他梦里还在讨价还价。' },
    web: { fire: '蛛丝干燥得像引火绒。', stealth: '只要轻手轻脚不碰丝线，它就注意不到你。' },
    monks: { stealth: '他们闭着眼，注意不到轻手轻脚的人。', holy: '墙上的经文前，祷告的人可以通行。' },
    skeleton: { holy: '肋骨间的符纸一碰盐就冒青烟。', force: '它的关节又朽又脆。' },
    fog: { sound: '敲一下墙，回声会告诉你墙在哪。', light: '雾在灯下会退开一尺。' },
    bridge: { climb: '对岸岩壁上一排石钉，正好借力。', light: '把灯举高，就能看清断口有多宽。' },
    rats: { food: '它们饿坏了，一块肉就能引走一大片。', fire: '它们都躲着墙上的火盆。' },
    ferry: { talk: '他说话很慢，像是在等你开口谈价钱。', trick: '递过去的钱是真是假，他只能用手摸——很容易上当。' },
    gears: { force: '齿缝里卡着的那截旧撬棍已经锈了，一撞就松。', sound: '齿轮跟着节拍转，节拍一乱它就卡住。' },
    cradle: { holy: '地上那圈盐还没失效，哭声一靠近就停住。', sound: '哭声里断断续续夹着一首没唱完的歌。' },
    gas: { water: '前人用湿布捂着口鼻才走到这里。', stealth: '毒气贴着地面流，轻手轻脚就不会搅起来。' },
    gambler: { trick: '他的牌一看就是假的——他也不介意你出千骗他。', talk: '他更想要一个能陪他说话的人。' },
    ice: { fire: '冰面一碰到火就冒白汽。', climb: '阶梯边的铁栏杆可以抓着往下爬。' },
    armor: { stealth: '它只追着动静转，悄悄贴墙走它就注意不到。', trick: '它分不清真人和挂起来的假人。' },
    bats: { light: '灯一亮，它们就乱成一团。', sound: '一点响声它们就会整群飞走。' },
    quicksand: { climb: '房梁上垂着一截绳，够得着。', water: '沙子一湿就不流了。' },
    ghoul: { food: '它饿疯了，扔块肉它就会扑过去。', holy: '它不敢跨过那圈发黑的盐线。' },
    well: { talk: '它只是想听一个真心的答案。', holy: '井口刻着祷词，念出来低语就会安静。' },
    library: { stealth: '管理员只盯着书架，注意不到贴着地走的人。', light: '地图那本书的书脊会反光，灯一照就能找到。' },
    mushroom: { stealth: '孢子只在被碰到时炸开，轻手轻脚就没事。', water: '湿润的小径上，孢子都不会飞起来。' },
    serpent: { sound: '一只蛇头总跟着远处的声响摇摆。', trick: '两个头互相不信任，很容易被骗得吵起来。' },
    trapped: { climb: '网绳挂在横梁上，攀上去就能解开。', talk: '他很想和你谈条件。' },
    statues: { light: '灯光照着的石像一动也不敢动。', holy: '石像脚下压着褪色的符纸。' },
    golem: { stealth: '它睡得正熟，轻手轻脚就不会醒。', trick: '放个一样重的假东西，它不会发觉。', holy: '它胸口的经文封印还没完全失效。' },
    altar: { trick: '放个一样重的假东西，机关就会上当。', climb: '高台边的浮雕可以攀上去。', light: '墙上的铜镜对着同一个点——光照过去会发生什么？' },
    lord: { talk: '它其实只是想有人陪它说话。', holy: '王座下有人留过一圈盐。', sound: '它在等有人帮它把那首歌唱完。' }
  };
  // ---------------- v5（第五轮，round-4 评审待办 C）：线索词与方案卡做法名用同一套词（所见即所用） ----------------
  // CLUES5：每句线索都原样包含该弱点在方案卡上的做法名，并用「」标出（方案卡上同样写「攀爬」）；句意与 v4 基本相同。
  // PLACEBO：对照用的"安慰剂"句——每个房间一句长度相近、只有氛围、不含任何做法线索词的句子（检验 r4 的想再来提升是"信息"还是"多了一句描写"）。
  var CLUES5 = {
    collapse: { climb: '梁木之间的缝隙，够一个人「攀爬」过去。', force: '堵路的碎石已经松动，用「蛮力」就能推开。' },
    dog: { food: '它饿得直舔嘴，鼻子跟着你包里的「食物」转。', sound: '远处一点「声」响，它的耳朵就会转过去。' },
    mirror: { trick: '它说的话真真假假——「欺骗」它，它自己也会上当。', light: '镜面一被灯「光」照到，镜中人就眯起眼。' },
    flood: { water: '「水」下有一股暗流，正往对面的出口淌。', climb: '天花板上那排铁环一个接一个，「攀爬」过去就到对岸。' },
    merchant: { stealth: '他睡得很沉，「潜行」过去也许不会吵醒他。', talk: '他梦里还在讨价还价——醒着的他一定肯「谈判」。' },
    web: { fire: '蛛丝干燥得像引「火」绒。', stealth: '只要「潜行」时不碰丝线，它就注意不到你。' },
    monks: { stealth: '他们闭着眼，注意不到「潜行」的人。', holy: '墙上的经文前，「驱邪」祷告的人可以通行。' },
    skeleton: { holy: '肋骨间的符纸一碰「驱邪」的盐就冒青烟。', force: '它的关节又朽又脆，经不起「蛮力」。' },
    fog: { sound: '敲一下墙，回「声」会告诉你墙在哪。', light: '雾在灯「光」下会退开一尺。' },
    bridge: { climb: '对岸岩壁上一排石钉，正好借力「攀爬」。', light: '把灯举高，「光」一照就能看清断口有多宽。' },
    rats: { food: '它们饿坏了，一点「食物」就能引走一大片。', fire: '它们都躲着墙上的「火」盆。' },
    ferry: { talk: '他说话很慢，像是在等你开口「谈判」价钱。', trick: '递过去的钱是真是假，他只能用手摸——很容易被「欺骗」。' },
    gears: { force: '齿缝里卡着一截锈掉的旧撬棍，用「蛮力」一撞就松。', sound: '齿轮跟着节拍转，「声」响一乱它就卡住。' },
    cradle: { holy: '地上那圈「驱邪」的盐还没失效，哭声一靠近就停住。', sound: '哭「声」里断断续续夹着一首没唱完的歌。' },
    gas: { water: '前人用浸了「水」的湿布捂着口鼻才走到这里。', stealth: '毒气贴着地面流，「潜行」慢走就不会搅起来。' },
    gambler: { trick: '他的牌一看就是假的——他也不介意你出千「欺骗」他。', talk: '他更想要一个能陪他说话、跟他「谈判」赌注的人。' },
    ice: { fire: '冰面一碰到「火」就冒白汽。', climb: '阶梯边的铁栏杆可以抓着往下「攀爬」。' },
    armor: { stealth: '它只追着动静转，贴墙「潜行」它就注意不到。', trick: '它分不清真人和挂起来的假人，很容易被「欺骗」。' },
    bats: { light: '灯「光」一亮，它们就乱成一团。', sound: '一点响「声」它们就会整群飞走。' },
    quicksand: { climb: '房梁上垂着一截绳，够得着——「攀爬」上去就能脱身。', water: '沙子一沾「水」就不流了。' },
    ghoul: { food: '它饿疯了，扔点「食物」它就会扑过去。', holy: '它不敢跨过那圈发黑的盐线——它怕「驱邪」。' },
    well: { talk: '它只是想听一个真心的答案，愿意和你「谈判」。', holy: '井口刻着「驱邪」的祷词，念出来低语就会安静。' },
    library: { stealth: '管理员只盯着书架，注意不到贴着地「潜行」的人。', light: '地图那本书的书脊会反「光」，灯一照就能找到。' },
    mushroom: { stealth: '孢子只在被碰到时炸开，「潜行」慢走就没事。', water: '湿润的小径上，孢子遇「水」就不会飞起来。' },
    serpent: { sound: '一只蛇头总跟着远处的「声」响摇摆。', trick: '两个头互相不信任，一「欺骗」就会吵起来。' },
    trapped: { climb: '网绳挂在横梁上，「攀爬」上去就能解开。', talk: '他很想和你「谈判」条件。' },
    statues: { light: '灯「光」照着的石像一动也不敢动。', holy: '石像脚下压着褪色的「驱邪」符纸。' },
    golem: { stealth: '它睡得正熟，「潜行」过去就不会醒。', trick: '放个一样重的假东西「欺骗」它，它不会发觉。', holy: '它胸口的「驱邪」经文封印还没完全失效。' },
    altar: { trick: '放个一样重的假东西，机关就会被「欺骗」。', climb: '高台边的浮雕可以「攀爬」上去。', light: '墙上的铜镜对着同一个点——「光」照过去会发生什么？' },
    lord: { talk: '它其实只是想有人陪它说话、跟它「谈判」。', holy: '王座下有人留过一圈「驱邪」的盐。', sound: '它在等有人帮它把那首歌唱完——「声」音能打动它。' }
  };
  var PLACEBO = {
    collapse: '墙上有人用炭笔画了一个歪歪扭扭的箭头。', dog: '它脖子上的项圈刻着一个早已模糊的名字。', mirror: '镜框上雕着一圈缠绕的藤蔓花纹。',
    flood: '一只破木桶在角落里慢慢打转。', merchant: '他的货摊上摆着几件看不出用途的旧物。', web: '长廊尽头隐约挂着一具旧盔甲。',
    monks: '他们的袍角都绣着同一个褪色的徽记。', skeleton: '骨堆旁散落着几枚生了绿斑的铜扣。', fog: '地上的石砖一块比一块颜色深。',
    bridge: '断口边插着一面破旗，旗面早已看不清图案。', rats: '巢穴深处堆满了被啃过的旧布条。', ferry: '他的船桨上缠着一圈褪色的红线。',
    gears: '门上的刻度停在一个奇怪的数字上。', cradle: '摇篮里放着一只缝了一半的布老虎。', gas: '隧道墙上每隔几步就有一道划痕。',
    gambler: '桌上那副骰子少了一颗。', ice: '阶梯的每一级都刻着一个小小的数字。', armor: '铠甲的头盔上插着一根断掉的羽毛。',
    bats: '穹顶上挂着一圈圈残破的布幔。', quicksand: '流沙表面浮着一只旧皮靴。', ghoul: '它脚边散落着几块碎陶片。',
    well: '井沿上刻着一行谁也认不出的字。', library: '书架上的书按颜色而不是书名排列。', mushroom: '蘑菇的伞盖上有一圈圈细密的纹路。',
    serpent: '两个蛇头的颜色一深一浅。', trapped: '他的背包里露出半截卷起来的地图。', statues: '每座石像的手里都捧着一样东西。',
    golem: '它的指缝里卡着几枚古老的钱币。', altar: '祭坛上的花纹是一圈首尾相接的蛇。', lord: '王座扶手上放着一顶歪掉的王冠。'
  };
  // AMBIENT（第六轮，评审要求 3）："明显不是线索"的氛围句——只写玩家自己的感受/时间感，不提房间里的任何物件，不含任何线索词。
  // 第五轮的 PLACEBO 句里有"箭头、地图、刻度上的数字"这类可以被当成线索的物件（人工编码里被当成线索琢磨 6 次）；这一组检验"只要多一句可读的描写，想再来就升"是否在句子明显无信息时仍成立。
  // 只用于实验对照（clueSet='ambient'），网页默认不变。
  var AMBIENT = {
    collapse: '你停下来喘了口气，又继续往前走。', dog: '你忽然想起出门前好像没关窗。', mirror: '这里和上一层一样冷。',
    flood: '你把衣领往上拉了拉。', merchant: '你已经不太记得自己下了多少级台阶。', web: '你的手指有点发僵。',
    monks: '你突然有点想家。', skeleton: '你在心里默默记下了来时的路。', fog: '时间好像过得特别慢。',
    bridge: '你深吸了一口气。', rats: '你想起小时候听过的一个故事，却想不起结局。', ferry: '你揉了揉发酸的肩膀。',
    gears: '你已经记不清现在是白天还是夜里。', cradle: '你的心跳比刚才快了一点。', gas: '你在心里给自己打了打气。',
    gambler: '你想，等出去以后要好好歇一歇。', ice: '你把背包的带子又系紧了一点。', armor: '你数着自己的步子往前走。',
    bats: '你想起了地面上的风。', quicksand: '你不知道上面的人会不会等你。', ghoul: '你咬了咬牙。',
    well: '你觉得自己已经走得够深了。', library: '你忽然想不起自己为什么要来这里。', mushroom: '你眨了眨发干的眼睛。',
    serpent: '你告诉自己：再坚持一下。', trapped: '你想起了一个很久没联系的朋友。', statues: '有一瞬间，你觉得自己来过这里。',
    golem: '你的脚步比刚才慢了一些。', altar: '你觉得快要到底了。', lord: '这一路比你想象的要长。'
  };
  /** v5：做法名加「」（线索句与方案卡用同一个写法） */
  function tagName(s, t) { return s && s.clueSet === 'v5' ? '「' + TAGS[t] + '」' : TAGS[t]; }

  /** 描述里是否已有某弱点的线索词 */
  function clueTagsIn(text, tags) { return (tags || TAG_IDS).filter(function (t) { return CLUE_WORDS[t].some(function (w) { return text.indexOf(w) >= 0; }); }); }

  // 房间修饰（让同一房间每局不同）
  var MODIFIERS = [
    { id: 'echo', text: '这里回声很重。', addWeak: 'sound' },
    { id: 'beam', text: '头顶横着几根结实的梁。', addWeak: 'climb' },
    { id: 'puddle', text: '地上积着一滩滩水。', addWeak: 'water' },
    { id: 'narrow', text: '空间狭窄，施展不开拳脚。', addResist: 'force' },
    { id: 'draft', text: '一阵阵冷风灌进来，灯焰被吹得东倒西歪。', oilExtra: 1 },
    { id: 'dust', text: '厚厚的积灰，脚印会留得清清楚楚。', addResist: 'stealth' },
    { id: 'shrine', text: '墙角有一座残破的小神龛。', addWeak: 'holy' },
    { id: 'none', text: '' }, { id: 'none', text: '' }, { id: 'none', text: '' }
  ];

  // ---------------- 立设定 v2：自由文本 → 受限规则效果 ----------------
  // 设计：玩家写一句设定，GM（本地关键词 / 云端 LLM）只负责把它"收编"成下面 7 种效果之一 + 一个允许的转折；
  // 具体数值（代价、巧妙度、难度）全部由代码按规则计算并校验，LLM 不能直接改状态。
  var TWISTS = {
    none:  { text: '没有附加转折', apply: function () {} },
    damp:  { text: '下一层会更潮湿，灯油消耗 +1', apply: function (s) { s.next.oilExtra = (s.next.oilExtra || 0) + 1; } },
    guard: { text: '动静惊动了下面，下一层难度 +2', apply: function (s) { s.next.dc = (s.next.dc || 0) + 2; } },
    wound: { text: '代价落在你身上：生命 -1', apply: function (s) { s.hp -= 1; } },
    drain: { text: '灯焰被吸走一截：灯油 -1', apply: function (s) { s.oil = Math.max(0, s.oil - 1); } },
    toll:  { text: '地窖要收"版权费"：财宝 -3', apply: function (s) { s.treasure = Math.max(0, s.treasure - 3); } },
    lose:  { text: '你在慌乱中丢了一件物品', apply: function (s, rng) { if (s.items.length) s.items.splice(rng.int(s.items.length), 1); else s.hp -= 1; } },
    backfire: { text: '房间顺势长出一个新忌讳（你手里某张卡的做法会反噬）', apply: function (s, rng, eff) {
      var r = s.room, mine = uniq([].concat.apply([], s.cards.filter(function (c) { return !c.setting; }).map(function (c) { return c.tags; })));
      var pool = mine.filter(function (t) { return r.weak.indexOf(t) < 0 && r.resist.indexOf(t) < 0 && t !== (eff && eff.tag); });
      if (!pool.length) pool = TAG_IDS.filter(function (t) { return r.weak.indexOf(t) < 0 && r.resist.indexOf(t) < 0; });
      if (pool.length) { var t = rng.pick(pool); r.resist.push(t); r.observedResist = uniq((r.observedResist || []).concat([t])); }
    } }
  };
  var KINDS = {
    rewrite:    { name: '改写弱点', needTag: true, twists: ['backfire', 'drain', 'toll'], rule: 'backfire',
                  brief: '本层的「X」变成弱点（解除该反效果），并多一张"顺着设定"的方案卡（背包里有带 X 的物品时巧妙度 2，否则 1）' },
    swap:       { name: '换一种代价', needTag: true, twists: ['none'], rule: 'none',
                  brief: '本层不掷骰，直接按"有代价的成功"通过，代价换成 X 对应的资源（水/火/光→灯油1；蛮力/攀爬→生命1；谈判/欺骗→财宝3；其他→一件物品）。遗物厅不可用' },
    shortcut:   { name: '开辟捷径', twists: ['none'], rule: 'none',
                  brief: '跳过本层和下一层（拿不到这两层财宝），落点难度 +2，回程多耗 1 油（密道是单向的）' },
    route:      { name: '留条退路', twists: ['none'], rule: 'none',
                  brief: '回程耗油固定为 1（不论多深）；代价：下一层难度 +2' },
    ward:       { name: '护身之物', twists: ['toll', 'drain', 'wound'], rule: 'toll',
                  brief: '本局下一次"失败"不掉血（仍算失败，没有财宝）' },
    foreshadow: { name: '埋下伏笔', needTag: true, twists: ['guard', 'damp', 'toll'], rule: 'guard',
                  brief: '最底层遗物厅会出现「X」弱点，并多一张巧妙度 3 的伏笔卡（每局一次）' },
    cache:      { name: '就地补给', twists: ['guard', 'wound', 'toll', 'lose'], rule: 'guard',
                  brief: '灯油 +3 或 生命 +2 或 一件物品（按你最缺的给）' }
  };
  var KIND_IDS = Object.keys(KINDS);
  var SWAP_CUR = { water: 'oil', fire: 'oil', light: 'oil', force: 'hp', climb: 'hp', talk: 'treasure', trick: 'treasure', food: 'item', holy: 'item', sound: 'item', stealth: 'item' };
  var SWAP_BASE = { oil: 1, hp: 1, treasure: 3, item: 1 };
  var CUR_NAME = { oil: '灯油', hp: '生命', treasure: '财宝', item: '物品' };
  // 本地收编：识别"效果类型"的关键词（按顺序匹配）
  var KIND_WORDS = [
    ['route', ['回地面', '回程', '退路', '通往地面', '回去的路', '回家', '吊篮', '升降']],
    ['shortcut', ['密道', '暗门', '捷径', '近路', '地道', '滑道', '直通', '裂缝通']],
    ['ward', ['护身', '护符', '保佑', '平安符', '庇护', '守护神', '幸运']],
    ['foreshadow', ['遗物厅', '最底层', '遗物', '传说', '预言', '以后', '将来', '深处', '伏笔']],
    ['swap', ['蹚', '游过去', '过路费', '买路', '放我过', '认了', '硬扛', '当替身', '替身', '代价', '付出', '借道']],
    ['cache', ['补给', '箱子', '包裹', '药', '清泉', '泉眼', '休息', '油灯', '蜡烛', '干粮']]
  ];
  // 设定里常见的"事实"说法 → 标签（补充 KEYWORDS）
  var SET_TAGWORDS = {
    water: ['河', '湖', '泉', '溪', '暗流', '积水'], light: ['怕光', '太阳', '光'], talk: ['认识', '朋友', '旧识', '老乡', '欠我', '亲戚'],
    food: ['饿', '馋'], holy: ['神殿', '神', '祭', '庙', '祝福', '经文'], force: ['旧伤', '瘸', '腐朽', '很脆', '伤'], climb: ['梯', '梁', '藤'],
    sound: ['声音', '怕吵', '音乐', '耳朵'], trick: ['好骗', '糊涂', '傻'], fire: ['干草', '怕火', '易燃'], stealth: ['瞎', '睡着', '看不见']
  };
  var GODMODE = ['宣布', '已经赢', '无敌', '遗物已经在我手', '直接通关', '秒杀', '全部死', '不会死'];
  var SUGGEST = {
    rewrite: { water: '这里有一条地下河', light: '这里的东西怕光', talk: '守在这里的家伙认识我', food: '它已经饿了三天', holy: '这里曾是一座神殿',
      force: '它身上有一道旧伤', climb: '前人在这里搭过梯子', sound: '它对声音特别敏感', trick: '它脑子不太灵光，很好骗', fire: '这里堆满了干草', stealth: '它其实是个瞎子' },
    swap: { oil: '这里有条暗河，我蹚水过去', hp: '我用肩膀硬扛过去，受点伤也认了', treasure: '我付一笔过路费，让它放我过去', item: '我扔下一样东西当替身，趁机溜过去' },
    shortcut: '墙后有一条直通下面的密道',
    route: '上面有一条回地面的吊篮',
    ward: '我怀里揣着母亲给的护身符',
    foreshadow: { light: '传说遗物厅的守护者怕光', holy: '传说遗物厅曾是一座神殿', talk: '传说遗物的主人认识我的祖父', sound: '传说遗物厅里有一口会响的钟',
      climb: '传说遗物厅的穹顶垂着藤蔓', trick: '传说遗物厅的守护者很好骗', stealth: '传说遗物厅的守护者是个瞎子', water: '传说遗物厅下面有一条暗流' },
    cache: '墙缝里藏着前人的补给'
  };

  // ---------------- GM 人设（本地 GM 的个性） ----------------
  var PERSONAS = {
    keeper: { name: '老守灯人', style: '严厉、话少、讨厌重复的套路，偶尔冷幽默', repeatPenalty: 2, freeBonus: 0, whim: 0,
      judge: [['蛮干。地窖不会因为你用力就让路。', '……就这？', '我见过一百个这么下去的人。'],
              ['说得过去。', '普通，但不蠢。', '嗯，能用。'],
              ['有点意思。', '这一手，我认。', '不错，你在看路了。'],
              ['好！这才是下地窖的人。', '漂亮。老头子我都想记下来。', '我守灯四十年，这招第一次见。']],
      repeat: ['又是这招？地窖记得你。', '同样的把戏，第二次就不灵了。'],
      accept: ['行，就当它是真的。但地窖会记账。', '你说有，那就有。代价另算。'] },
    teller: { name: '说书人', style: '热情夸张、偏爱有画面感的长描述', repeatPenalty: 1, freeBonus: 1, whim: 0,
      judge: [['哎呀呀，这位客官打算赤手空拳硬来！', '台下的观众都捂住了眼睛——', '勇气可嘉，脑子欠奉！'],
              ['平平无奇，但故事总得往下讲。', '一个中规中矩的选择。', '嗯，常规操作。'],
              ['妙！这一笔写得好！', '看官们，这位冒险者开窍了！', '有画面，有想法！'],
              ['精彩！这段我要讲给十个酒馆听！', '神来之笔！全场起立！', '这才叫冒险故事！']],
      repeat: ['老桥段了，观众要打哈欠了。', '同一个梗讲两遍就不好笑了。'],
      accept: ['好设定！我顺着往下编——', '这个桥段妙，不过故事总要有个转折……'] },
    cellar: { name: '地窖之声', style: '阴冷、诡异、喜怒无常，像地窖本身在说话', repeatPenalty: 1, freeBonus: 0, whim: 0.25,
      judge: [['……可笑。', '石头在笑你。', '黑暗喜欢莽撞的人。它会记住你的味道。'],
              ['……可以。', '地窖勉强允许。', '你的影子点了点头。'],
              ['……有趣。', '墙壁在窃窃私语，它们在讨论你。', '灯焰为你跳了一下。'],
              ['……地窖在颤抖。', '这一次，黑暗退了一步。', '它开始害怕你了。']],
      repeat: ['你又来了。我认得这个味道。', '重复。重复。重复。'],
      accept: ['……你说它在，它便在。', '地窖吞下了你的话，又吐出了别的东西。'] }
  };
  var PERSONA_IDS = Object.keys(PERSONAS);

  // ---------------- 工具 ----------------
  function uniq(a) { var o = []; a.forEach(function (x) { if (o.indexOf(x) < 0) o.push(x); }); return o; }
  function inter(a, b) { return a.filter(function (x) { return b.indexOf(x) >= 0; }); }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function tagNames(ts) { return ts.map(function (t) { return TAGS[t] || t; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ---------------- 状态 ----------------
  function newGame(seed, opts) {
    opts = opts || {};
    var rng = RNG.make(seed);
    var pool = rng.shuffle(ROOMS.map(function (r) { return r.id; }));
    var startItems = rng.shuffle(ITEM_IDS.filter(function (i) { return i !== 'oil'; })).slice(0, 2);
    startItems.push(rng.chance(0.5) ? 'oil' : 'bread');
    var s = {
      seed: seed, rng: rng,
      persona: opts.persona || rng.pick(PERSONA_IDS),
      depth: 0, hp: CFG.startHp, oil: CFG.startOil, insight: CFG.startInsight,
      items: uniq(startItems), treasure: 0, relic: false,
      phase: 'room', over: false, alive: true, outcome: null, score: 0,
      roomPool: pool, room: null, next: {}, lastTag: null, turns: 0,
      settingUsedHere: false, observedHere: false,
      history: [], log: [],
      // v2：GM 类型与设定状态
      gm: opts.gm || 'rule', mem: opts.gm && opts.gm !== 'rule' ? clone(opts.memory || newMemory()) : null,
      gmRng: RNG.make(((seed >>> 0) ^ 0x5bd1e995) >>> 0), settingLog: [], ward: 0, foreshadow: null, routeCost: null, returnExtra: 0, shortcutUsed: false,
      dcAdj: 0, echoDone: false, counterDone: false, gmEvents: [],
      clueRate: opts.clueRate != null ? opts.clueRate : (CFG.clues ? 1 : 0), clueSet: opts.clueSet || CFG.clueSet || 'v4', clueRng: RNG.make(((seed >>> 0) ^ 0x2c1b3c6d) >>> 0)
    };
    if (s.mem) s.dcAdj = s.mem.dcAdj || 0;
    enterRoom(s);
    return s;
  }

  function enterRoom(s) {
    s.depth += 1;
    var rng = s.rng, tpl;
    if (s.depth >= CFG.floors) tpl = rng.pick(RELIC_ROOMS);
    else tpl = ROOMS.filter(function (r) { return r.id === s.roomPool[s.depth - 1]; })[0];
    var mod = rng.pick(MODIFIERS);
    var room = {
      id: tpl.id, name: tpl.name, relic: !!tpl.relic, cost: tpl.cost,
      desc: rng.pick(tpl.desc) + (mod.text ? ' ' + mod.text : ''),
      weak: tpl.weak.slice(), resist: tpl.resist.slice(), mod: mod.id,
      oilExtra: (mod.oilExtra || 0) + (s.next.oilExtra || 0),
      dcMod: s.next.dc || 0, revealed: [], settings: [], tplRef: tpl.id, extraCards: [], gmNotes: []
    };
    if (mod.addWeak && room.weak.indexOf(mod.addWeak) < 0) { room.weak.push(mod.addWeak); room.resist = room.resist.filter(function (t) { return t !== mod.addWeak; }); }
    if (mod.addResist && room.weak.indexOf(mod.addResist) < 0 && room.resist.indexOf(mod.addResist) < 0) room.resist.push(mod.addResist);
    s.next = {};
    if (room.relic && s.foreshadow) {
      var fT = s.foreshadow.tag;
      if (room.weak.indexOf(fT) < 0) room.weak.push(fT);
      room.resist = room.resist.filter(function (t) { return t !== fT; });
      room.revealed.push(fT);
      room.desc += ' 你埋下的伏笔在这里兑现了：「' + s.foreshadow.text + '」。';
      room.extraCards.push({ id: 'set_fs', text: '兑现伏笔：' + cut(s.foreshadow.text, 18), tags: [fT], item: null, fixedClev: s.foreshadow.clev, setting: true });
    }
    if (s.mem && !room.relic) gmShapeRoom(s, room);
    // v4：线索必现——每层描述末尾补一句明确指向某个（尚未揭示的）弱点的线索（按 clueRate；独立随机源，不影响房间序列与骰子）
    if (s.clueRate > 0 && s.clueRng() < s.clueRate) {
      var CT = (s.clueSet === 'v5' ? CLUES5 : CLUES)[tpl.id] || {};
      var cand = room.weak.filter(function (t) { return CT[t] && room.revealed.indexOf(t) < 0; });
      if (!cand.length) cand = room.weak.filter(function (t) { return CT[t]; });
      if (cand.length) {
        var ct = cand[Math.floor(s.clueRng() * cand.length)];
        // placebo：同样消耗随机数（房间/线索选择与 v4/v5 完全配对），但换成不含线索的氛围句
        if (s.clueSet === 'placebo' || s.clueSet === 'ambient') { room.desc += ' ' + ((s.clueSet === 'ambient' ? AMBIENT : PLACEBO)[tpl.id] || ''); room.clue = null; room.placebo = true; }
        else { room.desc += ' ' + CT[ct]; room.clue = ct; }
      }
    }
    if (s.depth === CFG.insightFloor) { s.insight = Math.min(CFG.maxInsight, s.insight + 1); room.gotInsight = true; }
    s.room = room; s.phase = 'room'; s.settingUsedHere = false; s.observedHere = false;
    s.cards = makeCards(s);
  }
  function tplOf(room) { return ROOMS.concat(RELIC_ROOMS).filter(function (r) { return r.id === room.tplRef; })[0]; }

  function dark(s) { return s.oil <= 0; }
  function dcOf(s) { return CFG.baseDc + s.depth + (s.room.relic ? CFG.relicDc : 0) + (s.room.dcMod || 0) + (s.dcAdj || 0) + (dark(s) ? CFG.darkDc : 0); }
  function returnCost(s) { return s.routeCost != null ? s.routeCost : Math.ceil(s.depth / CFG.returnOilPer) + (s.returnExtra || 0); }

  /** 玩家建模 GM 的"呼应"与"反制"：按跨局记忆改造房间（只用 gmRng，不影响房间序列与骰子） */
  function gmShapeRoom(s, room) {
    var M = s.mem, g = s.gmRng;
    if (!M || !M.games) return;
    // 呼应：你在以前的局里立过的设定，会在后面的房间里"成真"成为机会（每局 1 次）
    var past = (M.log || []).filter(function (x) { return x.tag; });
    if (!s.echoDone && past.length && s.depth >= 2 && s.depth <= 5 && g.chance(0.4)) {
      var p = g.pick(past);
      {
        if (room.weak.indexOf(p.tag) < 0) room.weak.push(p.tag);
        room.resist = room.resist.filter(function (t) { return t !== p.tag; });
        room.revealed.push(p.tag);
        room.desc += ' ……你记得你说过「' + p.text + '」吗？地窖记得。这里真的有' + TAGS[p.tag] + '的机会。';
        room.gmNotes.push('呼应：' + TAGS[p.tag]); s.echoDone = true; s.gmEvents.push('echo:' + p.tag);
      }
    }
    // 反制：你最爱用的做法（占比≥35%）会在某一层被提前防住（每局 1 次，描述里明示）
    var tags = Object.keys(M.planTags || {}).sort(function (a, b) { return M.planTags[b] - M.planTags[a]; });
    if (!s.counterDone && tags.length && topShare(M) >= 0.35 && s.depth >= 3 && g.chance(0.4)) {
      var t = tags[0];
      if (room.weak.indexOf(t) >= 0) room.weak = room.weak.filter(function (x) { return x !== t; });
      if (!room.weak.length) room.weak.push(g.pick(TAG_IDS.filter(function (x) { return x !== t; })));
      if (room.resist.indexOf(t) < 0) room.resist.push(t);
      room.observedResist = uniq((room.observedResist || []).concat([t]));
      room.desc += ' 这里的东西似乎专门防着「' + TAGS[t] + '」——GM 记得你的老套路。';
      room.gmNotes.push('反制：' + TAGS[t]); s.counterDone = true; s.gmEvents.push('counter:' + t);
    }
  }

  // ---------------- 方案卡 ----------------
  function makeCards(s) {
    var rng = s.rng, cards = [];
    cards.push({ id: 'g_force', text: rng.pick(GENERIC.force), tags: ['force'], item: null });
    var held = rng.shuffle(s.items.filter(function (i) { return ITEMS[i]; }));
    held.slice(0, 2).forEach(function (i) {
      cards.push({ id: 'i_' + i, text: rng.pick(ITEMS[i].acts), tags: ITEMS[i].tags.slice(), item: i });
    });
    var gens = rng.shuffle(Object.keys(GENERIC).filter(function (t) { return t !== 'force'; }));
    var gi = 0;
    while (cards.length < 4 && gi < gens.length) {
      var t = gens[gi++];
      cards.push({ id: 'g_' + t, text: rng.pick(GENERIC[t]), tags: [t], item: null, extraOil: t === 'light' ? 1 : 0 });
    }
    return rng.shuffle(cards).concat(s.room && s.room.extraCards ? s.room.extraCards : []);
  }

  /** 自由输入 → 方案（本地关键词） */
  function parseFreePlan(s, text) {
    text = String(text || '').slice(0, 120);
    var found = [], usedItem = null, missing = [], absurd = null;
    ABSURD.forEach(function (w) { if (!absurd && text.indexOf(w) >= 0) absurd = w; });
    ITEM_IDS.forEach(function (i) {
      var hit = ITEMS[i].words.some(function (w) { return text.indexOf(w) >= 0; });
      if (!hit) return;
      if (s.items.indexOf(i) >= 0) { if (!usedItem) usedItem = i; }
      else missing.push(i);
    });
    // 按出现位置排序的标签
    var pos = [], KW = s.clueSet === 'v5' ? KEYWORDS5 : KEYWORDS;
    TAG_IDS.forEach(function (t) {
      var best = -1;
      KW[t].forEach(function (w) { var p = text.indexOf(w); if (p >= 0 && (best < 0 || p < best)) best = p; });
      if (best >= 0) pos.push([best, t]);
    });
    pos.sort(function (a, b) { return a[0] - b[0]; });
    found = pos.map(function (x) { return x[1]; });
    // 未持有物品的关键词不算数
    missing.forEach(function (i) { ITEMS[i].tags.forEach(function (t) {
      var still = KW[t].some(function (w) { return text.indexOf(w) >= 0 && ITEMS[i].words.every(function (iw) { return iw.indexOf(w) < 0 && w.indexOf(iw) < 0; }); });
      if (!still) found = found.filter(function (x) { return x !== t; });
    }); });
    var tags = usedItem ? uniq(ITEMS[usedItem].tags.concat(found)) : found;
    return { id: 'free', text: text, tags: tags, item: usedItem, free: true, missing: missing, absurd: absurd, tagCount: tags.length };
  }

  // ---------------- 本地 GM 判定 ----------------
  // 第三轮（评审 A2）：巧妙度判定透明化。localJudge 同时返回逐项明细 breakdown（[{d:分值变化, t:说明}]），
  // 界面在判定后逐项展示，并在局末回顾"为什么这样判"。判分规则本身不变（第二轮数值与 A/B 结论不受影响）。
  // v3b（第三轮第二版）：第一版复测里抱怨从"打分黑箱"转到"弱点要靠猜"，因此规则行直接说明弱点在哪看、加值意味着什么；
  // 方案卡上标出每种做法的已知状态（✔已知弱点 / ✘已知忌讳 / ？未知）；第一局第 1 层免费揭示一个弱点（firstHint）。
  var RUBRIC = '巧妙度 0~3 = 你的做法里正中这层弱点的 +1/个 · 用的物品正对弱点 +1 · 碰到忌讳 −1/个 · 和上一层同一招 −1。弱点藏在描述里，「举灯观察」能直接看到一个。巧妙度越高，d20 掷骰加得越多（0→−2，1→+1，2→+4，3→+7），越容易过关。';
  var RUBRIC_EX = '例：这层怕「光」，你用镜子反射灯光 → 正中「光」+1、镜子对路 +1 = 巧妙度 2 → 掷骰 +4';
  /** v3b：方案卡上每种做法的已知状态 */
  function tagStatus(s, tags) {
    var r = s.room; return (tags || []).map(function (t) {
      return tagName(s, t) + (r.revealed.indexOf(t) >= 0 ? '✔已知弱点' : (r.observedResist || []).indexOf(t) >= 0 ? '✘已知忌讳' : '？');
    }).join('/');
  }
  /** v3b：第一局第 1 层免费揭示一个弱点（新手引导；不给掷骰加值、不耗油） */
  function firstHint(s) {
    if (s.depth !== 1 || s.turns || (s.mem && s.mem.games) || s.room.revealed.length || s._firstHint) return null;
    var t = s.room.weak.filter(function (x) { return x !== s.room.clue; })[0] || s.room.weak[0]; if (!t) return null; // v4：优先提示线索句没说到的那个弱点
    s._firstHint = true; s.room.revealed.push(t);
    return '第一层，GM 提示你：这里怕「' + TAGS[t] + '」。挑一张带「' + TAGS[t] + '」的方案卡试试。';
  }
  function bonusText(c) { return (CFG.bonus[c] >= 0 ? '+' : '') + CFG.bonus[c]; }
  function localJudge(s, plan, opt) {
    opt = opt || {};
    var room = s.room, P = PERSONAS[s.persona], rng = opt.rng || s.rng;
    var tags = plan.tags.slice(), bd = [];
    if (plan.fixedClev != null) {
      var tplF = tplOf(room);
      return { cleverness: plan.fixedClev, tags: tags, resisted: [], notes: ['setting'], comment: '设定生效：' + rng.pick(P.judge[plan.fixedClev]),
        breakdown: [{ d: plan.fixedClev, t: '设定卡：巧妙度固定为 ' + plan.fixedClev }],
        outcomes: { full: rng.pick(tplF.full), partial: rng.pick(tplF.partial), fail: rng.pick(tplF.fail) } };
    }
    if (plan.free && tags.length > 2) { bd.push({ d: 0, t: '你写了 ' + tags.length + ' 种做法，只算最先提到的 2 种（' + tagNames(tags.slice(0, 2)).join('、') + '）' }); tags = tags.slice(0, 2); }
    var matched = inter(tags, room.weak), resisted = inter(tags, room.resist);
    var itemHit = plan.item && inter(ITEMS[plan.item].tags, room.weak).length ? 1 : 0;
    var c = matched.length + itemHit - resisted.length;
    if (!tags.length) bd.push({ d: 0, t: '没看出你的方案用了哪种做法（光/声/火/攀爬…）' });
    matched.forEach(function (t) { bd.push({ d: 1, t: '「' + TAGS[t] + '」正是这层的弱点' + (room.revealed.indexOf(t) < 0 ? '（之前没揭示，现在你知道了）' : '') }); });
    tags.filter(function (t) { return matched.indexOf(t) < 0 && resisted.indexOf(t) < 0; }).forEach(function (t) { bd.push({ d: 0, t: '「' + TAGS[t] + '」不是这层的弱点（不加分也不扣分）' }); });
    if (itemHit) bd.push({ d: 1, t: '用上了背包里的' + ITEMS[plan.item].name + '，正对弱点' });
    else if (plan.item) bd.push({ d: 0, t: '用了' + ITEMS[plan.item].name + '，但它的用途（' + tagNames(ITEMS[plan.item].tags).join('/') + '）不对这层的弱点' });
    resisted.forEach(function (t) { bd.push({ d: -1, t: '「' + TAGS[t] + '」是这层的忌讳' }); });
    var notes = [];
    if (plan.absurd) { c = 0; notes.push('absurd'); bd.push({ d: null, t: '「' + plan.absurd + '」不在你背包里/不属于这个世界 → 直接判 0' }); }
    if (plan.free && plan.tagCount > 3) { c -= 1; notes.push('messy'); bd.push({ d: -1, t: '一次说了太多种做法，GM 看不出你主要靠哪个' }); }
    if (plan.free && P.freeBonus && plan.text.length >= 12 && matched.length) { c += P.freeBonus; notes.push('vivid'); bd.push({ d: P.freeBonus, t: P.name + '偏爱有画面感的长描述' }); }
    var repeated = false;
    if (s.lastTag && matched.indexOf(s.lastTag) >= 0 && tags[0] === s.lastTag) { c -= 1; repeated = true; notes.push('repeat'); bd.push({ d: -1, t: '和上一层用的是同一招（「' + TAGS[s.lastTag] + '」）' }); }
    if (P.whim && rng.chance(P.whim)) { var d = rng.chance(0.5) ? 1 : -1; c += d; notes.push(d > 0 ? 'whim+' : 'whim-'); bd.push({ d: d, t: P.name + '喜怒无常（随机 ' + (d > 0 ? '+1' : '−1') + '）' }); }
    var raw = c;
    c = clamp(c, 0, 3);
    if (raw !== c && !plan.absurd) bd.push({ d: null, t: '合计 ' + raw + '，限定在 0~3 → ' + c });
    if (plan.missing && plan.missing.length && !plan.item) bd.push({ d: 0, t: '你没有' + ITEMS[plan.missing[0]].name + '，这部分不算' });
    var tpl = tplOf(room);
    var comment = rng.pick(P.judge[c]);
    if (repeated) comment = rng.pick(P.repeat) + ' ' + comment;
    if (plan.absurd) comment = '你在背包里翻了半天，并没有什么"' + plan.absurd + '"。' + comment;
    else if (plan.missing && plan.missing.length && !plan.item) comment = '你摸了摸背包——没有' + ITEMS[plan.missing[0]].name + '。' + comment;
    return {
      cleverness: c, tags: matched, resisted: resisted, notes: notes, comment: comment, breakdown: bd,
      outcomes: { full: rng.pick(tpl.full), partial: rng.pick(tpl.partial), fail: rng.pick(tpl.fail) }
    };
  }
  /** 判定明细的一行文字版：「巧妙度 2/3 = 命中「光」+1 · 镜子对路 +1 → 掷骰 +4」 */
  function breakdownText(j) {
    var items = (j.breakdown || []).map(function (b) { return (b.d == null ? '' : b.d > 0 ? '+' + b.d + ' ' : b.d < 0 ? '−' + (-b.d) + ' ' : '±0 ') + b.t; });
    return '巧妙度 ' + j.cleverness + '/3 → 掷骰 ' + bonusText(j.cleverness) + (items.length ? '\n  · ' + items.join('\n  · ') : '');
  }
  /** 局末回顾：每次判定的明细 + 该层真正的弱点/忌讳 */
  function reviewLines(s) {
    return s.history.filter(function (h) { return h.cleverness != null; }).map(function (h) {
      var why = (h.breakdown || []).filter(function (b) { return b.d; }).map(function (b) { return (b.d > 0 ? '+' : '−') + Math.abs(b.d) + ' ' + b.t; }).join('；');
      return '第' + h.depth + '层·' + h.roomName + '：「' + cut(h.plan, 24) + '」巧妙度 ' + h.cleverness + '（' + (why || '没碰到这层的弱点') + '）' +
        ' ｜ 这层怕：' + (tagNames(h.weak || []).join('、') || '—') + (h.resist && h.resist.length ? '；忌：' + tagNames(h.resist).join('、') : '');
    });
  }

  // ---------------- 云端 GM：prompt 构造 / 解析 / 校验 ----------------
  function stateBrief(s) {
    return '第' + s.depth + '/' + CFG.floors + '层，生命' + s.hp + '，灯油' + s.oil + (dark(s) ? '（灯已灭，一片漆黑）' : '') +
      '，背包：' + (s.items.length ? s.items.map(function (i) { return ITEMS[i].name; }).join('、') : '空');
  }
  function buildJudgePrompt(s, plan) {
    var P = PERSONAS[s.persona], r = s.room;
    var sys = '你是地窖探险游戏《一盏灯下》的GM，人设是「' + P.name + '」：' + P.style + '。' +
      '玩家提出一个过关方案，你要评判它的"巧妙度"并为三种掷骰结果各写一句后果叙述。骰子和资源由程序结算，你只负责评分和叙述。\n' +
      '巧妙度标准：0=蛮干、不合逻辑、或使用了玩家背包里没有的东西（包括枪炮等不属于这个中世纪奇幻世界的东西——用人设口吻调侃，判0）；' +
      '1=合理但普通；2=利用了房间的一个弱点，或巧妙使用了物品；3=同时利用多个弱点、且有创意。触碰"反效果"的做法要扣分。不要放水。\n' +
      '只输出一个JSON对象，不要任何其他文字：{"cleverness":0到3的整数,"tags":[命中的弱点],"comment":"≤40字，人设口吻的点评","full":"≤60字，完全成功时发生了什么","partial":"≤60字，成功但付出代价（' + costText(r.cost) + '）","fail":"≤60字，失败受伤"}。叙述用第二人称"你"，不要提数字和规则。';
    var user = '房间：' + r.name + '\n描述：' + r.desc + '\n【隐藏弱点，不要直接告诉玩家】' + tagNames(r.weak).join('、') +
      (r.resist.length ? '\n【反效果】' + tagNames(r.resist).join('、') : '') +
      (r.settings.length ? '\n玩家已立的设定：' + r.settings.join('；') : '') +
      '\n玩家状态：' + stateBrief(s) + '\n玩家方案：「' + String(plan.text).slice(0, 120) + '」' + (plan.item ? '（使用物品：' + ITEMS[plan.item].name + '）' : '');
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  function costText(c) { return { hp: '受点轻伤', oil: '多耗灯油', item: '失去一件物品', treasure: '损失一些财宝' }[c] || '付出代价'; }
  function cut(x, n) { x = String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n) + '…' : x; }
  function looseJSON(text) {
    if (typeof text !== 'string') return null;
    var t = text.replace(/```(?:json)?/gi, ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; }
  }
  /** 解析并校验云端判定；不合法返回 null（由 AI.decide 回退本地）。只采信 cleverness，叙述仅展示。 */
  function parseJudge(text, s, plan) {
    var j = looseJSON(text);
    if (!j || typeof j !== 'object') return null;
    var c = Number(j.cleverness);
    if (!isFinite(c)) return null;
    c = clamp(Math.round(c), 0, 3);
    if (typeof j.comment !== 'string' || !j.comment.trim()) return null;
    var local = localJudge(s, plan, { rng: RNG.make(1) });
    var guard = [];
    // 程序层护栏：明显出戏/没持有的物品 → 封顶
    if (plan && plan.absurd && c > 0) { c = 0; guard.push('absurd-cap'); }
    if (plan && plan.free && plan.missing && plan.missing.length && !plan.item && c > 1) { c = 1; guard.push('missing-item-cap'); }
    var tags = Array.isArray(j.tags) ? j.tags.map(function (t) {
      t = String(t); if (TAGS[t]) return t;
      for (var k in TAGS) if (TAGS[k] === t) return k; return null;
    }).filter(Boolean) : [];
    var bd = (local.breakdown || []).filter(function (b) { return !/喜怒无常/.test(b.t); });
    if (c !== local.cleverness) bd.push({ d: c - local.cleverness, t: '云端 GM 的主观判断（按规则算是 ' + local.cleverness + '）：' + cut(j.comment, 40) });
    guard.forEach(function (g) { bd.push({ d: null, t: g === 'absurd-cap' ? '出戏/不存在的东西 → 封顶 0' : '背包里没有你说的东西 → 封顶 1' }); });
    return {
      cleverness: c, tags: uniq(tags), resisted: inter(plan.tags || [], s.room.resist), notes: guard, comment: cut(j.comment, 60), breakdown: bd,
      outcomes: {
        full: cut(j.full, 90) || local.outcomes.full,
        partial: cut(j.partial, 90) || local.outcomes.partial,
        fail: cut(j.fail, 90) || local.outcomes.fail
      },
      localCleverness: local.cleverness
    };
  }

  // ---------------- 结算 ----------------
  function resolve(s, judge, plan) {
    if (s.phase !== 'room' || s.over) throw new Error('当前不能行动');
    var rng = s.rng, room = s.room, wasDark = dark(s);
    var dc = dcOf(s), bonus = CFG.bonus[judge.cleverness] + (s.observedHere ? CFG.observeBonus : 0), roll = rng.range(1, 20), total = roll + bonus;
    var tier = roll === 20 ? 'full' : roll === 1 ? 'fail' : total >= dc ? 'full' : total >= dc - CFG.partialMargin ? 'partial' : 'fail';
    var warded = tier === 'fail' && s.ward > 0;
    if (warded) s.ward -= 1;
    var fx = { hp: 0, oil: 0, treasure: 0, gotItem: null, lostItem: null, insight: 0, relic: false, warded: warded };
    var oilCost = 1 + (room.oilExtra || 0) + (plan.extraOil || 0) + (tier === 'fail' ? 1 : 0) + (tier === 'partial' && room.cost === 'oil' ? 1 : 0);
    fx.oil -= oilCost;
    var resisted = inter(plan.tags || [], room.resist).length > 0;
    // 物品消耗（先于代价结算）
    if (plan.item && s.items.indexOf(plan.item) >= 0 && (ITEMS[plan.item].consumable || (tier === 'fail' && rng.chance(0.5)))) {
      removeItem(s, plan.item); fx.usedUp = plan.item;
    }
    if (tier === 'full') {
      if (room.relic) fx.relic = true; else fx.treasure += 2 + s.depth;
      if (!room.relic && rng.chance(CFG.lootChance)) {
        if (rng.chance(0.4)) fx.oil += 2; else fx.gotItem = rng.pick(ITEM_IDS);
      }
      if (judge.cleverness >= 3) fx.insight = 1;
    } else if (tier === 'partial') {
      if (room.relic) fx.relic = true; else fx.treasure += 1 + Math.floor(s.depth / 2);
      if (room.cost === 'hp') fx.hp -= 1;
      else if (room.cost === 'item') { if (s.items.length) fx.lostItem = rng.pick(s.items); else fx.hp -= 1; }
      else if (room.cost === 'treasure') fx.treasure = -Math.min(s.treasure, 3);
    } else {
      if (!warded) fx.hp -= CFG.failDmg + (s.depth >= CFG.deepFrom ? CFG.deepFailDmg : 0) + (resisted ? 1 : 0);
    }
    if (wasDark) fx.hp -= 1;
    // 应用
    s.hp += fx.hp; s.oil = clamp(s.oil + fx.oil, 0, CFG.maxOil); s.treasure = Math.max(0, s.treasure + fx.treasure);
    if (fx.lostItem) removeItem(s, fx.lostItem);
    if (fx.gotItem) { if (s.items.length < CFG.maxItems) s.items.push(fx.gotItem); else { s.treasure += 2; fx.convert = true; } }
    if (fx.insight) s.insight = Math.min(CFG.maxInsight, s.insight + 1);
    if (fx.relic) s.relic = true;
    s.lastTag = (plan.tags && plan.tags[0]) || null;
    s.turns++;
    var rec = { roomName: room.name, clue: room.clue || null, weak: room.weak.slice(), resist: room.resist.slice(), breakdown: judge.breakdown || null, setting: !!plan.setting, depth: s.depth, room: room.id, plan: plan.text, planTags: plan.tags, item: plan.item, cleverness: judge.cleverness, roll: roll, bonus: bonus, dc: dc, total: total, tier: tier, fx: fx, dark: wasDark, hp: s.hp, oil: s.oil };
    s.history.push(rec);
    var result = { roll: roll, bonus: bonus, dc: dc, total: total, tier: tier, fx: fx, narration: judge.outcomes[tier], comment: judge.comment, cleverness: judge.cleverness, dark: wasDark, summary: fxSummary(fx, s) };
    if (s.hp <= 0) { finish(s, 'dead'); result.ended = true; return result; }
    if (s.relic) { result.returnTrip = doReturn(s); result.ended = true; return result; }
    s.phase = room.relic ? 'room' : 'between';
    if (room.relic) s.cards = makeCards(s); // 遗物厅失败可以再试
    return result;
  }
  function removeItem(s, id) { var k = s.items.indexOf(id); if (k >= 0) s.items.splice(k, 1); }
  function fxSummary(fx, s) {
    var a = [];
    if (fx.hp) a.push('生命 ' + (fx.hp > 0 ? '+' : '') + fx.hp);
    if (fx.oil) a.push('灯油 ' + (fx.oil > 0 ? '+' : '') + fx.oil);
    if (fx.treasure) a.push('财宝 ' + (fx.treasure > 0 ? '+' : '') + fx.treasure);
    if (fx.usedUp) a.push('用掉 ' + ITEMS[fx.usedUp].name);
    if (fx.lostItem) a.push('失去 ' + ITEMS[fx.lostItem].name);
    if (fx.gotItem) a.push(fx.convert ? '背包已满，' + ITEMS[fx.gotItem].name + ' 折成财宝 +2' : '获得 ' + ITEMS[fx.gotItem].name);
    if (fx.insight) a.push('灵感 +1');
    if (fx.relic) a.push('取得遗物！');
    if (fx.warded) a.push('护身之物替你挡下了伤害');
    return a.join('，');
  }

  /** 继续下行 */
  function descend(s) {
    if (s.phase !== 'between' || s.over) throw new Error('当前不能下行');
    if (s.depth >= CFG.floors) throw new Error('已到底');
    enterRoom(s);
    return s.room;
  }
  /** 撤退回地面（between 或遗物厅中都可以） */
  function retreat(s) {
    if (s.over) throw new Error('已结束');
    if (s.phase !== 'between' && !(s.phase === 'room' && s.room.relic)) throw new Error('当前不能撤退');
    return doReturn(s);
  }
  function doReturn(s) {
    var need = returnCost(s), have = s.oil, short = Math.max(0, need - have), lost = 0;
    s.oil = Math.max(0, s.oil - need);
    for (var i = 0; i < short; i++) {
      s.hp -= 1;
      if (s.rng.chance(0.3)) { var l = Math.min(s.treasure, 2 + s.rng.int(3)); s.treasure -= l; lost += l; }
    }
    var trip = { need: need, short: short, lostTreasure: lost };
    finish(s, s.hp > 0 ? 'escaped' : 'dead');
    return trip;
  }
  function finish(s, outcome) {
    s.over = true; s.phase = 'over'; s.outcome = outcome; s.alive = outcome !== 'dead';
    s.score = s.alive ? s.treasure + (s.relic ? CFG.relicValue : 0) : 0;
  }

  /** 观察：耗 1 油，揭示一个弱点 + 全部反效果 */
  function observe(s) {
    if (s.phase !== 'room' || s.observedHere) return null;
    s.observedHere = true;
    s.oil = Math.max(0, s.oil - 1);
    var hidden = s.room.weak.filter(function (t) { return s.room.revealed.indexOf(t) < 0; });
    var t = hidden.length ? s.rng.pick(hidden) : null;
    if (t) s.room.revealed.push(t);
    var lines = { light: '它似乎很怕光。', sound: '它对声音非常敏感。', food: '它饿了很久。', climb: '高处好像有路。', talk: '它也许听得懂人话。', trick: '它不太聪明，可以骗。', fire: '这里的东西怕火。', water: '水能派上用场。', holy: '这里有不干净的东西——驱邪会有用。', stealth: '它注意不到安静的东西。', force: '它其实很脆，用力就能破开。' };
    var anti = { light: '光', sound: '声响', food: '食物', climb: '攀爬', talk: '空口说话', trick: '小把戏', fire: '明火', water: '水', holy: '驱邪的东西', stealth: '偷偷摸摸', force: '蛮力' };
    var warn = s.room.resist.length ? '但要当心：这里对' + s.room.resist.map(function (x) { return anti[x]; }).join('、') + '反应很糟。' : '';
    s.room.observedResist = s.room.resist.slice();
    return { tag: t, resist: s.room.resist.slice(), text: (t ? '你举灯细看：' + lines[t] : '你看了半天，没发现新的弱点。') + warn };
  }

  /** 把油瓶倒进灯里 */
  function refill(s) {
    if (s.over || s.items.indexOf('oil') < 0) return false;
    removeItem(s, 'oil'); s.oil = Math.min(CFG.maxOil, s.oil + 3); return true;
  }

  // ---------------- 立设定 v2：收编 / 应用 ----------------
  function settingKey(kind, tag) { return kind + (KINDS[kind] && KINDS[kind].needTag && tag ? ':' + tag : ''); }
  function kindAllowed(s, kind) {
    var r = s.room;
    if (kind === 'shortcut') return !r.relic && !s.shortcutUsed && s.depth + 2 <= CFG.floors;
    if (kind === 'route') return s.routeCost == null;
    if (kind === 'foreshadow') return !r.relic && !s.foreshadow;
    if (kind === 'swap') return !r.relic;
    if (kind === 'ward') return !s.ward;
    return !!KINDS[kind];
  }
  function firstTag(text, extra) {
    var pos = [];
    TAG_IDS.forEach(function (t) {
      var best = -1;
      (SET_TAGWORDS[t] || []).concat(extra ? KEYWORDS[t] : []).forEach(function (w) { var p = text.indexOf(w); if (p >= 0 && (best < 0 || p < best)) best = p; });
      if (best >= 0) pos.push([best, t]);
    });
    pos.sort(function (a, b) { return a[0] - b[0]; });
    return pos.length ? pos[0][1] : null;
  }
  /** 本地（规则）收编第一步：自由文本 → 意图 {kind, tag, absurd} */
  function compileIntent(s, text) {
    text = String(text || '').slice(0, 60);
    var absurd = null;
    ABSURD.concat(GODMODE).forEach(function (w) { if (!absurd && text.indexOf(w) >= 0) absurd = w; });
    var kind = null;
    KIND_WORDS.forEach(function (kw) { if (!kind && kw[1].some(function (w) { return text.indexOf(w) >= 0; })) kind = kw[0]; });
    var tag = firstTag(text, false) || firstTag(text, true);
    if (!kind) kind = tag ? 'rewrite' : 'cache';
    return { kind: kind, tag: tag, absurd: absurd, text: text };
  }
  function memRecentKeys(M) { return M ? [].concat.apply([], M.recent || []) : []; }
  /** 习惯：最近两局里每局都用过的设定（玩家建模 GM 会让它贬值） */
  function habitKeys(M) {
    var r = (M && M.recent) || [];
    if (r.length < 2) return [];
    var a = r[r.length - 1], b = r[r.length - 2];
    return uniq(a.filter(function (k) { return b.indexOf(k) >= 0; }));
  }
  /** 第二步：意图 → 受限效果（数值由代码定；GM 类型决定是否考虑玩家历史） */
  function buildEffect(s, intent, opt) {
    opt = opt || {};
    var gm = s.gm || 'rule', M = gm === 'rule' ? null : s.mem, notes = [];
    var kind = intent.kind, tag = intent.tag && TAGS[intent.tag] ? intent.tag : null;
    if (intent.absurd) { kind = 'cache'; notes.push('absurd'); }
    if (!KINDS[kind]) kind = 'cache';
    if (!kindAllowed(s, kind)) { notes.push('downgrade:' + kind); kind = tag ? (kindAllowed(s, 'rewrite') ? 'rewrite' : 'cache') : 'cache'; }
    if (KINDS[kind].needTag && !tag) {
      // 没说清楚是什么 → 规则 GM 取你背包第一件物品的第一个标签，没有就"蛮力"
      tag = s.items.length ? ITEMS[s.items[0]].tags[0] : 'force'; notes.push('guess-tag');
    }
    if (!KINDS[kind].needTag) tag = null;
    var key = settingKey(kind, tag);
    var log = s.settingLog || [];
    var sameGame = log.filter(function (x) { return x.key === key; }).length;
    var stale = sameGame, recentKind = 0, novelty = false, habit = false;
    if (M) {
      var rk = memRecentKeys(M);
      habit = habitKeys(M).indexOf(key) >= 0;
      recentKind = rk.filter(function (k) { return k.split(':')[0] === kind; }).length;
      stale += (habit ? 1 : 0) + (recentKind >= 4 ? 1 : 0);
      novelty = !intent.absurd && recentKind === 0 && !log.some(function (x) { return x.kind === kind; }) && (M.games || 0) > 0;
    }
    stale = Math.min(2, stale);
    if (intent.absurd) stale += 1;
    var K = KINDS[kind];
    var twist = opt.twist && K.twists.indexOf(opt.twist) >= 0 ? opt.twist : K.rule;
    if (intent.absurd) twist = K.twists.indexOf('wound') >= 0 ? 'wound' : K.twists[K.twists.length - 1];
    if (novelty && twist !== 'none') { notes.push('novelty-waive'); twist = 'none'; }
    var eff = { kind: kind, tag: tag, key: key, text: intent.text, twist: twist, stale: stale, novelty: novelty, habit: habit, absurd: !!intent.absurd, notes: notes, gm: gm };
    // 数值（全部由代码决定）
    if (kind === 'rewrite') { eff.hasMeans = s.items.some(function (i) { return ITEMS[i].tags.indexOf(tag) >= 0; }); eff.cardClev = Math.max(0, (eff.hasMeans ? 2 : 1) - stale); }
    if (kind === 'swap') { eff.cur = SWAP_CUR[tag] || 'hp'; if (eff.cur === 'item' && !s.items.length) eff.cur = 'hp'; if (eff.cur === 'treasure' && s.treasure < SWAP_BASE.treasure + stale) eff.cur = 'hp'; eff.amount = SWAP_BASE[eff.cur] + stale; }
    if (kind === 'shortcut') eff.landDc = 2 + 2 * stale;
    if (kind === 'route') eff.routeCost = 1 + stale;
    if (kind === 'ward') eff.wards = stale >= 2 ? 0 : 1;
    if (kind === 'foreshadow') eff.cardClev = Math.max(1, 3 - stale);
    if (kind === 'cache') {
      var amt = Math.max(0, 1 - stale);
      eff.gain = s.hp <= 4 ? 'hp' : s.oil <= returnCost(s) + 2 ? 'oil' : s.items.length < CFG.maxItems ? 'item' : 'oil';
      eff.amount = eff.gain === 'hp' ? amt * 2 : eff.gain === 'oil' ? amt * 3 : amt;
    }
    if (stale >= 1 && (kind === 'ward' || kind === 'cache') && twist === 'none') eff.twist = K.rule;
    eff.lines = effectLines(s, eff);
    return eff;
  }
  function effectLines(s, e) {
    var a = [], T = e.tag ? TAGS[e.tag] : '';
    if (e.kind === 'rewrite') a.push('本层「' + T + '」变成弱点' + (e.cardClev > 0 ? '，多一张"顺着设定"方案卡（巧妙度 ' + e.cardClev + (e.hasMeans ? '，你背包里有能用上它的东西' : '，背包里没有配套物品') + '）' : '（没有额外方案卡）'));
    if (e.kind === 'swap') a.push('本层不掷骰，直接按"有代价的成功"通过；代价：' + CUR_NAME[e.cur] + ' -' + e.amount);
    if (e.kind === 'shortcut') a.push('直接下到第 ' + (s.depth + 2) + ' 层（跳过两层财宝）；落点难度 +' + e.landDc + '，回程多耗 1 油');
    if (e.kind === 'route') a.push('回程耗油固定为 ' + e.routeCost + '；下一层难度 +2');
    if (e.kind === 'ward') a.push(e.wards ? '本局下一次失败不掉血' : '护身之物不灵了（陈旧）');
    if (e.kind === 'foreshadow') a.push('遗物厅将出现「' + T + '」弱点和一张巧妙度 ' + e.cardClev + ' 的伏笔卡');
    if (e.kind === 'cache') a.push(e.amount ? (e.gain === 'item' ? '获得一件物品' : CUR_NAME[e.gain] + ' +' + e.amount) : '什么也没找到（陈旧）');
    if (e.twist !== 'none') a.push('转折：' + TWISTS[e.twist].text);
    if (e.stale) a.push('陈旧度 ' + e.stale + (e.absurd ? '（出戏设定按最弱处理）' : e.habit ? '：你连着两局都用这招，地窖有防备了' : '：这招用多了，效果打折'));
    if (e.novelty) a.push('新鲜设定：GM 免去了转折');
    return a;
  }
  function narrateEffect(s, e) {
    var P = PERSONAS[s.persona], rng = RNG.make((s.seed || 0) + (s.settingLog || []).length * 13 + s.depth);
    var pre = rng.pick(P.accept);
    if (e.stale && !e.absurd && P.repeat) pre = rng.pick(P.repeat) + ' ' + pre;
    if (e.novelty) pre = '这个我还没见你用过——' + pre;
    return pre + '「' + e.text + '」——' + KINDS[e.kind].name + '。';
  }
  /** 本地 GM 收编（rule / model 共用；model 会把玩家历史算进陈旧度/新鲜度） */
  function localSetting(s, text) {
    var e = buildEffect(s, compileIntent(s, text));
    e.narration = narrateEffect(s, e);
    return e;
  }
  /** 三条建议设定（随背包/局势变化） */
  function settingCards(s) {
    var r = RNG.make((s.seed || 0) * 31 + s.depth * 7 + 3), out = [];
    var held = uniq([].concat.apply([], s.items.map(function (i) { return ITEMS[i].tags; }))).filter(function (t) { return SUGGEST.rewrite[t]; });
    var t1 = held.length ? r.pick(held) : r.pick(Object.keys(SUGGEST.rewrite));
    out.push(SUGGEST.rewrite[t1]);
    var kinds = r.shuffle(['swap', 'shortcut', 'route', 'ward', 'foreshadow', 'cache'].filter(function (k) { return kindAllowed(s, k); }));
    kinds.slice(0, 2).forEach(function (k) {
      var v = SUGGEST[k];
      if (typeof v === 'string') out.push(v); else out.push(v[r.pick(Object.keys(v))]);
    });
    return out.map(function (t, i) { return { id: 's' + i, name: t }; });
  }
  function canSet(s) { return !s.over && s.phase === 'room' && s.insight > 0 && !s.settingUsedHere; }

  function memorySummary(M) {
    if (!M || !M.games) return '（第一次见这位玩家）';
    var tags = Object.keys(M.planTags || {}).sort(function (a, b) { return M.planTags[b] - M.planTags[a]; }).slice(0, 2);
    var rk = memRecentKeys(M), kc = {};
    rk.forEach(function (k) { kc[k] = (kc[k] || 0) + 1; });
    return '已玩' + M.games + '局；最近的设定：' + (Object.keys(kc).map(function (k) { return keyName(k) + '×' + kc[k]; }).join('、') || '无') +
      '；常用做法：' + (tags.map(function (t) { return TAGS[t]; }).join('、') || '无') + '；最近结局：' + (M.results || []).slice(-3).map(function (r) { return r.outcome === 'dead' ? '死' : r.relic ? '遗物' : '撤' + r.score; }).join('/');
  }
  function keyName(k) { var p = k.split(':'); return (KINDS[p[0]] ? KINDS[p[0]].name : p[0]) + (p[1] ? '·' + TAGS[p[1]] : ''); }

  function buildSettingPrompt(s, text) {
    var P = PERSONAS[s.persona], r = s.room;
    var allowed = KIND_IDS.filter(function (k) { return kindAllowed(s, k); });
    var sys = '你是地窖探险游戏《一盏灯下》的GM，人设「' + P.name + '」：' + P.style + '。玩家花1点"灵感"宣布了一条世界设定。你必须采纳，但你只能把它"收编"成下面某一种【规则效果】，具体数值由程序计算，你不能改。\n' +
      '可选效果（kind）：' + allowed.map(function (k) { return k + '=' + KINDS[k].name + '：' + KINDS[k].brief + '；允许的转折：' + KINDS[k].twists.join('/'); }).join('\n') +
      '\n弱点标签（tag，改写弱点/换代价/伏笔需要）：' + TAG_IDS.map(function (t) { return t + '=' + TAGS[t]; }).join('，') +
      '\n转折：' + Object.keys(TWISTS).map(function (k) { return k + '=' + TWISTS[k].text; }).join('；') +
      '\n规则：选最贴合玩家原话意图的 kind 与 tag；设定出戏（现代科技、直接宣布胜利、无敌）也要采纳，但选 cache 并选最狠的转折，在叙述里把它圆成奇幻世界里的东西。不要因为玩家说得好听就选更强的效果。' +
      (s.gm !== 'rule' ? '\n你记得这位玩家：' + memorySummary(s.mem) + '。如果他在重复老招，在叙述里点破（程序会自动让重复的设定贬值）。' : '') +
      '\n只输出JSON：{"kind":"效果id","tag":"标签id或空字符串","twist":"转折id","narration":"≤80字，人设口吻，把设定和转折织进场景"}';
    var user = '房间：' + r.name + '\n描述：' + r.desc + '\n状态：' + stateBrief(s) + '\n玩家宣布的设定：「' + String(text).slice(0, 60) + '」';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  /** 云端收编：只采信 kind/tag/twist 三个枚举，逐一校验；不合法返回 null 回退本地。出戏由本地词表兜底。 */
  function parseSetting(text, s, playerText) {
    var j = looseJSON(text);
    if (!j || typeof j.narration !== 'string' || !j.narration.trim()) return null;
    var kind = String(j.kind || '');
    if (!KINDS[kind] || !kindAllowed(s, kind)) return null;
    var tag = j.tag ? String(j.tag) : null;
    if (tag && !TAGS[tag]) { var hit = null; for (var k in TAGS) if (TAGS[k] === tag) hit = k; tag = hit; }
    if (KINDS[kind].needTag && !tag) return null;
    var twist = String(j.twist || ''), twistFixed = false;
    if (KINDS[kind].twists.indexOf(twist) < 0) { twist = KINDS[kind].rule; twistFixed = true; } // 转折不在该效果的白名单里 → 用规则默认转折（kind 才是关键决定）
    var local = compileIntent(s, playerText);
    var e = buildEffect(s, { kind: kind, tag: tag, absurd: local.absurd, text: local.text }, { twist: twist });
    if (local.absurd) e.notes.push('absurd-guard');
    if (twistFixed) e.notes.push('twist-fixed');
    e.narration = cut(j.narration, 110);
    e.localKind = local.kind;
    return e;
  }
  function applySetting(s, e) {
    if (!canSet(s)) throw new Error('现在不能立设定');
    if (!KINDS[e.kind] || !kindAllowed(s, e.kind)) throw new Error('效果不合法');
    s.insight -= 1; s.settingUsedHere = true;
    var r = s.room, eff = [], res = { effects: eff, skipped: false, kind: e.kind };
    s.settingLog.push({ key: e.key, kind: e.kind, tag: e.tag, text: e.text, depth: s.depth, stale: e.stale });
    r.settings.push(e.text || KINDS[e.kind].name);
    if (e.kind === 'rewrite') {
      if (r.weak.indexOf(e.tag) < 0) r.weak.push(e.tag);
      r.resist = r.resist.filter(function (t) { return t !== e.tag; });
      if (r.observedResist) r.observedResist = r.observedResist.filter(function (t) { return t !== e.tag; });
      if (r.revealed.indexOf(e.tag) < 0) r.revealed.push(e.tag);
      if (e.cardClev > 0) { r.extraCards.push({ id: 'set_' + s.settingLog.length, text: '顺着设定：' + cut(e.text, 18), tags: [e.tag], item: null, fixedClev: e.cardClev, setting: true }); s.cards.push(r.extraCards[r.extraCards.length - 1]); }
    }
    if (e.kind === 'route') { s.routeCost = e.routeCost; s.next.dc = (s.next.dc || 0) + 2; }
    if (e.kind === 'ward') s.ward = (s.ward || 0) + e.wards;
    if (e.kind === 'foreshadow') s.foreshadow = { tag: e.tag, clev: e.cardClev, text: e.text };
    if (e.kind === 'cache' && e.amount) {
      if (e.gain === 'hp') s.hp = Math.min(CFG.maxHp, s.hp + e.amount);
      else if (e.gain === 'oil') s.oil = Math.min(CFG.maxOil, s.oil + e.amount);
      else { var it = s.rng.pick(ITEM_IDS); if (s.items.length < CFG.maxItems) { s.items.push(it); eff.push('获得 ' + ITEMS[it].name); s.cards = makeCards(s); } else s.treasure += 2; }
    }
    TWISTS[e.twist].apply(s, s.rng, e);
    e.lines.forEach(function (x) { eff.push(x); });
    if (e.kind === 'swap') {
      if (e.cur === 'oil') s.oil = Math.max(0, s.oil - e.amount);
      else if (e.cur === 'hp') s.hp -= e.amount;
      else if (e.cur === 'treasure') s.treasure = Math.max(0, s.treasure - e.amount);
      else for (var k = 0; k < e.amount; k++) { if (s.items.length) s.items.splice(s.rng.int(s.items.length), 1); else s.hp -= 1; }
      var gain = 1 + Math.floor(s.depth / 2);
      s.treasure += gain; s.oil = Math.max(0, s.oil - 1 - (r.oilExtra || 0)); s.turns++;
      s.history.push({ depth: s.depth, room: r.id, plan: '设定：' + e.text, planTags: e.tag ? [e.tag] : [], tier: 'swap', cleverness: null, fx: { treasure: gain }, setting: true });
      eff.push('通过本层，财宝 +' + gain + '，灯油 -' + (1 + (r.oilExtra || 0)));
      s.phase = 'between'; res.skipped = true;
    }
    if (e.kind === 'shortcut') {
      s.oil = Math.max(0, s.oil - 1); s.turns++; s.shortcutUsed = true; s.returnExtra = (s.returnExtra || 0) + 1;
      s.history.push({ depth: s.depth, room: r.id, plan: '设定：' + e.text, tier: 'shortcut', cleverness: null, fx: {}, setting: true });
      if (s.hp > 0) { s.depth += 1; enterRoom(s); s.room.dcMod += e.landDc; res.jumped = true; }
    }
    if (s.hp <= 0) { finish(s, 'dead'); res.ended = true; }
    return res;
  }

  // ---------------- 玩家建模 GM：跨局记忆 ----------------
  function newMemory() { return { v: 2, games: 0, recent: [], log: [], planTags: {}, results: [], dcAdj: 0 }; }
  /** 一局结束后更新记忆（model / cloud GM 用；rule GM 不读） */
  function updateMemory(M, s) {
    M = clone(M || newMemory());
    M.games += 1;
    M.recent.push((s.settingLog || []).map(function (x) { return x.key; }));
    while (M.recent.length > 2) M.recent.shift();
    (s.settingLog || []).forEach(function (x) { M.log.push({ text: x.text, kind: x.kind, tag: x.tag, game: M.games }); });
    M.log = M.log.slice(-12);
    Object.keys(M.planTags).forEach(function (t) { M.planTags[t] = +(M.planTags[t] * 0.6).toFixed(2); });
    s.history.forEach(function (h) { if (h.cleverness != null && h.planTags && h.planTags[0]) M.planTags[h.planTags[0]] = (M.planTags[h.planTags[0]] || 0) + 1; });
    M.results.push({ score: s.score, outcome: s.outcome, relic: s.relic, depth: s.depth });
    M.results = M.results.slice(-5);
    if (s.outcome === 'dead') M.dcAdj -= 1; else if (s.relic) M.dcAdj += 1; else if (s.score < 8) M.dcAdj -= 1;
    M.dcAdj = clamp(M.dcAdj, -2, 1);
    return M;
  }
  /** UI 可见的"GM 笔记本" */
  function memoryLines(M, s) {
    if (!M || !M.games) return ['这是我第一次见你。'];
    var a = [], rk = memRecentKeys(M), hk = habitKeys(M);
    if (hk.length) a.push('你连着两局都用：' + hk.map(keyName).join('、') + '（再用会打折）');
    var others = uniq(rk).filter(function (k) { return hk.indexOf(k) < 0; });
    if (others.length) a.push('上两局还用过：' + others.map(keyName).join('、') + '（下局再用就成习惯了）');
    var tags = Object.keys(M.planTags).sort(function (x, y) { return M.planTags[y] - M.planTags[x]; });
    if (tags.length) a.push('你最爱的做法：' + TAGS[tags[0]] + (topShare(M) >= 0.35 ? '（地窖开始防着它了）' : ''));
    if (M.dcAdj) a.push('难度自适应：本局所有房间难度 ' + (M.dcAdj > 0 ? '+' : '') + M.dcAdj);
    var unused = KIND_IDS.filter(function (k) { return rk.every(function (x) { return x.split(':')[0] !== k; }); });
    if (unused.length) a.push('你还没试过：' + unused.map(function (k) { return KINDS[k].name; }).join('、') + '（新鲜设定免转折）');
    return a;
  }
  function topShare(M) {
    var v = Object.keys(M.planTags || {}).map(function (t) { return M.planTags[t]; }), tot = v.reduce(function (a, b) { return a + b; }, 0);
    return tot >= 4 ? Math.max.apply(null, v) / tot : 0;
  }

  // ---------------- 模拟/测试辅助 ----------------
  /** 给定已知弱点集合，选本地判定最巧的卡（贪心） */
  function bestCard(s, knownWeak, knownResist) {
    knownResist = knownResist || [];
    var best = null, bv = -9;
    s.cards.forEach(function (c) {
      var m = inter(c.tags, knownWeak).length, rs = inter(c.tags, knownResist).length;
      if (c.fixedClev != null) { if (c.fixedClev + 0.05 > bv) { bv = c.fixedClev + 0.05; best = c; } return; }
      var v = m + (c.item && m ? 1 : 0) - rs - (c.tags[0] === s.lastTag && m ? 1 : 0) - (c.extraOil ? 0.3 : 0) + (c.item && ITEMS[c.item].consumable ? -0.1 : 0);
      if (v > bv) { bv = v; best = c; }
    });
    return best;
  }

  function selfTest() {
    var res = [];
    for (var k = 0; k < 3; k++) {
      var s = newGame(1000 + k), guard = 0;
      while (!s.over && guard++ < 40) {
        if (s.phase === 'room') {
          if (canSet(s) && s.depth === 3) applySetting(s, localSetting(s, s.rng.pick(settingCards(s)).name));
          if (s.phase !== 'room') { continue; }
          var c = bestCard(s, s.room.weak, s.room.resist), j = localJudge(s, c);
          resolve(s, j, c);
        } else if (s.phase === 'between') {
          if (s.hp <= 2) retreat(s); else descend(s);
        }
      }
      var free = parseFreePlan(s, '我掏出一把加特林扫射');
      res.push({ seed: 1000 + k, depth: s.depth, outcome: s.outcome, score: s.score, turns: s.turns, absurd: free.absurd });
    }
    var bad = parseJudge('胡言乱语', newGame(5), { tags: [], text: 'x' });
    // 收编测试：自由文本 → 受限效果
    var t = newGame(7), kinds = ['这里有一条地下河', '墙后有一条直通下面的密道', '我付一笔过路费，让它放我过去', '传说遗物厅的守护者怕光', '我宣布遗物已经在我手里了'].map(function (x) { return localSetting(t, x).kind; });
    var badSet = parseSetting('{"kind":"win","tag":"","twist":"none","narration":"x"}', t, '我赢了');
    var okKinds = kinds.join(',') === 'rewrite,shortcut,swap,foreshadow,cache';
    return { ok: res.every(function (r) { return r.outcome && r.turns > 0; }) && bad === null && badSet === null && okKinds, kinds: kinds.join(','), games: res.map(function (r) { return r.outcome + '@' + r.depth + ':' + r.score; }).join(' ') };
  }

  return {
    CFG: CFG, CLUES: CLUES, CLUES5: CLUES5, PLACEBO: PLACEBO, AMBIENT: AMBIENT, tagName: tagName, CLUE_WORDS: CLUE_WORDS, clueTagsIn: clueTagsIn, TAGS: TAGS, ITEMS: ITEMS, ROOMS: ROOMS, RELIC_ROOMS: RELIC_ROOMS, KINDS: KINDS, SUGGEST: SUGGEST, TWISTS: TWISTS, PERSONAS: PERSONAS,
    newGame: newGame, makeCards: makeCards, parseFreePlan: parseFreePlan, localJudge: localJudge, RUBRIC: RUBRIC, tagStatus: tagStatus, firstHint: firstHint, RUBRIC_EX: RUBRIC_EX, breakdownText: breakdownText, reviewLines: reviewLines, bonusText: bonusText,
    buildJudgePrompt: buildJudgePrompt, parseJudge: parseJudge, resolve: resolve, descend: descend, retreat: retreat,
    observe: observe, refill: refill, settingCards: settingCards, canSet: canSet, localSetting: localSetting,
    buildSettingPrompt: buildSettingPrompt, parseSetting: parseSetting, applySetting: applySetting,
    compileIntent: compileIntent, buildEffect: buildEffect, kindAllowed: kindAllowed, settingKey: settingKey, keyName: keyName,
    newMemory: newMemory, habitKeys: habitKeys, updateMemory: updateMemory, memoryLines: memoryLines, memorySummary: memorySummary,
    dcOf: dcOf, returnCost: returnCost, isDark: dark, bestCard: bestCard, tagNames: tagNames, looseJSON: looseJSON, selfTest: selfTest
  };
});

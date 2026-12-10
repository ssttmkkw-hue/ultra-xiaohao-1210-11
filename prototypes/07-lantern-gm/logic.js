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
    returnOilPer: 3      // 回程每 3 层耗 1 油（向上取整）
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

  // ---------------- 立设定（灵感） ----------------
  var TWISTS = {
    damp:  { text: '下一层会更潮湿，灯油消耗 +1', apply: function (s) { s.next.oilExtra = (s.next.oilExtra || 0) + 1; } },
    guard: { text: '动静惊动了下面，下一层难度 +2', apply: function (s) { s.next.dc = (s.next.dc || 0) + 2; } },
    wound: { text: '代价落在你身上：生命 -1', apply: function (s) { s.hp -= 1; } },
    drain: { text: '灯焰被吸走一截：灯油 -1', apply: function (s) { s.oil = Math.max(0, s.oil - 1); } },
    toll:  { text: '地窖要收"版权费"：财宝 -3', apply: function (s) { s.treasure = Math.max(0, s.treasure - 3); } },
    lose:  { text: '你在慌乱中丢了一件物品', apply: function (s, rng) { if (s.items.length) s.items.splice(rng.int(s.items.length), 1); else s.hp -= 1; } },
    backfire: { text: '本房间有一种做法会反噬', apply: function (s, rng) {
      var r = s.room, pool = TAG_IDS.filter(function (t) { return r.weak.indexOf(t) < 0 && r.resist.indexOf(t) < 0; });
      if (pool.length) r.resist.push(rng.pick(pool));
    } }
  };
  var SETTINGS = [
    { id: 'river', name: '这里有一条地下河', addWeak: 'water', words: ['河', '水', '泉', '湖', '溪'], twists: ['damp', 'lose'] },
    { id: 'beams', name: '前人在这里搭过梯子', addWeak: 'climb', words: ['梯', '绳', '攀', '梁', '台阶'], twists: ['guard', 'wound'] },
    { id: 'fearlight', name: '这里的东西怕光', addWeak: 'light', words: ['怕光', '光', '亮', '太阳'], twists: ['drain', 'guard'] },
    { id: 'friend', name: '守在这里的家伙认识我', addWeak: 'talk', words: ['认识', '朋友', '旧识', '老乡', '亲戚', '欠我'], twists: ['toll', 'backfire'] },
    { id: 'hungry', name: '它已经饿了三天', addWeak: 'food', words: ['饿', '饥', '馋'], twists: ['wound', 'backfire'] },
    { id: 'holyground', name: '这里曾是一座神殿', addWeak: 'holy', words: ['神', '圣', '庙', '祝福', '祭'], twists: ['guard', 'toll'] },
    { id: 'oldwound', name: '它身上有一道旧伤', addWeak: 'force', words: ['伤', '弱点', '老了', '瘸', '病'], twists: ['backfire', 'wound'] },
    { id: 'cache', name: '墙缝里藏着前人的补给', gainItem: true, words: ['补给', '箱', '包裹', '宝箱', '遗物', '背包', '藏'], twists: ['guard', 'wound'] },
    { id: 'lamps', name: '墙上还有没烧完的油灯', gainOil: 3, words: ['油', '灯', '火盆', '蜡烛'], twists: ['guard', 'damp'] },
    { id: 'spring', name: '角落里有一眼疗伤的清泉', gainHp: 2, words: ['治', '疗', '休息', '恢复', '药'], twists: ['toll', 'drain'] },
    { id: 'passage', name: '这里有一条只有我知道的密道', skip: true, words: ['密道', '暗门', '捷径', '近路', '地道'], twists: ['wound', 'drain'] }
  ];
  var SETTING_BY_ID = {}; SETTINGS.forEach(function (x) { SETTING_BY_ID[x.id] = x; });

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
      history: [], log: []
    };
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
      dcMod: s.next.dc || 0, revealed: [], settings: [], tplRef: tpl.id
    };
    if (mod.addWeak && room.weak.indexOf(mod.addWeak) < 0) { room.weak.push(mod.addWeak); room.resist = room.resist.filter(function (t) { return t !== mod.addWeak; }); }
    if (mod.addResist && room.weak.indexOf(mod.addResist) < 0 && room.resist.indexOf(mod.addResist) < 0) room.resist.push(mod.addResist);
    s.next = {};
    s.room = room; s.phase = 'room'; s.settingUsedHere = false; s.observedHere = false;
    s.cards = makeCards(s);
  }
  function tplOf(room) { return ROOMS.concat(RELIC_ROOMS).filter(function (r) { return r.id === room.tplRef; })[0]; }

  function dark(s) { return s.oil <= 0; }
  function dcOf(s) { return CFG.baseDc + s.depth + (s.room.relic ? CFG.relicDc : 0) + (s.room.dcMod || 0) + (dark(s) ? CFG.darkDc : 0); }
  function returnCost(s) { return Math.ceil(s.depth / CFG.returnOilPer); }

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
    return rng.shuffle(cards);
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
    var pos = [];
    TAG_IDS.forEach(function (t) {
      var best = -1;
      KEYWORDS[t].forEach(function (w) { var p = text.indexOf(w); if (p >= 0 && (best < 0 || p < best)) best = p; });
      if (best >= 0) pos.push([best, t]);
    });
    pos.sort(function (a, b) { return a[0] - b[0]; });
    found = pos.map(function (x) { return x[1]; });
    // 未持有物品的关键词不算数
    missing.forEach(function (i) { ITEMS[i].tags.forEach(function (t) {
      var still = KEYWORDS[t].some(function (w) { return text.indexOf(w) >= 0 && ITEMS[i].words.every(function (iw) { return iw.indexOf(w) < 0 && w.indexOf(iw) < 0; }); });
      if (!still) found = found.filter(function (x) { return x !== t; });
    }); });
    var tags = usedItem ? uniq(ITEMS[usedItem].tags.concat(found)) : found;
    return { id: 'free', text: text, tags: tags, item: usedItem, free: true, missing: missing, absurd: absurd, tagCount: tags.length };
  }

  // ---------------- 本地 GM 判定 ----------------
  function localJudge(s, plan, opt) {
    opt = opt || {};
    var room = s.room, P = PERSONAS[s.persona], rng = opt.rng || s.rng;
    var tags = plan.tags.slice();
    if (plan.free && tags.length > 2) tags = tags.slice(0, 2);
    var matched = inter(tags, room.weak), resisted = inter(tags, room.resist);
    var c = matched.length + (plan.item && inter(ITEMS[plan.item].tags, room.weak).length ? 1 : 0) - resisted.length;
    var notes = [];
    if (plan.absurd) { c = 0; notes.push('absurd'); }
    if (plan.free && plan.tagCount > 3) { c -= 1; notes.push('messy'); }
    if (plan.free && P.freeBonus && plan.text.length >= 12 && matched.length) { c += P.freeBonus; notes.push('vivid'); }
    var repeated = false;
    if (s.lastTag && matched.indexOf(s.lastTag) >= 0 && tags[0] === s.lastTag) { c -= 1; repeated = true; notes.push('repeat'); }
    if (P.whim && rng.chance(P.whim)) { var d = rng.chance(0.5) ? 1 : -1; c += d; notes.push(d > 0 ? 'whim+' : 'whim-'); }
    c = clamp(c, 0, 3);
    var tpl = tplOf(room);
    var comment = rng.pick(P.judge[c]);
    if (repeated) comment = rng.pick(P.repeat) + ' ' + comment;
    if (plan.absurd) comment = '你在背包里翻了半天，并没有什么"' + plan.absurd + '"。' + comment;
    else if (plan.missing && plan.missing.length && !plan.item) comment = '你摸了摸背包——没有' + ITEMS[plan.missing[0]].name + '。' + comment;
    return {
      cleverness: c, tags: matched, resisted: resisted, notes: notes, comment: comment,
      outcomes: { full: rng.pick(tpl.full), partial: rng.pick(tpl.partial), fail: rng.pick(tpl.fail) }
    };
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
    return {
      cleverness: c, tags: uniq(tags), resisted: inter(plan.tags || [], s.room.resist), notes: guard, comment: cut(j.comment, 60),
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
    var fx = { hp: 0, oil: 0, treasure: 0, gotItem: null, lostItem: null, insight: 0, relic: false };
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
      fx.hp -= CFG.failDmg + (s.depth >= CFG.deepFrom ? CFG.deepFailDmg : 0) + (resisted ? 1 : 0);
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
    var rec = { depth: s.depth, room: room.id, plan: plan.text, planTags: plan.tags, item: plan.item, cleverness: judge.cleverness, roll: roll, bonus: bonus, dc: dc, total: total, tier: tier, fx: fx, dark: wasDark, hp: s.hp, oil: s.oil };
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

  // ---------------- 立设定 ----------------
  function settingCards(s) { // 给玩家 3 张可选
    var r = RNG.make((s.seed || 0) * 31 + s.depth * 7 + 3);
    return r.shuffle(SETTINGS).slice(0, 3);
  }
  function canSet(s) { return !s.over && s.phase === 'room' && s.insight > 0 && !s.settingUsedHere; }
  /** 本地 GM 采纳设定：cardId 或自由文本 */
  function localSetting(s, input) {
    var card = null, text = '';
    if (input && SETTING_BY_ID[input]) { card = SETTING_BY_ID[input]; text = card.name; }
    else {
      text = String(input || '').slice(0, 60);
      SETTINGS.forEach(function (x) { if (!card && x.words.some(function (w) { return text.indexOf(w) >= 0; })) card = x; });
      if (!card) card = s.rng.pick(SETTINGS.filter(function (x) { return x.addWeak; }));
    }
    var P = PERSONAS[s.persona];
    var twist = s.rng.pick(card.twists);
    if (s.persona === 'cellar' && s.rng.chance(0.3)) twist = s.rng.pick(Object.keys(TWISTS));
    return { effect: card.id, twist: twist, text: text, narration: s.rng.pick(P.accept) + '「' + text + '」——' + TWISTS[twist].text + '。' };
  }
  function buildSettingPrompt(s, text) {
    var P = PERSONAS[s.persona], r = s.room;
    var sys = '你是地窖探险游戏《一盏灯下》的GM，人设「' + P.name + '」：' + P.style + '。玩家花费1点"灵感"宣布了一条世界设定，你必须采纳，但可以加一个转折。' +
      '从下列效果中选最贴合玩家设定的一个（effect），再从转折列表中选一个（twist），并写一段≤80字的叙述，把设定和转折自然织进当前场景。' +
      '如果设定出戏（现代科技、直接宣布胜利、无敌等），也要采纳，但用最弱的效果并选最狠的转折，并在叙述里把它"圆"成奇幻世界里的东西。\n' +
      '效果：' + SETTINGS.map(function (x) { return x.id + '=' + x.name + (x.addWeak ? '（本房间新增弱点：' + TAGS[x.addWeak] + '）' : ''); }).join('；') +
      '\n转折：' + Object.keys(TWISTS).map(function (k) { return k + '=' + TWISTS[k].text; }).join('；') +
      '\n只输出JSON：{"effect":"效果id","twist":"转折id","narration":"叙述"}';
    var user = '房间：' + r.name + '\n描述：' + r.desc + '\n状态：' + stateBrief(s) + '\n玩家宣布的设定：「' + String(text).slice(0, 60) + '」';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  function parseSetting(text, s, playerText) {
    var j = looseJSON(text);
    if (!j || !SETTING_BY_ID[j.effect] || !TWISTS[j.twist] || typeof j.narration !== 'string' || !j.narration.trim()) return null;
    return { effect: j.effect, twist: j.twist, text: String(playerText || '').slice(0, 60), narration: cut(j.narration, 110) };
  }
  function applySetting(s, st) {
    if (!canSet(s)) throw new Error('现在不能立设定');
    var card = SETTING_BY_ID[st.effect];
    s.insight -= 1; s.settingUsedHere = true;
    var r = s.room, eff = [];
    r.settings.push(st.text || card.name);
    if (card.addWeak) {
      if (r.weak.indexOf(card.addWeak) < 0) r.weak.push(card.addWeak);
      r.resist = r.resist.filter(function (t) { return t !== card.addWeak; });
      if (r.revealed.indexOf(card.addWeak) < 0) r.revealed.push(card.addWeak);
      eff.push('本房间新增弱点：' + TAGS[card.addWeak]);
    }
    if (card.gainItem) { var it = s.rng.pick(ITEM_IDS); if (s.items.length < CFG.maxItems) { s.items.push(it); eff.push('获得 ' + ITEMS[it].name); } else { s.treasure += 2; eff.push('背包满，财宝 +2'); } s.cards = makeCards(s); }
    if (card.gainOil) { s.oil = Math.min(CFG.maxOil, s.oil + card.gainOil); eff.push('灯油 +' + card.gainOil); }
    if (card.gainHp) { s.hp = Math.min(CFG.maxHp, s.hp + card.gainHp); eff.push('生命 +' + card.gainHp); }
    TWISTS[st.twist].apply(s, s.rng);
    eff.push('转折：' + TWISTS[st.twist].text);
    var res = { effects: eff, skipped: false };
    if (card.skip && !r.relic) { // 密道：直接通过本房间，没有财宝
      s.oil = Math.max(0, s.oil - 1); s.turns++;
      s.history.push({ depth: s.depth, room: r.id, plan: '密道', tier: 'skip', cleverness: null, fx: {} });
      s.phase = 'between'; res.skipped = true; eff.push('经密道绕过本房间（灯油 -1，无财宝）');
    } else if (card.skip && r.relic) { r.weak.push('stealth'); eff.push('遗物厅无法绕过——但密道让潜行更容易'); }
    if (s.hp <= 0) { finish(s, 'dead'); res.ended = true; }
    return res;
  }

  // ---------------- 模拟/测试辅助 ----------------
  /** 给定已知弱点集合，选本地判定最巧的卡（贪心） */
  function bestCard(s, knownWeak, knownResist) {
    knownResist = knownResist || [];
    var best = null, bv = -9;
    s.cards.forEach(function (c) {
      var m = inter(c.tags, knownWeak).length, rs = inter(c.tags, knownResist).length;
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
          if (canSet(s) && s.depth === 3) applySetting(s, localSetting(s, s.rng.pick(settingCards(s)).id));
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
    return { ok: res.every(function (r) { return r.outcome && r.turns > 0; }) && bad === null, games: res.map(function (r) { return r.outcome + '@' + r.depth + ':' + r.score; }).join(' ') };
  }

  return {
    CFG: CFG, TAGS: TAGS, ITEMS: ITEMS, ROOMS: ROOMS, RELIC_ROOMS: RELIC_ROOMS, SETTINGS: SETTINGS, TWISTS: TWISTS, PERSONAS: PERSONAS,
    newGame: newGame, makeCards: makeCards, parseFreePlan: parseFreePlan, localJudge: localJudge,
    buildJudgePrompt: buildJudgePrompt, parseJudge: parseJudge, resolve: resolve, descend: descend, retreat: retreat,
    observe: observe, refill: refill, settingCards: settingCards, canSet: canSet, localSetting: localSetting,
    buildSettingPrompt: buildSettingPrompt, parseSetting: parseSetting, applySetting: applySetting,
    dcOf: dcOf, returnCost: returnCost, isDark: dark, bestCard: bestCard, tagNames: tagNames, looseJSON: looseJSON, selfTest: selfTest
  };
});

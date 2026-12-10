/* 夜市砍价 v2 · 纯逻辑 + 本地 AI 商贩 + 云端 prompt 构造/解析/校验（无 DOM）
 * 玩家是倒爷：本金 100 文，一晚 6 个摊位，砍价买进，夜末按行情卖给收货客。
 *
 * v2 定价机制（第二轮重做，针对"对半砍无脑强"）：
 *  - 每个商贩有隐藏底价 F，且"虚高幅度"差别很大：老实的只多报 15%，宰客的报到 2.5 倍。
 *    因此"要价的固定比例"对一个人是侮辱、对另一个人是送钱——没有一个比例对所有人都好。
 *  - 隐藏情绪：耐心（会收摊）、面子（被侮辱会涨价/翻脸关门）、心情（决定他肯不肯在底价附近成交）。
 *    数值不显示在界面上，只通过台词和动作描写流露——这就是玩家要读的信号。
 *  - 商贩嘴上的"最低价"（还价会停在这里）比真实底价高 12~28%；读懂"差一点/亏本/侮辱"的人能直接出到底价附近。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  var CFG = {
    startCash: 100,
    stalls: 6,
    nightTime: 24,          // 更漏：每次出价耗 1 刻
    floorLo: 0.35, floorHi: 0.75, // 底价 = 真实收购价 × U(lo,hi)（底价永远低于收货客出价）
    padLo: 0.12, padHi: 0.28,     // 嘴上最低价 = 底价 × (1+pad)：还价最多停在这里
    greed: 0.15,            // 成交线 R = 底价 × (1 + greed − moodK×心情 + 怒气 + 风声)；心情 −2~+2
    moodK: 0.07,            //   → 心情 +2 时几乎按底价卖，−2 时要多收 29%
    angerG: 0.12,           // 面子 < angerFace 时成交线额外上浮
    angerFace: 40,
    hitSlack: 0.05,         // 戳中软肋：成交线再降 5%（底价松动）
    insultFace: 40,         // 侮辱价：面子 −(insultFace + insultK×(阈值−出价/底价))
    insultK: 150,
    insultRaise: 0.08,      // 侮辱价：要价上涨 8%×开价（上限开价 ×1.15）
    rumorFace: 15,          // 每层风声：后续商贩面子 −15、开价 +6%、成交线 +3%
    rumorAsk: 0.06,
    rumorR: 0.03,
    repCost: 6,             // 连续同一话术：每重复一次耐心额外 −6、心情 −1
    hintChance: 0.3,        // 每句台词附带软肋暗示的概率
    askMode: 'mk',          // 'v'：开价 = 真实收购价 × U(askV)，与底价无关；'mk'：开价 = 底价 × U(mkHonest|mkPad)
    askV: [0.95, 1.5],
    mkHonest: [1.1, 1.35], mkPad: [2.0, 3.0], // 实价摊只多报一两成；宰客摊报到底价的 2~3 倍
    floorMode: 'same',      // 'type'：实价摊/宰客摊底价分布不同；'same'：同一分布 floorLo~floorHi
    floorHon: [0.55, 0.75], // 实价摊底价 = 真实收购价 × U(…)（本钱高）
    floorPad: [0.3, 0.5],   // 宰客摊底价（低价收来的货）
    valueMul: 1,            // 货值缩放（调"本金是否紧张"）
    apprNoise: 0.4,         // 行情估计误差：显示区间的中心 = 真实收购价 × U(1±noise)
    apprBand: 0.25,         // 显示区间半宽
    padIns: 0.3,            // 宰客摊脸皮厚：侮辱阈值 = 性格阈值 − 0.3（实价摊被大砍会觉得受辱）
    nearT: 0.9,             // 台词"差一点"对应 出价/底价 ≥ 0.9
    tacNoise: 0.6,          // 个人脾气：话术效果 = 性格倾向 × e^U(−0.6,0.6)（同性格的人也不一样）
    padCueTruth: 0.85       // 开场"虚报/实价"动作描写的可信度（精明的永远装实价）
  };

  var TACTICS = [
    { id: 'fault', name: '挑毛病', icon: '🔍', desc: '挑瑕疵、讲行情，有理有据地压' },
    { id: 'praise', name: '夸手艺', icon: '👍', desc: '夸货好、夸手艺，哄人舒坦' },
    { id: 'rapport', name: '套近乎', icon: '🍵', desc: '攀老乡、拉家常、聊街坊消息' },
    { id: 'walk', name: '假装要走', icon: '🚶', desc: '作势离开，逼他叫住你' },
    { id: 'cash', name: '现钱爽快', icon: '💰', desc: '现钱马上付，不磨叽' },
    { id: 'story', name: '讲故事', icon: '📖', desc: '卖惨、讲念想、讲情怀' }
  ];
  var TAC = {}; TACTICS.forEach(function (t) { TAC[t.id] = t; });
  /** 预设出价按钮（网页与 adapter 一致）：按当前要价的比例 */
  var PRESETS = [
    { id: 'p50', r: 0.5, name: '对半砍' }, { id: 'p65', r: 0.65, name: '六五折' },
    { id: 'p80', r: 0.8, name: '八折' }, { id: 'p90', r: 0.9, name: '九折' }
  ];

  // 性格：pat 耐心 / base 每轮耗耐心 / face 面子 / insT 实价摊的侮辱阈值（出价/底价 低于它就算侮辱）/ padP 虚高（宰客）概率
  //       rate 还价让步率 / bluff 台词说假话的概率 / tac 话术对路程度（≥1.2 心情+1，≤0.6 心情−1）/ cost 话术额外耗耐心 / faceCost 话术伤面子
  var PERSONAS = {
    hearty: {
      id: 'hearty', name: '爽快', pat: 70, base: 18, face: 60, insT: 0.85, padP: 0.4, rate: 0.45, bluff: 0.05,
      tac: { fault: 1.0, praise: 0.9, rapport: 1.0, walk: 1.2, cash: 1.4, story: 0.6 },
      cost: { fault: 0, praise: 0, rapport: 2, walk: 4, cash: -4, story: 6 }, faceCost: {},
      looks: ['嗓门洪亮，冲路人直招手', '袖子撸到胳膊肘，笑起来露出一颗金牙', '一边吆喝一边给隔壁递烟'],
      tic: ['哈哈，', '嗨，', '得嘞，'],
      greet: ['来来来！{g}，瞧一眼不要钱！{p}文拿走！', '兄弟好眼力，这{g}今晚就剩这一件，{p}文！', '哈哈，识货的来了！{g}，{p}文，不跟你玩虚的。'],
      insult: ['哎哟喂，你这价是来逗乐子的吧？', '兄弟，这价连个摊位钱都不够啊！', '你当我捡来的？'],
      far: ['这价我进货都不止，真的！', '再这么砍我就得倒贴了啊。', '差得远呢兄弟。'],
      near: ['嘿，差不多了，再添一点咱就成。', '咱俩就差一口气了！', '这价嘛……也不是不能谈，你再加点诚意。'],
      grudge: ['价嘛凑合，可你这话说得我不痛快。', '钱数是到了，就是跟你做买卖不得劲。'],
      floor: ['真的到底了，再少我回家没法交代。', '这是实打实的最低价，你去问问整条街。'],
      counter: ['{p}文，痛快点！', '这样，{p}文，交个朋友！', '{p}文，不能再少了！'],
      raise: ['不卖这个价了，{p}文，爱要不要！', '得，现在{p}文了，谁让你埋汰我。'],
      accept: ['成交！兄弟爽快，下回还来啊！', '得，拿走拿走，今儿个就当开张了！', '哈哈，痛快！给你包好了。'],
      walkout: ['得，不卖了不卖了！走走走！', '我不跟你耗了，爱上哪儿买上哪儿买去！'],
      closeup: ['不早了，兄弟，我收摊了啊。', '得，今儿个就到这儿，收了收了。']
    },
    shrewd: {
      id: 'shrewd', name: '精明', pat: 95, base: 18, face: 100, insT: 0.75, padP: 0.95, rate: 0.22, bluff: 0.4,
      tac: { fault: 1.3, praise: 0.5, rapport: 0.7, walk: 1.0, cash: 0.9, story: 0.4 },
      cost: { fault: 0, praise: 5, rapport: 4, walk: 3, cash: 2, story: 10 }, faceCost: {},
      looks: ['眼珠子转得飞快，手里盘着两颗核桃', '戴副圆眼镜，算盘打得噼啪响', '笑眯眯的，先把你从头到脚打量一遍'],
      tic: ['啧，', '嗯……', '呵，'],
      greet: ['客官看看，{g}，正经老货。{p}文，明码实价。', '{g}，懂行的一看就知道。{p}文。', '这位一看就是行家——{g}，{p}文，不二价。'],
      insult: ['呵，这价您还是去捡破烂吧。', '客官说笑了，这个数我听都没听过。', '您这是砍价还是砍人？'],
      far: ['这价我进货都不止啊。', '您这数，我得贴本儿。', '亏本的买卖，我可不做。'],
      near: ['您再添点，我考虑考虑。', '您这价有点意思，不过还差些。', '差一点，就差一点。'],
      grudge: ['数嘛……我得再算算，您这说法我不爱听。', '价钱好商量，您这态度可不好商量。'],
      floor: ['这已经是我的底了，真的。', '再低就是成本价了，您掂量。'],
      counter: ['{p}文，这是诚意价。', '看您是行家，{p}文。', '{p}文，不能再让了。'],
      raise: ['那这样，{p}文，您爱买不买。', '行，那我也不客气了，{p}文。'],
      accept: ['行，成交。您是会买的。', '罢了罢了，给您包上。', '这价……就当交个朋友吧。'],
      walkout: ['客官，咱们今天谈不拢，请便吧。', '您这么磨，我这生意还做不做了？收摊了。'],
      closeup: ['天不早了，小店打烊。', '今儿就到这，您明儿请早。']
    },
    moody: {
      id: 'moody', name: '情绪化', pat: 65, base: 17, face: 55, insT: 0.82, padP: 0.6, rate: 0.35, bluff: 0.2,
      tac: { fault: 0.5, praise: 1.6, rapport: 1.3, walk: 0.8, cash: 0.6, story: 1.2 },
      cost: { fault: 10, praise: -6, rapport: -3, walk: 8, cash: 6, story: 0 }, faceCost: { fault: 15 },
      looks: ['一会儿笑一会儿皱眉，跟谁赌气似的', '刚跟隔壁吵完一架，脸还红着', '哼着小曲，眉飞色舞的'],
      tic: ['哎呀！', '哼，', '唉哟，'],
      greet: ['看什么看——哦，买东西啊？{g}，{p}文！', '今儿心情好，{g}给你算{p}文！', '{g}！我亲手挑的！{p}文，爱买不买。'],
      insult: ['你什么意思？！看不起人是吧！', '气死我了，这价你也说得出口！', '我呸！'],
      far: ['这……这价我进货都不止！', '你要我喝西北风啊？', '不行，太欺负人了。'],
      near: ['哎呀你这人……再加点嘛。', '差不多差不多，你再哄哄我。', '唔，有点动心了。'],
      grudge: ['哼，价钱倒还行，我就是不高兴卖你！', '钱是够了，可我心里不舒坦！'],
      floor: ['不能再少了！真的！我发誓！', '再少我就哭给你看。'],
      counter: ['{p}文！就这么定了！', '哼，{p}文。', '{p}文，看你顺眼才给的。'],
      raise: ['气死我了！{p}文，少一文都不卖！', '涨价了！{p}文！'],
      accept: ['好好好，拿去拿去！', '你这人说话中听，成交！', '哼，便宜你了！'],
      walkout: ['不卖了！我不想看见你！', '滚滚滚，气得我头疼！'],
      closeup: ['不卖了不卖了，累死了，收摊！', '烦死了，今天不做了！']
    },
    nostalgic: {
      id: 'nostalgic', name: '念旧', pat: 95, base: 20, face: 70, insT: 0.88, padP: 0.4, rate: 0.25, bluff: 0.05,
      tac: { fault: 0.6, praise: 1.1, rapport: 1.5, walk: 0.5, cash: 0.5, story: 1.6 },
      cost: { fault: 8, praise: -2, rapport: -6, walk: 10, cash: 8, story: -4 }, faceCost: { walk: 10 },
      looks: ['头发花白，摊上摆着一张发黄的老照片', '慢悠悠地擦着货，嘴里念叨着从前', '摊子收拾得一丝不苟，像个老手艺人'],
      tic: ['唉，', '孩子，', '这个嘛，'],
      greet: ['这{g}啊，跟了我好些年了……{p}文。', '年轻人，看看这{g}，老东西了。{p}文。', '{g}，现在可不好找喽。{p}文。'],
      insult: ['孩子，东西是有分量的，别这么说话。', '唉，现在的年轻人……', '这价，是糟蹋东西了。'],
      far: ['这价我进货都不止啊，孩子。', '我也得吃饭不是？', '这个数，对不住这东西。'],
      near: ['嗯，你这价也算有心了，再添点吧。', '差不多了，差不多了。', '你这孩子，倒是实在，再添一点。'],
      grudge: ['价钱不是要紧事，孩子，我得知道它给对了人。', '数是够了，可这东西跟了我这么多年……'],
      floor: ['真的不能再少了，这是我的老本。', '这个价，我是看你顺眼才给的。'],
      counter: ['{p}文吧。', '就{p}文，你拿去好好用。', '{p}文，不能再少了。'],
      raise: ['那就{p}文，这东西不能贱卖。', '{p}文。东西有东西的分量。'],
      accept: ['好，拿去吧，好好待它。', '行，这东西跟你有缘。', '成，你这孩子我喜欢。'],
      walkout: ['唉，算了，这东西我不卖了。', '你走吧，咱们不对路。'],
      closeup: ['老了，熬不动了，收摊喽。', '天晚了，孩子，明儿再来吧。']
    },
    hurry: {
      id: 'hurry', name: '急着收摊', pat: 50, base: 14, face: 80, insT: 0.78, padP: 0.6, rate: 0.4, bluff: 0.1,
      tac: { fault: 0.9, praise: 0.6, rapport: 0.4, walk: 1.7, cash: 1.5, story: 0.5 },
      cost: { fault: 3, praise: 6, rapport: 10, walk: 0, cash: -5, story: 8 }, faceCost: {},
      looks: ['已经在往车上搬货了，一直看天', '一边打哈欠一边卷布帘', '手里攥着驴车的缰绳，脚尖朝外'],
      tic: ['快点快点，', '哎，', '赶紧的，'],
      greet: ['要就快点，{g}，{p}文，我要收摊了！', '{g}，{p}文，最后一单了啊！', '还看呢？{g}，{p}文，痛快点。'],
      insult: ['别闹了，我赶时间！', '你这价，没法谈。', '去去去，别耽误我收摊。'],
      far: ['这价我进货都不止！', '亏了亏了，不行。', '别磨了，这价真不行。'],
      near: ['再加一点就成，快点！', '行吧行吧，再加点我就卖。', '差不多了，赶紧的！'],
      grudge: ['价行，可你磨磨唧唧的我心烦。', '钱数凑合，就是你这人太磨叽。'],
      floor: ['就这价了，最低了，要不要？', '真到底了，别磨了。'],
      counter: ['{p}文，赶紧！', '{p}文，要就拿走！', '{p}文，我真要走了。'],
      raise: ['{p}文，不要拉倒！', '没空跟你闹，{p}文！'],
      accept: ['成成成，拿走！', '好嘞，收摊回家！', '行，钱给我，东西你的。'],
      walkout: ['不卖了，收摊！', '没工夫跟你耗，走了！'],
      closeup: ['到点了，收摊！', '不等了，走了走了。']
    }
  };
  var PERSONA_IDS = Object.keys(PERSONAS);
  var TELLS = ['insult', 'far', 'near', 'grudge'];

  // 情绪/开价的动作描写（台词里的"表情"）——玩家读情绪的主要信号
  var CUES = {
    padHigh: ['（眼珠一转才报的价）', '（先瞟了眼你的衣着才开口）', '（报完价自己先咳了一声）'],
    padLow: ['（价报得干脆，没一点犹豫）', '（指了指摊上写好的价签）', '（随口报了个实在价）'],
    patMid: ['（看了眼天色）', '（打了个哈欠）', '（手指敲着摊板）'],
    patLow: ['（已经开始往车上搬货了）', '（把布帘卷起一半）', '（不耐烦地挥挥手）'],
    faceHit: ['（脸一沉）', '（把货往回一收）', '（冷笑一声）'],
    faceLow: ['（脸色铁青）', '（看都不看你）'],
    moodUp: ['（笑眯眯的）', '（乐了）'],
    moodDown: ['（皱着眉）', '（撇撇嘴）']
  };
  var REPEAT = ['又来这套？', '这话你刚说过了。', '翻来覆去就这几句？', '同样的话听两遍就没味了。'];
  var REACT = {
    fault: [['说得在理……', '你倒是眼尖。', '嗯，这毛病我认。'], ['毛病？哪有什么毛病。', '鸡蛋里挑骨头。', '你懂什么。']],
    praise: [['嘿，你这话我爱听。', '算你有眼光。', '哈，过奖过奖。'], ['少来这套。', '好听话谁都会说。', '夸也没用。']],
    rapport: [['哎，咱还真是有缘。', '说起来还是半个老乡呢。', '你这人挺会聊。'], ['咱俩不熟。', '别套近乎了。', '扯这些干嘛。']],
    walk: [['哎哎，回来回来！', '别急着走嘛！', '等等，好商量！'], ['你走啊，我又没拦你。', '走不走随你。', '吓唬谁呢。']],
    cash: [['现钱？那好说。', '痛快人，我喜欢。', '有现钱就好办。'], ['有钱了不起啊。', '谁不是现钱。', '钱谁没见过。']],
    story: [['唉，听着怪心酸的。', '谁家没本难念的经。', '你这么一说……'], ['编，接着编。', '这故事我听八百回了。', '少来这一出。']]
  };

  var WEAK = {
    craft: { id: 'craft', name: '爱被夸手艺', tactic: 'praise', kw: /手艺|做工|功夫|工艺|精致|讲究/,
      hints: ['（摩挲着货）这活儿，可是我一刀一刀做出来的。', '你看这做工，现在谁还有这耐性。', '这上头的纹，我琢磨了三个晚上。'],
      hits: ['（眼睛一亮）哎，你可算说到点子上了！', '（腰板一挺）还是你识货！', '（乐得合不拢嘴）懂行！懂行！'] },
    rain: { id: 'rain', name: '怕下雨想收摊', tactic: 'walk', kw: /雨|天色|变天|收摊|晚了|打雷/,
      hints: ['（抬头看天）这天怕是要下雨……', '风有点潮啊，别是要变天。', '（嘀咕）再不收，货要淋湿了。'],
      hits: ['（慌了）哎别走别走！这天眼看要下雨了……', '（一把拉住你）等等！好商量！', '（看看天又看看你）行行行！'] },
    gossip: { id: 'gossip', name: '想打听消息', tactic: 'rapport', kw: /听说|消息|八卦|新闻|街坊|谁家/,
      hints: ['诶，你是从东头过来的？那边今晚热闹不？', '听说今晚有官差查摊，你知道不？', '最近城里有啥新鲜事没？'],
      hits: ['（凑过来）真的？快跟我说说！', '（两眼放光）哎哟，这事儿我得好好听听！', '（拉你坐下）来来来，细说细说！'] },
    soft: { id: 'soft', name: '心软', tactic: 'story', kw: /孩子|病|可怜|不容易|老娘|母亲|奶奶|穷|念想/,
      hints: ['（叹气）这年头，谁都不容易啊。', '我家闺女也跟你差不多大……', '唉，看你也是实诚人。'],
      hits: ['（眼圈一红）唉……我懂，我懂。', '（叹口气）罢了，谁还没个难处。', '（别过脸去）你别说了。'] },
    debt: { id: 'debt', name: '急缺现钱', tactic: 'cash', kw: /现钱|现金|马上付|立刻付|当场|掏钱|现在就给/,
      hints: ['（搓着手）今晚得凑够房租……', '要是能马上拿到现钱就好了。', '明早还得还人家钱呢……'],
      hits: ['（一把抓住你的手）现钱？好好好！', '（眼睛直勾勾盯着钱袋）你现在就给？', '（喜出望外）这可解了我的急！'] }
  };
  var WEAK_IDS = Object.keys(WEAK);

  var GOODS = [
    { name: '铜镜', icon: '🪞', v: 58 }, { name: '紫砂壶', icon: '🫖', v: 66 }, { name: '檀木扇', icon: '🪭', v: 42 },
    { name: '青花碗', icon: '🥣', v: 48 }, { name: '旧怀表', icon: '⏱️', v: 62 }, { name: '绣花鞋', icon: '🥿', v: 34 },
    { name: '玉坠子', icon: '📿', v: 55 }, { name: '油纸伞', icon: '☂️', v: 30 }, { name: '木雕猫', icon: '🐈', v: 38 },
    { name: '老唱片', icon: '💿', v: 44 }, { name: '铁皮青蛙', icon: '🐸', v: 28 }, { name: '风筝', icon: '🪁', v: 32 },
    { name: '鼻烟壶', icon: '🏺', v: 52 }, { name: '皮影', icon: '🎭', v: 46 }, { name: '铜铃铛', icon: '🔔', v: 36 },
    { name: '端砚', icon: '🖋️', v: 64 }
  ];
  var NAMES = ['老王', '张婶', '刘麻子', '赵老三', '孙大姐', '钱掌柜', '周瘸子', '吴阿婆', '郑胖子', '冯师傅', '陈二嫂', '褚老头', '卫小哥', '蒋大爷', '沈姑娘', '韩老板'];
  var AVATARS = ['👴', '👵', '🧔', '👩', '👨‍🦲', '🧓', '👨', '👩‍🦱', '🧑‍🦰', '👨‍🦳'];

  // ---------- 工具 ----------
  function fmt(s, o) { return s.replace(/\{(\w)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function cur(st) { return st.stalls[st.idx]; }
  function patLevel(m) { var f = m.pat / m.pat0; return f > 0.55 ? 2 : f > 0.3 ? 1 : 0; }
  /** 当前成交线：出价 ≥ R 就成交（隐藏） */
  function reserve(st, m) {
    var c = st.cfg;
    var g = c.greed - c.moodK * m.mood + (m.face < c.angerFace ? c.angerG : 0) + c.rumorR * m.rumor0 - (m.slack ? c.hitSlack : 0);
    return Math.max(1, Math.round(m.F * (1 + g)));
  }

  /** 每个摊主对话术的真实偏好 = 性格倾向 × 个人脾气（随机）。性格只是先验，要看他对你话术的反应才知道 */
  function tacOf(P, rng, cfg) {
    var o = {};
    TACTICS.forEach(function (t) { o[t.id] = +(P.tac[t.id] * Math.exp(cfg.tacNoise * (2 * rng() - 1))).toFixed(2); });
    return o;
  }

  // ---------- 开局 ----------
  function newGame(seed, opts) {
    opts = opts || {};
    if (seed == null) seed = Math.floor(Math.random() * 1e9);
    var rng = RNG.make(seed);
    var cfg = Object.assign({}, CFG, opts.cfg || {});
    var ps = rng.shuffle(rng.shuffle(PERSONA_IDS).concat([rng.pick(PERSONA_IDS)]));
    var goods = rng.shuffle(GOODS).slice(0, cfg.stalls);
    var names = rng.shuffle(NAMES);
    var stalls = [];
    for (var i = 0; i < cfg.stalls; i++) {
      var pid = ps[i % ps.length], P = PERSONAS[pid], g = goods[i];
      var V = Math.round(g.v * cfg.valueMul * (0.85 + 0.3 * rng()));
      var pad = rng.chance(P.padP), mr = pad ? cfg.mkPad : cfg.mkHonest, mk = mr[0] + (mr[1] - mr[0]) * rng();
      var askU = cfg.askV[0] + (cfg.askV[1] - cfg.askV[0]) * rng();
      var fr = cfg.floorMode === 'type' ? (pad ? cfg.floorPad : cfg.floorHon) : [cfg.floorLo, cfg.floorHi];
      var F = Math.max(4, Math.round(V * (fr[0] + (fr[1] - fr[0]) * rng())));
      var E = V * (1 - cfg.apprNoise + 2 * cfg.apprNoise * rng()); // 界面上的"行情估计"中心（有误差）
      var padHigh = pid === 'shrewd' ? false : (rng.chance(cfg.padCueTruth) ? pad : !pad);
      stalls.push({
        i: i, persona: pid, weakness: rng.pick(WEAK_IDS), name: names[i], avatar: rng.pick(AVATARS),
        look: rng.pick(P.looks), good: g.name, icon: g.icon, V: V, E: E, lo: Math.round(E * (1 - cfg.apprBand)), hi: Math.round(E * (1 + cfg.apprBand)),
        resale: Math.round(V * (0.9 + 0.2 * rng())), F: F, mk: mk, askU: askU, pad: pad, padHigh: padHigh, tac: tacOf(P, rng, cfg), insT: pad ? P.insT - cfg.padIns : P.insT,
        stop: Math.round(F * (1 + cfg.padLo + (cfg.padHi - cfg.padLo) * rng())),
        patMul: 0.8 + 0.4 * rng(),
        A0: null, A: null, pat: null, pat0: null, face: null, mood: 0, slack: false, rumor0: 0,
        status: 'pending', price: null, rounds: 0, tacHist: [], wkRevealed: false, log: []
      });
    }
    return { seed: seed, cfg: cfg, rng: rng, cash: cfg.startCash, time: cfg.nightTime, rumor: 0, idx: 0,
      stalls: stalls, phase: 'street', over: false,
      stats: { rounds: 0, hits: 0, walkouts: 0, closeups: 0, insults: 0, raises: 0, bought: 0, cloud: 0, fallback: 0, clamped: 0 } };
  }

  /** 走到当前摊位，开始交涉。返回开场台词事件 */
  function enterStall(st) {
    if (st.over) return null;
    var m = cur(st), P = PERSONAS[m.persona], c = st.cfg, rng = st.rng;
    m.rumor0 = st.rumor;
    m.pat0 = m.pat = Math.round(P.pat * m.patMul);
    m.face = P.face - c.rumorFace * st.rumor;
    m.A0 = m.A = Math.max(m.stop + 1, Math.round((c.askMode === 'v' ? m.V * m.askU : m.F * m.mk) * (1 + c.rumorAsk * st.rumor)));
    m.stop = Math.min(m.stop, m.A);
    m.status = 'active'; st.phase = 'haggle';
    var t = fmt(rng.pick(P.greet), { g: m.good, p: m.A }) + rng.pick(m.padHigh ? CUES.padHigh : CUES.padLow);
    if (st.rumor > 0) t = rng.pick(['（斜眼打量你）听说前头有人砍价把人气走了，不会是你吧？', '（跟隔壁使了个眼色）哦，是你啊。', '前头的事我可听说了。']) + t;
    var ev = { who: 'm', text: t, ask: m.A, src: 'local' };
    m.log.push(ev);
    return ev;
  }

  // ---------- 规则引擎：一次出价的全部后果（本地/云端共用；LLM 只能影响话术分类与台词措辞） ----------
  function resolve(st, offer, tactic, hitOverride) {
    var m = cur(st), P = PERSONAS[m.persona], c = st.cfg, rng = st.rng;
    var hit = hitOverride != null ? !!hitOverride : WEAK[m.weakness].tactic === tactic;
    var rep = m.tacHist.slice(-2).filter(function (t) { return t === tactic; }).length;
    var eff = m.tac[tactic];
    var r = offer / m.F;
    var d = { tactic: tactic, hit: hit, rep: rep, eff: eff, r: r, outcome: 'counter', counter: m.A, tell: null, floorClaim: false,
      insult: false, raised: false, moodDelta: 0, faceLoss: 0, patCost: 0, hint: null };
    // 心情
    var md = eff >= 1.2 ? 1 : eff <= 0.6 ? -1 : 0;
    if (hit) md += 2;
    if (rep >= 1) md -= 1;
    d.moodDelta = md;
    var mood = clamp(m.mood + md, -2, 2);
    // 面子
    var fl = (P.faceCost[tactic] || 0);
    if (r < m.insT) { d.insult = true; fl += c.insultFace + Math.round(c.insultK * (m.insT - r)); }
    d.faceLoss = fl;
    var face = m.face - fl;
    // 耐心
    var cost = P.base + P.cost[tactic] + c.repCost * rep - (hit ? 8 : 0);
    d.patCost = cost = Math.max(3, Math.round(cost));
    var pat = m.pat - cost;
    // 新状态下的成交线
    var tmp = { F: m.F, mood: mood, face: face, rumor0: m.rumor0, slack: m.slack || hit };
    var R = reserve(st, tmp);
    d.R = R; d.next = { mood: mood, face: face, pat: pat, slack: tmp.slack };
    if (offer >= m.A || (!d.insult && offer >= R)) { d.outcome = 'deal'; d.price = Math.min(offer, m.A); return d; }
    if (face <= 0) { d.outcome = 'walkout'; return d; }
    if (pat <= 0) { d.outcome = 'closeup'; return d; }
    // 还价
    var stop = Math.max(m.stop, R);
    if (d.insult) {
      d.raised = true;
      d.counter = Math.min(Math.round(m.A0 * 1.15), Math.round(m.A + c.insultRaise * m.A0));
      d.counter = Math.max(d.counter, m.A);
    } else {
      var k = clamp(P.rate * eff * (1 + 0.15 * mood) * (hit ? 1.6 : 1) * (P.id === 'moody' ? 0.6 + 0.8 * rng() : 0.85 + 0.3 * rng()), 0.05, 0.7);
      d.counter = Math.max(stop, Math.round(m.A - (m.A - stop) * k));
      d.counter = Math.min(d.counter, m.A);
    }
    // 台词里的"漏底"：出价相对真实底价的区域
    var tell = d.insult ? 'insult' : r < c.nearT ? 'far' : r < 1 ? 'near' : 'grudge';
    if (!d.insult && rng.chance(P.bluff)) {
      if (P.id === 'shrewd') tell = tell === 'grudge' ? 'near' : 'far';          // 精明的往"更远"里装
      else if (P.id === 'moody') tell = rng.pick(['far', 'near', 'grudge']);      // 情绪化的乱说
      else tell = tell === 'far' ? 'near' : tell === 'near' ? 'far' : tell;
    }
    d.tell = tell;
    d.floorClaim = d.counter <= stop || (P.id === 'shrewd' && rng.chance(0.3));
    if (!m.wkRevealed && !hit && rng.chance(c.hintChance)) d.hint = m.weakness;
    return d;
  }

  /** 情绪动作描写（规则生成，本地/云端都会带上，保证信号一致） */
  function emoCues(st, d) {
    var rng = st.rng, m = cur(st), n = d.next, out = [];
    if (d.insult) out.push(rng.pick(CUES.faceHit));
    else if (n.face < st.cfg.angerFace) out.push(rng.pick(CUES.faceLow));
    var f = n.pat / m.pat0;
    if (f <= 0.3) out.push(rng.pick(CUES.patLow)); else if (f <= 0.55) out.push(rng.pick(CUES.patMid));
    if (!d.insult && n.mood >= 1 && d.moodDelta > 0) out.push(rng.pick(CUES.moodUp));
    else if (n.mood <= -1 && d.moodDelta < 0) out.push(rng.pick(CUES.moodDown));
    return out.join('');
  }

  function composeLine(st, d) {
    var m = cur(st), P = PERSONAS[m.persona], rng = st.rng, parts = [];
    if (d.outcome === 'walkout') return rng.pick(CUES.faceHit) + rng.pick(P.walkout);
    if (d.outcome === 'closeup') return rng.pick(CUES.patLow) + rng.pick(P.closeup);
    if (d.outcome === 'deal') return (d.hit ? rng.pick(WEAK[m.weakness].hits) : '') + rng.pick(P.accept);
    parts.push(emoCues(st, d));
    if (d.insult) parts.push(rng.pick(P.insult));
    else if (d.rep >= 1 && rng.chance(0.75)) parts.push(rng.pick(REPEAT));
    else if (d.hit && (!m.wkRevealed || rng.chance(0.5))) parts.push(rng.pick(WEAK[m.weakness].hits));
    else parts.push(rng.pick(P.tic) + rng.pick(REACT[d.tactic][d.eff >= 1 ? 0 : 1]));
    if (!d.insult) parts.push(rng.pick(P[d.tell]));
    if (d.floorClaim && !d.raised) parts.push(rng.pick(P.floor));
    parts.push(fmt(rng.pick(d.raised ? P.raise : P.counter), { p: d.counter }));
    if (d.hint) parts.push(rng.pick(WEAK[d.hint].hints));
    return parts.join('');
  }

  /** 本地 AI 商贩：规则引擎 + 模板台词 */
  function localRespond(st, offer, tactic) {
    var d = resolve(st, offer, tactic);
    d.line = composeLine(st, d);
    return d;
  }

  // ---------- 应用决策（本地/云端统一出口，保证状态合法） ----------
  function applyDecision(st, offer, d) {
    var m = cur(st);
    st.time -= 1; st.stats.rounds++; m.rounds++; m.tacHist.push(d.tactic);
    m.log.push({ who: 'me', offer: offer, tactic: d.tactic, text: d.playerText || '' });
    if (d.hit && !m.wkRevealed) { m.wkRevealed = true; st.stats.hits++; }
    m.mood = d.next.mood; m.face = d.next.face; m.pat = d.next.pat; m.slack = d.next.slack;
    if (d.insult) st.stats.insults++;
    var res = { offer: offer, tactic: d.tactic, hit: d.hit, line: d.line, src: d.src || 'local', tell: d.tell, hint: d.hint, outcome: d.outcome };
    if (d.outcome === 'deal') {
      m.status = 'bought'; m.price = d.price; st.cash -= d.price; st.stats.bought++; res.price = d.price;
    } else if (d.outcome === 'walkout') {
      m.status = 'walked'; st.rumor++; st.stats.walkouts++;
    } else if (d.outcome === 'closeup') {
      m.status = 'closeup'; st.stats.closeups++;
    } else {
      if (d.raised) st.stats.raises++;
      m.A = d.counter; res.counter = d.counter; res.raised = d.raised;
    }
    m.log.push({ who: 'm', text: d.line, ask: m.A, src: res.src, outcome: res.outcome, hit: d.hit });
    if (res.outcome !== 'counter') finishStall(st);
    else if (st.time <= 0) { m.status = 'closed'; finishStall(st); res.outcome = 'timeout'; }
    return res;
  }

  function presetOffer(st, pid) {
    var p = PRESETS.filter(function (x) { return x.id === pid; })[0], m = cur(st);
    if (!p || !m || m.A == null) return null;
    return Math.max(1, Math.round(m.A * p.r)); // 不按钱袋截断：钱不够时界面上禁用该按钮
  }
  /** 玩家出价（本地 AI 同步处理） */
  function playerOffer(st, offer, tactic, text) {
    var err = validateOffer(st, offer, tactic); if (err) return { error: err };
    var d = localRespond(st, offer, tactic); d.src = 'local'; d.playerText = text;
    return applyDecision(st, offer, d);
  }
  function validateOffer(st, offer, tactic) {
    if (st.over || st.phase !== 'haggle') return '现在不能出价';
    if (!TAC[tactic]) return '未知话术';
    if (!(offer === Math.floor(offer)) || offer < 1) return '出价须为正整数';
    if (offer > st.cash) return '钱袋里没这么多钱';
    return null;
  }
  /** 直接按要价成交 */
  function acceptAsk(st) {
    var m = cur(st);
    if (st.phase !== 'haggle') return { error: '现在不能成交' };
    if (st.cash < m.A) return { error: '钱不够' };
    var P = PERSONAS[m.persona];
    m.status = 'bought'; m.price = m.A; st.cash -= m.A; st.stats.bought++;
    var line = st.rng.pick(P.accept);
    m.log.push({ who: 'me', text: '就按你说的价。', accept: true });
    m.log.push({ who: 'm', text: line, src: 'local', outcome: 'deal' });
    finishStall(st);
    return { outcome: 'deal', price: m.price, line: line, src: 'local' };
  }
  /** 不买了，去下一摊（不传风声） */
  function leaveStall(st) {
    var m = cur(st);
    if (m.status === 'active' || m.status === 'pending') m.status = 'skipped';
    finishStall(st);
    return { outcome: 'skip' };
  }
  function finishStall(st) {
    st.idx++;
    st.phase = 'street';
    if (st.idx >= st.stalls.length || st.time <= 0) endNight(st);
  }
  function endNight(st) {
    st.over = true; st.phase = 'over';
    for (var i = st.idx; i < st.stalls.length; i++) if (st.stalls[i].status === 'pending' || st.stalls[i].status === 'active') st.stalls[i].status = 'closed';
  }
  function settle(st) {
    var goods = st.stalls.filter(function (s) { return s.status === 'bought'; });
    var resale = goods.reduce(function (a, s) { return a + s.resale; }, 0);
    var total = st.cash + resale;
    var spent = goods.reduce(function (a, s) { return a + s.price; }, 0);
    // 溢价：成交价比真实底价多付的比例
    var over = goods.map(function (s) { return s.price / s.F - 1; });
    return { total: total, cash: st.cash, resale: resale, spent: spent, profit: total - st.cfg.startCash, bought: goods.length,
      rating: rating(total, st.cfg.startCash), overpay: over.length ? over.reduce(function (a, b) { return a + b; }, 0) / over.length : null };
  }
  var RATINGS = [
    { min: -1e9, id: 'loss', name: '亏本', desc: '交了学费。下次多听听他们话里的意思。' },
    { min: 100, id: 'even', name: '保本', desc: '没赔，但也没赚头。' },
    { min: 125, id: 'good', name: '小赚', desc: '有点倒爷的样子了。' },
    { min: 145, id: 'great', name: '好手', desc: '整条街都记住你了。' },
    { min: 165, id: 'master', name: '砍价大师', desc: '读人如读书。商贩们背后叫你"活阎王"。' }
  ];
  function rating(total, start) {
    var x = total / start * 100, r = RATINGS[0];
    for (var i = 0; i < RATINGS.length; i++) if (x >= RATINGS[i].min) r = RATINGS[i];
    return r;
  }

  // ---------- 观测（UI/机器人能看到的东西，不含隐藏数值） ----------
  function observe(st) {
    var m = cur(st);
    if (!m) return null;
    var ms = m.log.filter(function (e) { return e.who === 'm'; });
    return { idx: st.idx, cash: st.cash, time: st.time, rumor: st.rumor, good: m.good, lo: m.lo, hi: m.hi,
      look: m.look, ask: m.A, A0: m.A0, round: m.rounds, greet: ms.length ? ms[0].text : '', line: ms.length ? ms[ms.length - 1].text : '',
      asks: ms.map(function (e) { return e.ask; }), wkRevealed: m.wkRevealed ? m.weakness : null, stallsLeft: st.stalls.length - st.idx };
  }

  // ---------- 自由话术：本地关键词分类 ----------
  var KW = {
    fault: /毛病|瑕疵|裂|旧了|破|假的|仿的|不值|太贵|贵了|隔壁|别家|行情|磨损|掉漆|划痕|缺口|成色/g,
    praise: /手艺|好看|漂亮|精致|眼光|好货|讲究|地道|功夫|真好|厉害|绝了|做工|宝贝/g,
    rapport: /老乡|大哥|大姐|大叔|大爷|婶|街坊|听说|最近|生意|家里|喝|聊|熟人|朋友|八卦|消息|哪里人/g,
    walk: /走了|算了|不要了|再看看|别家看看|下次|走人|不买|去别处|告辞|下雨|变天/g,
    cash: /现钱|现金|马上付|立刻|爽快|一口价|干脆|现在就|掏钱|全要|打包|当场/g,
    story: /孩子|老娘|母亲|病|穷|小时候|我爹|奶奶|念想|回忆|纪念|求求|可怜|不容易|攒/g
  };
  function classifyText(text, fallback) {
    if (!text) return fallback || null;
    var best = null, bn = 0;
    TACTICS.forEach(function (t) { var n = (text.match(KW[t.id]) || []).length; if (n > bn) { bn = n; best = t.id; } });
    return best || fallback || null;
  }

  // ---------- 云端：prompt 构造 / 解析 / 校验 ----------
  // 云端 LLM 只负责两件事：①判断顾客这句话属于哪种话术、是否戳中软肋；②用角色口吻写回话。
  // 成交/还价数字/涨价/翻脸全部由规则引擎 resolve() 决定——LLM 改不了价格，也就不会把"读台词"的信号弄乱。
  var ZONE_TXT = { insult: '远低于你的底价——这是侮辱性的价，你很没面子，要明显表现出被冒犯',
    far: '明显低于你的底价，你要表现出"差得远/亏本"', near: '只比你的底价低一点点，你要流露"差一点就能成"',
    grudge: '其实已经够到你的底价了，但你心里不痛快（对方话术不对你胃口），要流露"价钱倒还行，可我不爽"' };
  var PERS_TXT = {
    hearty: '豪爽大方，说话直，讨厌磨叽，吃"现钱爽快"，讨厌卖惨。',
    shrewd: '精明算计，常装亏本（即使价格还行也会说"进货都不止"），只认有理有据的"挑毛病"，讨厌卖惨和套近乎。',
    moody: '情绪化，爱听好话，被挑毛病会炸毛，说话夸张，偶尔口是心非。',
    nostalgic: '念旧的老手艺人，吃"讲故事""套近乎"，讨厌吓唬（假装要走）和硬压价。',
    hurry: '急着收摊，没耐心闲聊，吃"假装要走"和"现钱"。'
  };
  // 粗判台词表达的区域（云端台词校验用）
  var ZONE_KW = {
    insult: /什么意思|欺负|笑话|侮辱|开玩笑|逗乐|捡来|捡破烂|糟蹋|糟践|叫花子|看不起|呸|砍人|没法谈|别闹|过分|离谱/,
    far: /差得远|亏本|贴本|倒贴|进货都不止|喝西北风|太低了|远着呢|骨头/,
    near: /差一点|再添|再加|差不多|一口气|有点意思|动心|就差/,
    grudge: /不痛快|不爱听|不舒坦|不高兴|心烦|不得劲|价钱倒|价倒是|价是够|数是够|钱是够/
  };
  function buildPrompt(st, offer, tactic, text) {
    var m = cur(st), P = PERSONAS[m.persona], W = WEAK[m.weakness];
    var r = offer / m.F;
    var zone = r < m.insT ? 'insult' : r < st.cfg.nearT ? 'far' : r < 1 ? 'near' : 'grudge';
    var patTxt = ['快没耐心了，想收摊', '有点不耐烦', '还有耐心'][patLevel(m)];
    var faceTxt = m.face < st.cfg.angerFace ? '被冒犯过，很没面子，憋着火' : '面子上还过得去';
    var moodTxt = m.mood >= 1 ? '心情不错' : m.mood <= -1 ? '心情不好' : '心情一般';
    var hist = m.log.slice(-6).map(function (e) {
      return e.who === 'me' ? ('顾客：出价' + (e.offer || '') + '文' + (e.text ? '，说"' + e.text + '"' : '（话术：' + (TAC[e.tactic] ? TAC[e.tactic].name : '') + '）')) : ('你：' + e.text);
    }).join('\n');
    var sys = [
      '你在一个中文夜市砍价游戏里扮演商贩「' + m.name + '」，卖「' + m.good + '」。只输出 JSON，不要任何别的文字。',
      '你的性格：' + P.name + '。' + PERS_TXT[P.id],
      '你的隐藏软肋：' + W.name + '（被戳中时语气明显软化，但绝不直接说出"软肋"二字）。',
      '你的底价（秘密，绝不能说出这个数字）：' + m.F + '文。你当前要价：' + m.A + '文。',
      '你此刻的状态：' + patTxt + '；' + faceTxt + '；' + moodTxt + '。',
      '顾客这次出价 ' + offer + ' 文，' + ZONE_TXT[zone] + '。',
      '任务：1) tactic：判断顾客这句话属于哪种话术，只能是 fault(挑毛病)/praise(夸手艺)/rapport(套近乎)/walk(假装要走)/cash(现钱爽快)/story(讲故事) 之一；',
      '2) weakness_hit：顾客是否戳中了你的软肋（true/false）；',
      '3) line：你的回话，中文口语，≤40字，符合性格，必须让人从话里听出上面"出价区域"的意思和你此刻的状态；',
      '   回话以还价结尾，新要价一律写成 {P}（程序会替换成数字），不要写任何其他数字，不要出现底价，不要说"成交"。',
      '输出格式：{"tactic":"fault","weakness_hit":false,"line":"……{P}文……"}'
    ].join('\n');
    var said = text ? text : ('（选择了话术：' + TAC[tactic].name + '——' + TAC[tactic].desc + '）');
    var user = (hist ? '此前对话：\n' + hist + '\n\n' : '') + '顾客现在出价 ' + offer + ' 文，说："' + said + '"\n请输出 JSON。';
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }

  function parseJSONLoose(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  /**
   * 解析并校验云端回复。返回决策 d 或 null（不合法 → 由调用方回退本地）。
   * 校验：tactic 在白名单；软肋命中须与真实软肋一致（话术对路，或原话含软肋关键词）；
   *       台词非空/含中文/截断；台词里的数字全部替换为规则给出的还价；成交/翻脸/收摊时改用本地台词。
   */
  function parseCloud(st, offer, chipTactic, text, raw) {
    var j = parseJSONLoose(raw);
    if (!j || typeof j !== 'object') return null;
    var tactic = String(j.tactic || '').trim();
    if (!TAC[tactic]) return null;
    var line = typeof j.line === 'string' ? j.line.replace(/[\r\n]+/g, ' ').replace(/^["“'\s]+|["”'\s]+$/g, '') : '';
    if (!line || !/[一-龥]/.test(line)) return null;
    var issues = [];
    var m = cur(st), W = WEAK[m.weakness];
    var hit = tactic === W.tactic || (!!j.weakness_hit && !!text && W.kw.test(text));
    if (j.weakness_hit && !hit) issues.push('weakness_hit 被否决');
    var d = resolve(st, offer, tactic, hit);
    d.src = 'cloud'; d.raw = raw;
    if (d.outcome !== 'counter') { d.line = composeLine(st, d); issues.push('结局由规则判定（' + d.outcome + '），用本地台词'); d.src = 'cloud+rule'; }
    else {
      if (/成交|卖给你了|拿走吧|包好了/.test(line)) { d.line = composeLine(st, d); d.src = 'cloud+rule'; issues.push('还价轮台词却说成交，改用本地台词'); d.issues = issues; return d; }
      if (line.length > 50) { line = line.slice(0, 48) + '…'; issues.push('台词截断'); }
      var hadP = /\{P\}/.test(line);
      var fixed = line.replace(/\{P\}/g, String(d.counter)).replace(/\d+/g, function (n) { return n === String(d.counter) ? n : String(d.counter); });
      if (/\d/.test(line.replace(/\{P\}/g, ''))) issues.push('台词中的数字被改写为规则还价');
      if (!hadP && fixed.indexOf(String(d.counter)) < 0) fixed += '（' + d.counter + '文）';
      // 信号兜底：LLM 台词没传达出规则给定的"出价区域"（或说反了）时，插入本地的漏底台词，保证"读台词"在云端模式下仍然成立
      //（LLM 拿到的是真实区域；它若准确表达了真实区域，就以它为准——云端商贩的"装"交给 LLM 自己按性格演）
      var P2 = PERSONAS[m.persona], r0 = offer / m.F, trueZ = d.insult ? 'insult' : r0 < st.cfg.nearT ? 'far' : r0 < 1 ? 'near' : 'grudge';
      var conv = function (z) { return ZONE_KW[z].test(line) && !TELLS.some(function (y) { return y !== z && ZONE_KW[y].test(line); }); };
      if (conv(trueZ)) d.tell = trueZ;
      var tellOk = ZONE_KW[d.insult ? 'insult' : d.tell].test(line);
      var wrong = TELLS.some(function (z) { return z !== (d.insult ? 'insult' : d.tell) && ZONE_KW[z].test(line); });
      if (!tellOk || wrong) { fixed = st.rng.pick(P2[d.insult ? 'insult' : d.tell]) + fixed; issues.push(tellOk ? '台词区域含糊，补本地漏底台词' : '台词未传达出价区域，补本地漏底台词'); }
      d.line = emoCues(st, d) + fixed;
      if (d.hint) d.line += st.rng.pick(WEAK[d.hint].hints);
    }
    d.issues = issues;
    return d;
  }

  // ---------- 机器人（smoke / selfTest 用的简单策略；完整画像在 sim/） ----------
  function botSimple(obs, mem, rng) {
    if (obs.ask > obs.cash && obs.round > 3) return { act: 'skip' };
    if (obs.ask <= obs.lo * 0.6 && obs.ask <= obs.cash) return { act: 'accept' };
    if (obs.round >= 4) return obs.ask <= obs.cash && obs.ask < obs.lo ? { act: 'accept' } : { act: 'skip' };
    var tac = TACTICS[(obs.round + obs.idx) % TACTICS.length].id;
    return { act: 'offer', offer: Math.min(obs.cash, Math.max(1, Math.round(obs.A0 * (0.6 + 0.08 * obs.round)))), tactic: tac };
  }
  /** 用 bot 自动打完整局；bot(obs, mem, rng, lastRes) → {act:'offer'|'accept'|'skip', offer, tactic} */
  function autoPlay(st, bot, botRng, maxSteps) {
    maxSteps = maxSteps || 400; var steps = 0, mem = {}, last = null;
    botRng = botRng || RNG.make(st.seed ^ 0x9e3779b9);
    while (!st.over && steps++ < maxSteps) {
      if (st.phase === 'street') { enterStall(st); mem.stall = {}; last = null; continue; }
      var a = bot(observe(st), mem, botRng, last);
      if (a.act === 'accept' && st.cash >= cur(st).A) last = acceptAsk(st);
      else if (a.act === 'offer') {
        var o = Math.max(1, Math.min(st.cash, Math.round(a.offer)));
        last = playerOffer(st, o, a.tactic || 'fault');
        if (last.error) { leaveStall(st); last = null; }
      } else { leaveStall(st); last = null; }
    }
    return { steps: steps, stuck: !st.over };
  }

  function selfTest() {
    var out = [], st;
    for (var s = 1; s <= 3; s++) {
      st = newGame(s * 7919);
      var r = autoPlay(st, botSimple);
      if (r.stuck) throw new Error('selfTest stuck');
      out.push(settle(st).total);
    }
    // 云端解析校验：LLM 不能改价格；台词里的数字被改成规则还价；垃圾回复返回 null
    var st2 = newGame(42); enterStall(st2); var m = cur(st2);
    var bad = parseCloud(st2, Math.max(1, Math.round(m.F * 0.9)), 'fault', '', '{"tactic":"fault","weakness_hit":false,"line":"好吧1文卖你，成交"}');
    var junk = parseCloud(st2, m.F, 'fault', '', 'I am a merchant');
    var ok = !!bad && bad.outcome === 'counter' && !/(^|\D)1文/.test(bad.line) && junk === null;
    return { ok: ok, totals: out, rounds: st.stats.rounds };
  }

  return {
    CFG: CFG, TACTICS: TACTICS, TAC: TAC, PRESETS: PRESETS, PERSONAS: PERSONAS, PERSONA_IDS: PERSONA_IDS, TELLS: TELLS, CUES: CUES,
    WEAK: WEAK, WEAK_IDS: WEAK_IDS, GOODS: GOODS, RATINGS: RATINGS, REACT: REACT, REPEAT: REPEAT,
    newGame: newGame, enterStall: enterStall, current: cur, observe: observe, reserve: reserve, patLevel: patLevel,
    resolve: resolve, localRespond: localRespond, applyDecision: applyDecision, validateOffer: validateOffer, presetOffer: presetOffer,
    playerOffer: playerOffer, acceptAsk: acceptAsk, leaveStall: leaveStall, settle: settle, rating: rating,
    classifyText: classifyText, buildPrompt: buildPrompt, ZONE_KW: ZONE_KW, parseCloud: parseCloud,
    botSimple: botSimple, autoPlay: autoPlay, selfTest: selfTest
  };
});

/* 夜市砍价 · 纯逻辑 + 本地 AI 商贩 + 云端 prompt 构造/解析/校验（无 DOM）
 * 玩家是倒爷：本金 100 文，一晚 6 个摊位，砍价买进，夜末按行情卖给收货客。
 * 每个商贩：隐藏底价 F、当前要价 A、耐心、性格（5 种）、隐藏软肋（5 种）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  var CFG = {
    startCash: 100,
    stalls: 6,
    nightTime: 24,          // 更漏：每轮交涉耗 1 刻（v0=30，平衡后收紧）
    rumorPat: 0.18,         // 每层风声：后续商贩耐心 -18%
    rumorAsk: 0.08,         // 每层风声：后续商贩开价 +8%
    hitMul: 2.6,            // 戳中软肋：让步倍率（v0=1.9）
    rateMul: 0.75,          // 全局让步率系数（v0=1.0）
    repMul: 0.6,            // 连续同一话术：每重复一次让步 ×0.6
    repCost: 6,             // 连续同一话术：每重复一次耐心额外 -6
    lookTruth: 0.7,         // 外貌描述与真实性格一致的概率
    hintChance: 0.3,        // 每句台词附带软肋暗示的概率
    floorLo: 0.4, floorHi: 0.8,    // 底价 = 行情 × U(lo,hi)（v0=0.45~0.75）
    askLo: 1.45, askHi: 1.9,        // 开价 = 底价 × U(lo,hi) × 性格系数
    tacPatch: null                  // 模拟用：按性格覆盖话术 [让步倍率, 耐心消耗]，如 {moody:{cash:[0.8,2]}}
  };

  var TACTICS = [
    { id: 'fault', name: '挑毛病', icon: '🔍', desc: '挑瑕疵、讲行情，有理有据地压' },
    { id: 'praise', name: '夸手艺', icon: '👍', desc: '夸货好、夸手艺，哄人舒坦' },
    { id: 'rapport', name: '套近乎', icon: '🍵', desc: '攀老乡、拉家常、聊街坊消息' },
    { id: 'walk', name: '假装要走', icon: '🚶', desc: '作势离开逼人叫住你——可能真被放走' },
    { id: 'cash', name: '现钱爽快', icon: '💰', desc: '现钱马上付，不磨叽' },
    { id: 'story', name: '讲故事', icon: '📖', desc: '卖惨、讲念想、讲情怀' }
  ];
  var TAC = {}; TACTICS.forEach(function (t) { TAC[t.id] = t; });

  // 性格参数：pat 初始耐心 / base 每轮基础耐心消耗 / rate 基础让步率（缩小差距的比例）
  // tol 成交容忍（出价离新要价多近就收）/ letGo 被"假装要走"时真放人走的概率 / bluff 说假话的概率 / askMul 开价系数
  // tac: 各话术让步倍率；cost: 各话术额外耐心消耗
  var PERSONAS = {
    hearty: {
      id: 'hearty', name: '爽快', pat: 80, base: 12, rate: 0.36, tol: 0.12, letGo: 0.25, bluff: 0.06, askMul: 0.92,
      tac: { fault: 1.1, praise: 0.9, rapport: 1.0, walk: 1.2, cash: 1.3, story: 0.7 },
      cost: { fault: 0, praise: 0, rapport: 2, walk: 4, cash: -4, story: 6 },
      looks: ['嗓门洪亮，冲路人直招手', '袖子撸到胳膊肘，笑起来露出一颗金牙', '一边吆喝一边给隔壁递烟'],
      tic: ['哈哈，', '嗨，', '得嘞，', ''],
      greet: ['来来来！{g}，瞧一眼不要钱！{p}文拿走！', '兄弟好眼力，这{g}今晚就剩这一件，{p}文！', '哈哈，识货的来了！{g}，{p}文，不跟你玩虚的。'],
      insult: ['哎哟喂，你这价是来逗乐子的吧？', '兄弟，这价连个摊位钱都不够啊！', '哈哈哈，你当我捡来的？'],
      below: ['这价我进货都不止，真的！', '再这么砍我就得倒贴了啊。', '不行不行，这个数我亏得慌。'],
      close: ['嘿，差不多了，再添一点咱就成。', '这价嘛……也不是不能谈，你再加点诚意。', '咱俩就差一口气了！'],
      floor: ['真的到底了，再少我回家没法交代。', '这是实打实的最低价，你去问问整条街。'],
      counter: ['{p}文，痛快点！', '这样，{p}文，交个朋友！', '{p}文，不能再少了！'],
      accept: ['成交！兄弟爽快，下回还来啊！', '得，拿走拿走，今儿个就当开张了！', '哈哈，痛快！给你包好了。'],
      walkout: ['得，不卖了不卖了！你这人磨叽得很，走走走！', '我不跟你耗了，爱上哪儿买上哪儿买去！'],
      letgo: ['那你慢走，有缘再见！', '行嘞，不强求，下回再来！']
    },
    shrewd: {
      id: 'shrewd', name: '精明', pat: 90, base: 11, rate: 0.22, tol: 0.03, letGo: 0.45, bluff: 0.5, askMul: 1.12,
      tac: { fault: 1.3, praise: 0.5, rapport: 0.6, walk: 1.0, cash: 0.9, story: 0.3 },
      cost: { fault: 0, praise: 5, rapport: 4, walk: 3, cash: 2, story: 10 },
      looks: ['眼珠子转得飞快，手里盘着两颗核桃', '戴副圆眼镜，算盘打得噼啪响', '笑眯眯的，先把你从头到脚打量一遍'],
      tic: ['啧，', '嗯……', '呵，', ''],
      greet: ['客官看看，{g}，正经老货。{p}文，明码实价。', '{g}，懂行的一看就知道。{p}文。', '这位一看就是行家——{g}，{p}文，不二价。'],
      insult: ['呵，这价您还是去捡破烂吧。', '客官说笑了，这个数我听都没听过。', '啧，您这是砍价还是砍人？'],
      below: ['这价我进货都不止啊。', '您这数，我得贴本儿。', '亏本的买卖，我可不做。'],
      close: ['您再添点，我考虑考虑。', '嗯……您这价有点意思，不过还差些。', '差一点，就差一点。'],
      floor: ['这已经是我的底了，真的。', '再低就是成本价了，您掂量。'],
      counter: ['{p}文，这是诚意价。', '看您是行家，{p}文。', '{p}文，不能再让了。'],
      accept: ['行，成交。您是会买的。', '罢了罢了，给您包上。', '这价……就当交个朋友吧。'],
      walkout: ['客官，我看咱们今天谈不拢，请便吧。', '您这么磨，我这生意还做不做了？收摊了。'],
      letgo: ['那您慢走，不送。', '您请便，好货不愁卖。']
    },
    moody: {
      id: 'moody', name: '情绪化', pat: 70, base: 13, rate: 0.32, tol: 0.08, letGo: 0.35, bluff: 0.25, askMul: 1.0,
      tac: { fault: 0.5, praise: 1.6, rapport: 1.3, walk: 0.8, cash: 0.6, story: 1.2 },
      cost: { fault: 14, praise: -6, rapport: -3, walk: 8, cash: 6, story: 0 },
      looks: ['一会儿笑一会儿皱眉，跟谁赌气似的', '刚跟隔壁吵完一架，脸还红着', '哼着小曲，眉飞色舞的'],
      tic: ['哎呀！', '哼，', '唉哟，', ''],
      greet: ['看什么看——哦，买东西啊？{g}，{p}文！', '今儿心情好，{g}给你算{p}文！', '{g}！我亲手挑的！{p}文，爱买不买。'],
      insult: ['你什么意思？！看不起人是吧！', '气死我了，这价你也说得出口！', '我呸！'],
      below: ['这……这价我进货都不止！', '你要我喝西北风啊？', '不行，太欺负人了。'],
      close: ['哎呀你这人……再加点嘛。', '差不多差不多，你再哄哄我。', '唔，有点动心了。'],
      floor: ['不能再少了！真的！我发誓！', '再少我就哭给你看。'],
      counter: ['{p}文！就这么定了！', '哼，{p}文。', '{p}文，看你顺眼才给的。'],
      accept: ['好好好，拿去拿去！', '你这人说话中听，成交！', '哼，便宜你了！'],
      walkout: ['不卖了！我不想看见你！', '滚滚滚，气得我头疼！'],
      letgo: ['走就走，谁稀罕！', '哼，走吧走吧！']
    },
    nostalgic: {
      id: 'nostalgic', name: '念旧', pat: 100, base: 9, rate: 0.25, tol: 0.1, letGo: 0.15, bluff: 0.08, askMul: 1.05,
      tac: { fault: 0.6, praise: 1.1, rapport: 1.5, walk: 0.6, cash: 0.5, story: 1.6 },
      cost: { fault: 8, praise: -2, rapport: -6, walk: 10, cash: 8, story: -4 },
      looks: ['头发花白，摊上摆着一张发黄的老照片', '慢悠悠地擦着货，嘴里念叨着从前', '摊子收拾得一丝不苟，像个老手艺人'],
      tic: ['唉，', '孩子，', '这个嘛，', ''],
      greet: ['这{g}啊，跟了我好些年了……{p}文。', '年轻人，看看这{g}，老东西了。{p}文。', '{g}，现在可不好找喽。{p}文。'],
      insult: ['孩子，东西是有分量的，别这么说话。', '唉，现在的年轻人……', '这价，是糟蹋东西了。'],
      below: ['这价我进货都不止啊，孩子。', '我也得吃饭不是？', '这个数，对不住这东西。'],
      close: ['嗯，你这价也算有心了，再添点吧。', '差不多了，差不多了。', '你这孩子，倒是实在。'],
      floor: ['真的不能再少了，这是我的老本。', '这个价，我是看你顺眼才给的。'],
      counter: ['{p}文吧。', '就{p}文，你拿去好好用。', '{p}文，不能再少了。'],
      accept: ['好，拿去吧，好好待它。', '行，这东西跟你有缘。', '成，你这孩子我喜欢。'],
      walkout: ['唉，算了，这东西我不卖了。', '你走吧，咱们不对路。'],
      letgo: ['那你走好，路上慢点。', '好，缘分没到，不强求。']
    },
    hurry: {
      id: 'hurry', name: '急着收摊', pat: 60, base: 15, rate: 0.35, tol: 0.15, letGo: 0.08, bluff: 0.1, askMul: 0.95,
      tac: { fault: 0.9, praise: 0.6, rapport: 0.4, walk: 1.8, cash: 1.5, story: 0.5 },
      cost: { fault: 3, praise: 6, rapport: 10, walk: 0, cash: -5, story: 8 },
      looks: ['已经在往车上搬货了，一直看天', '一边打哈欠一边卷布帘', '手里攥着车钥匙，脚尖朝外'],
      tic: ['快点快点，', '哎，', '赶紧的，', ''],
      greet: ['要就快点，{g}，{p}文，我要收摊了！', '{g}，{p}文，最后一单了啊！', '还看呢？{g}，{p}文，痛快点。'],
      insult: ['别闹了，我赶时间！', '你这价，没法谈。', '去去去，别耽误我收摊。'],
      below: ['这价我进货都不止！', '亏了亏了，不行。', '别磨了，这价真不行。'],
      close: ['再加一点就成，快点！', '行吧行吧，再加点我就卖。', '差不多了，赶紧的！'],
      floor: ['就这价了，最低了，要不要？', '真到底了，别磨了。'],
      counter: ['{p}文，赶紧！', '{p}文，要就拿走！', '{p}文，我真要走了。'],
      accept: ['成成成，拿走！', '好嘞，收摊回家！', '行，钱给我，东西你的。'],
      walkout: ['不卖了，收摊！', '没工夫跟你耗，走了！'],
      letgo: ['那正好，我收摊了。', '走吧走吧，我也走了。']
    }
  };
  var PERSONA_IDS = Object.keys(PERSONAS);

  var WEAK = {
    craft: { id: 'craft', name: '爱被夸手艺', tactic: 'praise',
      kw: /手艺|做工|功夫|工艺|精致|讲究/,
      hints: ['（摩挲着货）这活儿，可是我一刀一刀做出来的。', '你看这做工，现在谁还有这耐性。', '这上头的纹，我琢磨了三个晚上。', '（得意地）懂行的一眼就看出门道。'],
      hits: ['（眼睛一亮）哎，你可算说到点子上了！', '（腰板一挺）还是你识货！', '（乐得合不拢嘴）懂行！懂行！'] },
    rain: { id: 'rain', name: '怕下雨想收摊', tactic: 'walk',
      kw: /雨|天色|变天|收摊|晚了|打雷/,
      hints: ['（抬头看天）这天怕是要下雨……', '风有点潮啊，别是要变天。', '（嘀咕）再不收，货要淋湿了。', '云压得这么低……'],
      hits: ['（慌了）哎别走别走！这天眼看要下雨了……', '（一把拉住你）等等！我这就要收摊，好商量！', '（看看天又看看你）行行行，再便宜点！'] },
    gossip: { id: 'gossip', name: '想打听消息', tactic: 'rapport',
      kw: /听说|消息|八卦|新闻|街坊|谁家/,
      hints: ['诶，你是从东头过来的？那边今晚热闹不？', '听说今晚有官差查摊，你知道不？', '（压低声音）你认识西街那个当铺老板不？', '最近城里有啥新鲜事没？'],
      hits: ['（凑过来）真的？快跟我说说！', '（两眼放光）哎哟，这事儿我得好好听听！', '（拉你坐下）来来来，细说细说！'] },
    soft: { id: 'soft', name: '心软', tactic: 'story',
      kw: /孩子|病|可怜|不容易|老娘|母亲|奶奶|穷|念想/,
      hints: ['（叹气）这年头，谁都不容易啊。', '我家闺女也跟你差不多大……', '（看着你的旧鞋）你也是苦出身吧？', '唉，看你也是实诚人。'],
      hits: ['（眼圈一红）唉……我懂，我懂。', '（叹口气）罢了，谁还没个难处。', '（别过脸去）你别说了，我心里不是滋味。'] },
    debt: { id: 'debt', name: '急缺现钱', tactic: 'cash',
      kw: /现钱|现金|马上付|立刻付|当场|掏钱|现在就给/,
      hints: ['（搓着手）今晚得凑够房租……', '要是能马上拿到现钱就好了。', '（瞄了眼你的钱袋）你带够钱了吧？', '明早还得还人家钱呢……'],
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
  function moodOf(m) {
    var f = m.pat / m.pat0;
    return f > 0.66 ? 3 : f > 0.4 ? 2 : f > 0.18 ? 1 : 0;
  }
  var MOOD_TXT = ['要翻脸了', '不耐烦', '有点烦', '心平气和'];

  // ---------- 开局 ----------
  function newGame(seed, opts) {
    opts = opts || {};
    if (seed == null) seed = Math.floor(Math.random() * 1e9);
    var rng = RNG.make(seed);
    var cfg = Object.assign({}, CFG, opts.cfg || {});
    var ps = rng.shuffle(PERSONA_IDS).concat([rng.pick(PERSONA_IDS)]);
    ps = rng.shuffle(ps);
    var goods = rng.shuffle(GOODS).slice(0, cfg.stalls);
    var names = rng.shuffle(NAMES);
    var stalls = [];
    for (var i = 0; i < cfg.stalls; i++) {
      var pid = ps[i % ps.length], P = PERSONAS[pid], g = goods[i];
      var V = Math.round(g.v * (0.85 + 0.3 * rng()));
      var F = Math.max(6, Math.round(V * (cfg.floorLo + (cfg.floorHi - cfg.floorLo) * rng())));
      var askBase = F * (cfg.askLo + (cfg.askHi - cfg.askLo) * rng()) * P.askMul;
      var lookP = rng.chance(cfg.lookTruth) ? pid : rng.pick(PERSONA_IDS.filter(function (x) { return x !== pid; }));
      stalls.push({
        i: i, persona: pid, weakness: rng.pick(WEAK_IDS), name: names[i], avatar: rng.pick(AVATARS),
        look: rng.pick(PERSONAS[lookP].looks), lookPersona: lookP,
        good: g.name, icon: g.icon, V: V, lo: Math.round(V * 0.9), hi: Math.round(V * 1.1),
        resale: Math.round(V * (0.9 + 0.2 * rng())), F: F, askBase: askBase,
        A0: null, A: null, pat: null, pat0: null, status: 'pending', price: null,
        rounds: 0, tacHist: [], wkRevealed: false, log: []
      });
    }
    return { seed: seed, cfg: cfg, rng: rng, cash: cfg.startCash, time: cfg.nightTime, rumor: 0, idx: 0,
      stalls: stalls, phase: 'street', over: false, stats: { rounds: 0, hits: 0, walkouts: 0, letgos: 0, bought: 0, cloud: 0, fallback: 0, clamped: 0 } };
  }

  /** 走到当前摊位，开始交涉。返回开场台词事件 */
  function enterStall(st) {
    if (st.over) return null;
    var m = cur(st), P = PERSONAS[m.persona], c = st.cfg;
    m.pat0 = m.pat = Math.max(20, Math.round(P.pat * (1 - c.rumorPat * st.rumor)));
    m.A0 = m.A = Math.max(m.F + 2, Math.round(m.askBase * (1 + c.rumorAsk * st.rumor)));
    m.status = 'active'; st.phase = 'haggle';
    var t = fmt(st.rng.pick(P.greet), { g: m.good, p: m.A });
    if (st.rumor > 0) t = st.rng.pick(['（斜眼打量你）听说前头有人砍价把人气走了，不会是你吧？', '（跟隔壁使了个眼色）哦，是你啊。', '前头的事我可听说了。']) + t;
    var ev = { who: 'm', text: t, ask: m.A, src: 'local' };
    m.log.push(ev);
    return ev;
  }

  // ---------- 话术评估（确定性部分，本地/云端共用） ----------
  function evalMove(st, offer, tactic, hitOverride) {
    var m = cur(st), P = PERSONAS[m.persona], c = st.cfg;
    var r = offer / m.F;
    var pt = c.tacPatch && c.tacPatch[P.id] && c.tacPatch[P.id][tactic];
    var eff = pt ? pt[0] : P.tac[tactic], cost = P.base + (pt ? pt[1] : P.cost[tactic]);
    var hit = hitOverride != null ? !!hitOverride : WEAK[m.weakness].tactic === tactic;
    if (hit) { eff *= c.hitMul; cost -= 8; }
    var rep = m.tacHist.slice(-2).filter(function (t) { return t === tactic; }).length;
    eff *= Math.pow(c.repMul, rep); cost += c.repCost * rep;
    if (r < 0.75) { cost += Math.round(60 * (0.75 - r)); if (r < 0.6) eff *= 0.6; }
    else if (r < 1) cost += 4;
    else cost -= 3;
    cost = Math.max(2, Math.round(cost));
    var gap = m.A - m.F;
    var maxStep = Math.ceil(gap * Math.min(0.8, P.rate * c.rateMul * eff * 1.5));
    var letGoP = (tactic === 'walk' && !hit) ? P.letGo * (r >= 1 ? 0.3 : 1) : 0;
    return { m: m, P: P, r: r, eff: eff, cost: cost, hit: hit, gap: gap, maxStep: maxStep, minCounter: Math.max(m.F, m.A - maxStep), letGoP: letGoP, rep: rep };
  }

  function trueTell(r) { return r < 0.75 ? 'insult' : r < 1 ? 'below' : 'close'; }

  // 组装台词
  function composeLine(st, d, ctx) {
    var m = ctx.m, P = ctx.P, rng = st.rng, parts = [];
    if (d.letGo) return rng.pick(P.letgo);
    if (d.walkout) return rng.pick(P.walkout);
    if (d.accept) return (ctx.hit ? rng.pick(WEAK[m.weakness].hits) : '') + rng.pick(P.accept);
    if (ctx.rep >= 1 && rng.chance(0.75)) parts.push(rng.pick(REPEAT));
    else if (ctx.hit && (!m.wkRevealed || rng.chance(0.5))) parts.push(rng.pick(WEAK[m.weakness].hits));
    else parts.push(rng.pick(P.tic) + reactLine(rng, d.tactic, ctx));
    parts.push(rng.pick(P[d.tell]));
    if (d.floorClaim) parts.push(rng.pick(P.floor));
    parts.push(fmt(rng.pick(P.counter), { p: d.counter }));
    if (d.hint) parts.push(rng.pick(WEAK[d.hint].hints));
    return parts.join('');
  }
  var REPEAT = ['又来这套？', '这话你刚说过了。', '翻来覆去就这几句？', '（打了个哈欠）同样的话听两遍就没味了。', '换个说法行不行？'];
  var REACT = {
    fault: [['说得在理……', '你倒是眼尖。', '嗯，这毛病我认。'], ['毛病？哪有什么毛病。', '鸡蛋里挑骨头。', '你懂什么。']],
    praise: [['嘿，你这话我爱听。', '算你有眼光。', '哈，过奖过奖。'], ['少来这套。', '好听话谁都会说。', '夸也没用。']],
    rapport: [['哎，咱还真是有缘。', '说起来还是半个老乡呢。', '你这人挺会聊。'], ['咱俩不熟。', '别套近乎了。', '扯这些干嘛。']],
    walk: [['哎哎，回来回来！', '别急着走嘛！', '等等，好商量！'], ['你走啊，我又没拦你。', '走不走随你。', '吓唬谁呢。']],
    cash: [['现钱？那好说。', '痛快人，我喜欢。', '有现钱就好办。'], ['有钱了不起啊。', '谁不是现钱。', '钱谁没见过。']],
    story: [['唉，听着怪心酸的。', '谁家没本难念的经。', '你这么一说……'], ['编，接着编。', '这故事我听八百回了。', '少来这一出。']]
  };
  function reactLine(rng, tactic, ctx) {
    var good = ctx.eff >= 1.0;
    return rng.pick(REACT[tactic][good ? 0 : 1]);
  }

  // ---------- 本地 AI 商贩 ----------
  function localRespond(st, offer, tactic) {
    var ctx = evalMove(st, offer, tactic), m = ctx.m, P = ctx.P, rng = st.rng;
    var d = { tactic: tactic, hit: ctx.hit, accept: false, letGo: false, walkout: false, counter: m.A, tell: 'close', floorClaim: false, hint: null };
    if (offer >= m.A) { d.accept = true; d.tell = 'deal'; }
    else if (ctx.letGoP && rng.chance(ctx.letGoP)) { d.letGo = true; d.tell = 'letgo'; }
    else {
      var noise = P.id === 'moody' ? 0.5 + rng() : 0.8 + 0.4 * rng();
      var step = ctx.gap * Math.min(0.75, P.rate * st.cfg.rateMul * ctx.eff * noise);
      d.counter = clamp(Math.round(m.A - step), m.F, m.A);
      d.accept = offer >= m.F && (offer >= d.counter || (d.counter - offer) <= P.tol * d.counter);
      if (!d.accept && m.pat - ctx.cost <= 0) d.walkout = true;
      if (d.accept) d.tell = 'deal';
      else if (!d.walkout) {
        var tt = trueTell(ctx.r), fc = d.counter - m.F <= Math.max(1, 0.06 * m.F);
        if (P.id === 'shrewd') {
          if (tt === 'close' && rng.chance(P.bluff)) tt = 'below';
          if (!fc && rng.chance(P.bluff * 0.6)) fc = true;
        } else if (P.id === 'moody') {
          if (rng.chance(P.bluff)) tt = rng.pick(['insult', 'below', 'close']);
        } else if (rng.chance(P.bluff)) {
          if (tt === 'close') tt = 'below'; else if (tt === 'below') tt = 'close';
        }
        d.tell = tt; d.floorClaim = fc;
        if (!m.wkRevealed && !ctx.hit && rng.chance(st.cfg.hintChance)) d.hint = m.weakness;
      }
    }
    d.line = composeLine(st, d, ctx);
    return d;
  }

  // ---------- 应用决策（本地/云端统一出口，保证状态合法） ----------
  function applyDecision(st, offer, d) {
    var m = cur(st), ctx = evalMove(st, offer, d.tactic, d.hit);
    st.time -= 1; st.stats.rounds++; m.rounds++; m.tacHist.push(d.tactic);
    var you = { who: 'me', offer: offer, tactic: d.tactic, text: d.playerText || '' };
    m.log.push(you);
    if (ctx.hit && !m.wkRevealed) { m.wkRevealed = true; st.stats.hits++; }
    var res = { offer: offer, tactic: d.tactic, hit: ctx.hit, line: d.line, src: d.src || 'local', tell: d.tell, hint: d.hint, outcome: 'counter' };
    if (d.letGo) { m.status = 'letgo'; st.stats.letgos++; res.outcome = 'letgo'; }
    else if (d.accept) {
      var price = Math.min(offer, m.A);
      m.status = 'bought'; m.price = price; st.cash -= price; st.stats.bought++; res.outcome = 'deal'; res.price = price;
    } else {
      m.pat -= ctx.cost;
      if (m.pat <= 0 || d.walkout) { m.pat = 0; m.status = 'walked'; st.rumor++; st.stats.walkouts++; res.outcome = 'walkout'; }
      else { m.A = d.counter; res.counter = d.counter; }
    }
    res.mood = moodOf(m); res.patCost = ctx.cost;
    m.log.push({ who: 'm', text: d.line, ask: m.A, src: res.src, outcome: res.outcome, hit: ctx.hit });
    if (res.outcome !== 'counter') finishStall(st);
    else if (st.time <= 0) { m.status = 'closed'; finishStall(st); res.outcome = 'timeout'; }
    return res;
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
    m.status = 'bought'; m.price = m.A; st.cash -= m.A; st.stats.bought++; st.time -= 0;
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
    // "砍价效率"：成交价在 [底价, 开价] 区间的位置，0=砍到底价，1=付了开价
    var eff = goods.map(function (s) { return (s.price - s.F) / Math.max(1, s.A0 - s.F); });
    return { total: total, cash: st.cash, resale: resale, spent: spent, profit: total - st.cfg.startCash, bought: goods.length,
      rating: rating(total, st.cfg.startCash), effMean: eff.length ? eff.reduce(function (a, b) { return a + b; }, 0) / eff.length : null };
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

  // ---------- 观测（UI/机器人能看到的东西，不含隐藏信息） ----------
  function observe(st) {
    var m = cur(st);
    if (!m) return null;
    return { idx: st.idx, cash: st.cash, time: st.time, rumor: st.rumor, good: m.good, lo: m.lo, hi: m.hi,
      look: m.look, lookPersona: m.lookPersona, ask: m.A, A0: m.A0, mood: m.pat != null ? moodOf(m) : 3, round: m.rounds,
      wkRevealed: m.wkRevealed ? m.weakness : null, stallsLeft: st.stalls.length - st.idx };
  }

  // ---------- 自由话术：本地关键词分类 ----------
  var KW = {
    fault: /毛病|瑕疵|裂|旧了|破|假的|仿的|不值|太贵|贵了|隔壁|别家|行情|磨损|掉漆|划痕|缺口|成色/g,
    praise: /手艺|好看|漂亮|精致|眼光|好货|讲究|地道|功夫|真好|厉害|绝了|做工|宝贝/g,
    rapport: /老乡|大哥|大姐|大叔|大爷|婶|街坊|听说|最近|生意|家里|喝|聊|熟人|朋友|八卦|消息|哪里人/g,
    walk: /走了|算了|不要了|再看看|别家看看|下次|走人|不买|去别处|告辞/g,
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
  function buildPrompt(st, offer, tactic, text) {
    var m = cur(st), P = PERSONAS[m.persona], W = WEAK[m.weakness];
    var r = offer / m.F, zone = r < 0.75 ? '远低于你的底价（是侮辱性的价）' : r < 1 ? '略低于你的底价' : '已经不低于你的底价（可以成交）';
    var lo = Math.max(m.F, m.A - Math.ceil((m.A - m.F) * 0.8));
    var hist = m.log.slice(-6).map(function (e) {
      return e.who === 'me' ? ('顾客：出价' + (e.offer || '') + '文' + (e.text ? '，说"' + e.text + '"' : '（话术：' + (TAC[e.tactic] ? TAC[e.tactic].name : '') + '）')) : ('你：' + e.text);
    }).join('\n');
    var sys = [
      '你在一个中文夜市砍价游戏里扮演商贩「' + m.name + '」，卖「' + m.good + '」。只输出 JSON，不要任何别的文字。',
      '你的性格：' + P.name + '。' + ({
        hearty: '豪爽大方，说话直，讨厌磨叽，吃"现钱爽快"。',
        shrewd: '精明算计，常装亏本（即使价格还行也会说"进货都不止"），只认有理有据的"挑毛病"，讨厌卖惨。',
        moody: '情绪化，爱听好话，被挑毛病会炸毛，说话夸张。',
        nostalgic: '念旧的老手艺人，吃"讲故事""套近乎"，讨厌硬压价和吓唬。',
        hurry: '急着收摊，没耐心闲聊，吃"假装要走"和"现钱"。'
      })[P.id],
      '你的隐藏软肋：' + W.name + '（被戳中时会明显让步、语气软化，但绝不直接说出"软肋"二字）。',
      '你的底价（秘密，绝不能说出这个数字）：' + m.F + '文。你当前要价：' + m.A + '文。你现在的心情：' + MOOD_TXT[moodOf(m)] + '。',
      '顾客这次出价 ' + offer + ' 文，' + zone + '。',
      '任务：1) 判断顾客这句话属于哪种话术 tactic，只能是 fault(挑毛病)/praise(夸手艺)/rapport(套近乎)/walk(假装要走)/cash(现钱爽快)/story(讲故事) 之一；',
      '2) weakness_hit：顾客是否戳中了你的软肋（true/false）；',
      '3) counter：你的新要价，必须是 ' + lo + ' 到 ' + m.A + ' 之间的整数（话术不对路就少让，对路多让）；',
      '4) accept：是否按顾客出价成交（只有出价不低于底价时才可以 true）；',
      '5) line：你的回话，中文口语，≤40字，符合性格，可以夹带一点关于软肋的暗示，若不成交要在话里报出新要价 counter。价格一律用阿拉伯数字，不要说"再加七文"这类差额，不要出现底价数字。',
      '输出格式：{"tactic":"fault","weakness_hit":false,"accept":false,"counter":' + m.A + ',"line":"……"}'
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
   * 解析并校验云端回复。返回 {d, issues} 或 null（不合法 → 由调用方回退本地）。
   * 校验：tactic 在白名单；counter 为数字并夹紧到 [minCounter, A]；accept 只在出价≥底价时有效；
   *       台词非空、截断、去掉比新要价更低的数字（防止泄底/自相矛盾）；耐心/走人/放人由规则决定。
   */
  function parseCloud(st, offer, chipTactic, text, raw) {
    var j = parseJSONLoose(raw);
    if (!j || typeof j !== 'object') return null;
    var tactic = String(j.tactic || '').trim();
    if (!TAC[tactic]) return null;
    var counter = Number(j.counter);
    if (!isFinite(counter)) return null;
    var line = typeof j.line === 'string' ? j.line.replace(/[\r\n]+/g, ' ').replace(/^["“'\s]+|["”'\s]+$/g, '') : '';
    if (!line || !/[一-龥]/.test(line)) return null;
    var issues = [];
    var m = cur(st), W = WEAK[m.weakness];
    var hit = tactic === W.tactic || (!!j.weakness_hit && !!text && W.kw.test(text));
    if (j.weakness_hit && !hit) issues.push('weakness_hit 被否决');
    var ctx = evalMove(st, offer, tactic, hit), P = ctx.P;
    var d = { tactic: tactic, hit: hit, accept: false, letGo: false, walkout: false, counter: m.A, tell: 'close', floorClaim: false, hint: null, src: 'cloud', raw: raw };
    // 成交门槛与本地规则同一经济包络：出价须 ≥ 底价，且不低于"本轮最多能让到的价"减去性格容忍度
    var dealFloor = Math.max(m.F, Math.floor(ctx.minCounter * (1 - P.tol)));
    var c2 = Math.round(counter), wantsDeal = !!j.accept && offer >= dealFloor;
    if ((c2 < ctx.minCounter || c2 > m.A) && !wantsDeal) issues.push('counter ' + c2 + ' 越界→夹紧到 ' + clamp(c2, ctx.minCounter, m.A));
    d.counter = clamp(c2, ctx.minCounter, m.A);
    if (offer >= m.A) d.accept = true;
    else if (ctx.letGoP && st.rng.chance(ctx.letGoP)) d.letGo = true;
    else {
      d.accept = wantsDeal;
      if (j.accept && offer < m.F) issues.push('低于底价的成交被否决');
      else if (j.accept && !wantsDeal) issues.push('让步过快的成交被否决（需≥' + dealFloor + '）');
      if (!d.accept && offer >= m.F && offer >= d.counter) d.accept = true;
      if (!d.accept && m.pat - ctx.cost <= 0) d.walkout = true;
    }
    if (line.length > 60) { line = line.slice(0, 58) + '…'; issues.push('台词截断'); }
    if (!d.accept && !d.letGo && !d.walkout) {
      var fixed = line.replace(/\d+/g, function (n) { var x = +n; return (x < d.counter && x !== offer && x > 3) ? String(d.counter) : n; });
      if (fixed !== line) { issues.push('台词中低于要价的数字被改写'); line = fixed; }
      if (line.indexOf(String(d.counter)) < 0) line += '（' + d.counter + '文）';
    }
    d.tell = d.accept ? 'deal' : trueTell(ctx.r);
    if (d.letGo || d.walkout) { line = st.rng.pick(d.letGo ? P.letgo : P.walkout); issues.push(d.letGo ? '规则判定放人走' : '规则判定耐心耗尽'); }
    else if (j.accept && !d.accept) { line = composeLine(st, d, ctx); issues.push('成交台词作废，改用本地还价台词'); d.src = 'cloud+rule'; }
    d.line = line;
    d.issues = issues;
    return d;
  }

  // ---------- 机器人（smoke / selfTest 用的简单策略；完整画像在 sim/） ----------
  function botSimple(obs, mem, rng) {
    if (obs.ask > obs.cash && obs.round > 4) return { act: 'skip' };
    if (obs.ask <= obs.lo * 0.75 && obs.ask <= obs.cash) return { act: 'accept' };
    if (obs.mood <= 1 && obs.ask <= obs.lo && obs.ask <= obs.cash) return { act: 'accept' };
    if (obs.mood <= 1) return { act: 'skip' };
    var tac = TACTICS[(obs.round + obs.idx) % TACTICS.length].id;
    return { act: 'offer', offer: Math.min(obs.cash, Math.max(1, Math.round(obs.ask * (0.55 + 0.08 * obs.round)))), tactic: tac };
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
    var out = [];
    for (var s = 1; s <= 3; s++) {
      var st = newGame(s * 7919);
      var r = autoPlay(st, botSimple);
      var f = settle(st);
      if (r.stuck) throw new Error('selfTest stuck');
      out.push(f.total);
    }
    // 云端解析校验：越界 counter 应夹紧，低于底价的成交应被否决
    var st2 = newGame(42); enterStall(st2); var m = cur(st2);
    var bad = parseCloud(st2, Math.max(1, m.F - 5), 'fault', '', '{"tactic":"fault","weakness_hit":false,"accept":true,"counter":1,"line":"好吧1文卖你"}');
    var junk = parseCloud(st2, m.F, 'fault', '', 'I am a merchant');
    var ok = !!bad && !bad.accept && bad.counter >= m.F && junk === null;
    return { ok: ok, totals: out, rounds: st.stats.rounds };
  }

  return {
    CFG: CFG, TACTICS: TACTICS, TAC: TAC, PERSONAS: PERSONAS, PERSONA_IDS: PERSONA_IDS, WEAK: WEAK, WEAK_IDS: WEAK_IDS, GOODS: GOODS, MOOD_TXT: MOOD_TXT, RATINGS: RATINGS,
    newGame: newGame, enterStall: enterStall, current: cur, observe: observe, moodOf: moodOf,
    evalMove: evalMove, localRespond: localRespond, applyDecision: applyDecision, validateOffer: validateOffer,
    playerOffer: playerOffer, acceptAsk: acceptAsk, leaveStall: leaveStall, settle: settle, rating: rating,
    classifyText: classifyText, buildPrompt: buildPrompt, parseCloud: parseCloud,
    botSimple: botSimple, autoPlay: autoPlay, selfTest: selfTest
  };
});

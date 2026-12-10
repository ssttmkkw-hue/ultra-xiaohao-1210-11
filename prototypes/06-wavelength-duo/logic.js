/* 默契频道 · 纯逻辑（无 DOM）
 * 你和 AI 队友围绕"语义刻度"互相出题猜题。AI 在线学习你的刻度感（线性映射 a·x+b + 单词记忆），
 * 你也在摸清 AI 的脑回路。本文件含：词库、AI 人设、玩家刻度模型、本地 AI 决策、云端 prompt 构造/解析/校验。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  // ---------------- 词库：24 条光谱 × 16 词（值 0=左端 100=右端；可选第三位为"歧义度"σ） ----------------
  var RAW = [
    ['cold', '冷', '热', '冰窖:2 冻手:8 寒冷:12 凉飕飕:20 凉爽:30 微凉:38 常温:50 温吞:54 微温:58 温暖:66 暖烘烘:72 闷热:80 烫手:88 滚烫:93 灼热:96 岩浆:100'],
    ['price', '便宜', '奢侈', '免费:0 白菜价:6 两元店:9 地摊货:13 实惠:24 打折:30:12 平价:33 大众:44 中档:52 小贵:62 轻奢:72 高档:80 名牌:84:10 奢华:90 天价:96 私人飞机:99'],
    ['noise', '安静', '吵闹', '真空:0 寂静:4 图书馆:8 深夜:12 耳语:16 微风:22 轻声:26 办公室:40 咖啡馆:48 下课:68 菜市场:78 广场舞:82 装修:88 演唱会:92 鞭炮:95 喷气机:99'],
    ['cute', '可爱', '吓人', '奶猫:3 婴儿笑:5 毛绒熊:8 柯基:10 仓鼠:13 企鹅:16 鹦鹉:25 刺猬:30 青蛙:40:12 恐龙:55:14 小丑:62:18 蛇:72 蜘蛛:76:12 鳄鱼:80 鬼屋:88 僵尸:92'],
    ['speed', '慢', '快', '蜗牛:3 树懒:5 乌龟:8 老牛:15 散步:25 公交:40 骑车:46 外卖小哥:62:12 汽车:60 高铁:82 猎豹:86 飞机:90 闪电:95 火箭:96 光速:100 排队:10'],
    ['size', '小', '大', '原子:0 细菌:3 米粒:6 蚂蚁:8 硬币:15 苹果:25 小狗:32 西瓜:36 冰箱:50 汽车:58 房子:65 大象:68 鲸鱼:78 高楼:80 大山:88 地球:95'],
    ['soft', '软', '硬', '云朵:1 棉花:3 枕头:8 果冻:10 豆腐:12 面包:22 年糕:30:12 橡皮:36 皮革:50 苹果:55 饼干:60 木头:72 骨头:78 石头:88 钢铁:93 钻石:99'],
    ['thrill', '无聊', '刺激', '看墙:2 排队:5 开会:8 等电梯:10 晒太阳:25 散步:30 看书:40:12 考试:45:16 逛街:50 打游戏:62 漂流:72 鬼屋:78 赛车:85 过山车:88 蹦极:95 跳伞:96'],
    ['era', '古老', '现代', '恐龙:0 甲骨文:5 青铜器:10 竹简:13 长城:18 唐诗:25 毛笔:30 算盘:38 蒸汽机:45 黑白电视:55 磁带:62 诺基亚:70 电动车:82 智能手机:85 人工智能:95 元宇宙:98'],
    ['taste', '难吃', '好吃', '鲱鱼罐头:2 黑暗料理:5 中药:8 隔夜饭:25 苦瓜:30:16 压缩饼干:35 食堂饭:38:12 白开水:45 馒头:52 泡面:60:10 煎饼:68 饺子:78 小龙虾:85 烤鸭:86 火锅:88 妈妈的菜:95'],
    ['hard', '简单', '困难', '一加一:0 呼吸:2 刷牙:8 煮泡面:12 骑自行车:25 做饭:35 开车:40 背单词:45 学游泳:48 考驾照:55 写论文:72 考研:75 微积分:82 学外语:66:12 登珠峰:92 证明猜想:98'],
    ['rare', '普通', '稀有', '空气:0 砖头:5 麻雀:8 硬币:10 白T恤:12 自行车:20 彩虹:55 双黄蛋:60 流星:70 四叶草:75 极光:80 熊猫:82 钻石:85 白孔雀:88 陨石:90 独角兽:100'],
    ['gentle', '温柔', '凶狠', '抱抱:3 春风:5 棉被:8 外婆:10 小绵羊:12 护士:22 猫:35:14 老师:40:12 门卫大爷:48 交警:50 班主任:55:12 教练:60 狼:82 狮子:85 恶霸:92 暴君:95'],
    ['weight', '轻', '重', '空气:0 泡泡:1 羽毛:2 纸片:5 鸡蛋:18 苹果:22 书包:45 西瓜:50 行李箱:62 铁块:70 冰箱:78 钢琴:82 汽车:88 大象:92 卡车:94 大山:100'],
    ['wet', '干', '湿', '沙漠:0 饼干:6 粉笔:8 晒干的衣服:15 面包:22 土地:35:12 苹果:55 果冻:65 雾:68 青苔:72 稀饭:78 湿巾:85 雨天:80 落汤鸡:92 泳池:96 大海:100'],
    ['danger', '无害', '危险', '泡泡:1 棉签:2 枕头:3 橡皮:6 楼梯:18:12 自行车:25 剪刀:40 火柴:45 菜刀:55 摩托车:60 野猪:72 毒蛇:85 鲨鱼:88 雷电:90 火山:94 核弹:100'],
    ['smell', '臭', '香', '下水道:1 臭袜子:3 鱼市场:8 汗味:10 臭豆腐:15:16 螺蛳粉:25:18 榴莲:30:22 白开水:50 新书:62 雨后泥土:65:12 洗衣粉:70 咖啡:80 烤面包:85 蛋糕:88 栀子花:90 香水:92:12'],
    ['smooth', '粗糙', '光滑', '砂纸:2 仙人掌:5 树皮:8 粗麻布:12 水泥地:20 牛仔布:30 毛巾:35 木桌:45 纸张:55 皮肤:62 鸡蛋:75 鹅卵石:80 丝绸:92 玻璃:95 冰面:96 镜面:98'],
    ['romance', '平淡', '浪漫', '账单:2 报表:3 写作业:8 菜市场:15 地铁:18 早饭:25 雨伞:40:14 散步:50:12 看电影:60 海边:75 晚霞:78 流星雨:85 玫瑰:88 情书:90 烛光晚餐:92 求婚:98'],
    ['strong', '弱', '强', '婴儿:5 小草:8 病猫:10 纸老虎:12 老爷爷:25:12 蚂蚁:28:18 学生:40 普通人:45 警察:60 健身教练:65 举重冠军:82 大猩猩:85 坦克:90 台风:92 超人:97 黑洞:100'],
    ['bright', '暗', '亮', '黑洞:0 深夜:5 地下室:10 隧道:15 星光:18 烛光:25 月光:30 黄昏:40 阴天:45 台灯:58 手机屏幕:62 霓虹灯:70 白天:75 雪地:85 闪光灯:92 太阳:100'],
    ['mood', '悲伤', '快乐', '葬礼:0 失恋:5 分手:6 落榜:8 告别:15 加班:20 周一:28 雨天:30 发呆:48 毕业:60:18 周五:70 生日:82 放假:85 婚礼:88 团圆:90 中奖:95'],
    ['funny', '正经', '搞笑', '法庭:2 新闻联播:3 论文:8 教科书:10 开会:12 面试:15 天气预报:20 广告:50:14 冷笑话:65:16 综艺:75 猫咪视频:80 小品:85 段子:86 相声:88 表情包:90 小丑:92'],
    ['long', '短暂', '漫长', '闪电:1 眨眼:2 一秒:3 喷嚏:4 烟花:8 午睡:25 等外卖:30:12 排队:33:14 一节课:35 周末:40 电影:42 暑假:62 大学:75 一辈子:92 冰河期:98 永远:100']
  ];

  function fnv(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function hu(s) { return (fnv(s) / 4294967295) * 2 - 1; } // [-1,1] 确定性
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function c100(x) { return Math.round(clamp(x, 0, 100)); }

  var SPECTRA = RAW.map(function (r) {
    var words = r[3].split(' ').map(function (t) {
      var p = t.split(':');
      var sig = p[2] ? +p[2] : Math.round(5 + 5 * Math.abs(hu('sig' + p[0] + r[0])));
      return { w: p[0], c: +p[1], s: sig };
    });
    return { id: r[0], l: r[1], r: r[2], words: words };
  });
  var SPEC_BY_ID = {}; SPECTRA.forEach(function (s) { SPEC_BY_ID[s.id] = s; });

  // ---------------- AI 人设：自己的刻度偏差 + 词选择风格 ----------------
  var PERSONAS = {
    wen: { id: 'wen', name: '阿稳', icon: '◎', tag: '老实本分，说话留余地', a: 0.86, b: 0, quirk: 4, temp: 6, style: 'safe',
      voice: { pre: ['嗯，', '我想想…', '稳妥起见，'], sure: '这个词我挺有把握。', risky: '这个词有点冒险，你多想想。' } },
    yan: { id: 'yan', name: '小焰', icon: '✦', tag: '爱夸张，喜欢鲜明的词', a: 1.22, b: 2, quirk: 6, temp: 8, style: 'vivid',
      voice: { pre: ['来了来了！', '嘿，', '就它了——'], sure: '绝对没问题！', risky: '赌一把！' } },
    mo: { id: 'mo', name: '墨墨', icon: '❖', tag: '脑回路清奇，偏爱冷门联想', a: 1.0, b: -9, quirk: 11, temp: 10, style: 'odd',
      voice: { pre: ['唔…', '你猜我想到了什么：', '换个角度——'], sure: '这次很直白了。', risky: '这个联想有点绕。' } }
  };

  // ---------------- 平衡参数（V0=调整前，V1=调整后；sim 会两者都跑） ----------------
  var CFG_V0 = { name: 'v0', rounds: 8, goal: 20, bands: [[5, 4], [12, 3], [20, 2]], readNoise: 0.6,
    aSd: 0.25, bSd: 12, noiseSd: 11, wordMem: 0.6, decay: 0.7, guessObsW: 0.7, nudge: 8, modeling: true, split: false, cross: 0.4, uW: 1, flatGuard: false };
  var CFG_V1 = Object.assign({}, CFG_V0, { name: 'v1' }); // 平衡调整后在下方覆盖
  // >>> BALANCE V1 (由 sim 结果驱动，详见 research/06-wavelength-duo.md)
  Object.assign(CFG_V1, { goal: 22, flatGuard: true });
  // <<<
  var CFG = CFG_V1;

  function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /** AI（某人设）对某个词的位置理解。c 为词库"公认"值。 */
  function aiValC(P, specId, word, c) {
    return c100(50 + P.a * (c - 50) + P.b + P.quirk * hu(P.id + '|' + specId + '|' + word));
  }
  function aiVal(P, spec, e) { return aiValC(P, spec.id, e.w, e.c); }

  // ---------------- 玩家刻度模型（贝叶斯线性回归 y = A·x + B，x=AI理解-50，y=玩家一侧的位置-50） ----------------
  // 两套观测：r=「读法」（AI 出题轮：你把 AI 的词读到哪）；u=「用法」（玩家出题轮：你用这个词时目标实际在哪）。
  // 二者统计上不同（挑词时的离散化会让"用法"斜率更平），cfg.split=true 时分开估计、互相借 cfg.cross 的权重。
  function zs() { return { xx: 0, x: 0, n: 0, xy: 0, y: 0 }; }
  function newModel() {
    return { S: { r: zs(), u: zs() }, n: 0, words: {}, wordsR: {}, acc: 0.35, fitErr: 18, sync: 36, syncHist: [], games: 0, lastObs: [] };
  }
  function cloneModel(M) { return JSON.parse(JSON.stringify(M)); }
  function post(M, cfg, kind) {
    if (!cfg.modeling) return { A: 1, B: 0, C: [[cfg.aSd * cfg.aSd, 0], [0, cfg.bSd * cfg.bSd]] };
    var own = M.S[kind === 'r' ? 'r' : 'u'], oth = M.S[kind === 'r' ? 'u' : 'r'];
    var k = cfg.split ? cfg.cross : 1;
    function g(f) { return own[f] + k * oth[f]; }
    var s2 = cfg.noiseSd * cfg.noiseSd;
    var p00 = 1 / (cfg.aSd * cfg.aSd) + g('xx') / s2, p01 = g('x') / s2, p11 = 1 / (cfg.bSd * cfg.bSd) + g('n') / s2;
    var r0 = 1 / (cfg.aSd * cfg.aSd) + g('xy') / s2, r1 = g('y') / s2;
    var det = p00 * p11 - p01 * p01;
    var C = [[p11 / det, -p01 / det], [-p01 / det, p00 / det]];
    return { A: C[0][0] * r0 + C[0][1] * r1, B: C[1][0] * r0 + C[1][1] * r1, C: C };
  }
  function memOf(M, cfg, kind, wkey) {
    if (!wkey) return null;
    var a = M.words[wkey], b = M.wordsR[wkey];
    if (!cfg.split) return a != null && b != null ? (a + b) / 2 : a != null ? a : b;
    var own = kind === 'r' ? b : a, oth = kind === 'r' ? a : b;
    return own != null ? own : oth;
  }
  /** 预测：kind='r' 你会把这个词读到哪；kind='u' 你用这个词时目标在哪。返回 {mu, sd} */
  function predictReading(M, cfg, v, wkey, sigma, kind) {
    var p = post(M, cfg, kind), x = v - 50;
    var mu = 50 + p.A * x + p.B;
    var varM = x * x * p.C[0][0] + 2 * x * p.C[0][1] + p.C[1][1];
    var sd = Math.sqrt(varM + sigma * sigma);
    var mem = cfg.modeling && cfg.wordMem > 0 ? memOf(M, cfg, kind, wkey) : null;
    if (mem != null) { mu = cfg.wordMem * mem + (1 - cfg.wordMem) * mu; sd = Math.sqrt(0.5 * sd * sd + 16); }
    return { mu: clamp(mu, 0, 100), sd: sd };
  }
  function learn(M, cfg, kind, v, y, wkey, w) {
    w = w == null ? 1 : w;
    var pr = predictReading(M, cfg, v, wkey, 0, kind);
    var err = Math.abs(pr.mu - y);
    if (cfg.modeling) {
      var x = v - 50, yy = y - 50, S = M.S[kind];
      S.xx += w * x * x; S.x += w * x; S.n += w; S.xy += w * x * yy; S.y += w * yy; M.n++;
      var W = kind === 'r' ? M.wordsR : M.words;
      if (wkey) W[wkey] = W[wkey] == null ? Math.round(y) : Math.round(0.5 * W[wkey] + 0.5 * y);
    }
    M.lastObs.push({ k: kind, v: v, y: Math.round(y), err: Math.round(err) }); if (M.lastObs.length > 12) M.lastObs.shift();
    return err;
  }
  function updateSync(M, pts, predErr) {
    M.acc = 0.65 * M.acc + 0.35 * (pts / 4);
    if (predErr != null) M.fitErr = 0.7 * M.fitErr + 0.3 * predErr;
    M.sync = Math.round(100 * (0.55 * M.acc + 0.45 * Math.exp(-M.fitErr / 18)));
    M.syncHist.push(M.sync); if (M.syncHist.length > 80) M.syncHist.shift();
    return M.sync;
  }
  function describeModel(M, cfg, spec, who) {
    var p = post(M, cfg || CFG, 'r'); who = who || '你';
    var R = spec ? spec.r : '右端', Lp = spec ? spec.l : '左端';
    var parts = [];
    if (M.n < 2) return '还不太了解' + who + '的刻度感。';
    if (Math.abs(p.B) >= 3) parts.push('整体比我偏' + (p.B > 0 ? R : Lp) + ' ' + Math.round(Math.abs(p.B)));
    if (p.A > 1.08) parts.push('两端读得比我更极端（×' + p.A.toFixed(2) + '）');
    else if (p.A < 0.92) parts.push('两端读得比我更收敛（×' + p.A.toFixed(2) + '）');
    return parts.length ? who + '的刻度：' + parts.join('，') + '。' : who + '的刻度和我很接近。';
  }

  // ---------------- 对局 ----------------
  function scoreOf(d, cfg) { for (var i = 0; i < cfg.bands.length; i++) if (d <= cfg.bands[i][0]) return cfg.bands[i][1]; return 0; }
  function maxScore(cfg) { return cfg.rounds * cfg.bands[0][1]; }
  function rating(score, cfg) {
    var g = cfg.goal;
    if (score >= g + 8) return { grade: 'S', title: '心有灵犀', win: true };
    if (score >= g + 4) return { grade: 'A', title: '默契搭档', win: true };
    if (score >= g) return { grade: 'B', title: '合格队友', win: true };
    if (score >= g - 6) return { grade: 'C', title: '还在磨合', win: false };
    return { grade: 'D', title: '频道没对上', win: false };
  }

  function newGame(opt) {
    opt = opt || {};
    var cfg = Object.assign({}, opt.cfg || CFG);
    if (opt.modeling === false) cfg.modeling = false;
    var seed = opt.seed == null ? (Math.random() * 1e9) >>> 0 : opt.seed;
    var r = RNG.make(seed);
    var M = opt.model ? cloneModel(opt.model) : newModel();
    if (opt.model) { ['r', 'u'].forEach(function (t) { var S = M.S[t]; Object.keys(S).forEach(function (k) { S[k] *= cfg.decay; }); }); }
    M.games = (M.games || 0) + 1;
    var P = PERSONAS[opt.persona] || PERSONAS.wen;
    var specs = r.shuffle(SPECTRA).slice(0, cfg.rounds);
    var G = { seed: seed, r: r, cfg: cfg, P: P, M: M, specs: specs, round: 0, score: 0, cards: { ask: 1, band: 1 },
      used: {}, history: [], cur: null, over: false, syncStart: M.sync };
    startRound(G);
    return G;
  }
  function wkey(spec, w) { return spec.id + '|' + w; }

  function startRound(G) {
    var r = G.r, spec = G.specs[G.round];
    var type = G.round % 2 === 0 ? 'ai' : 'player';
    var cur = { n: G.round + 1, type: type, spec: spec, target: r.range(4, 96), clues: [], guess: null, src: {}, cardsUsed: [] };
    if (type === 'player') {
      // 手牌 6 词：按公认值分 6 段各抽 1，乱序展示
      var sorted = spec.words.slice().sort(function (a, b) { return a.c - b.c; });
      var hand = [], k = sorted.length / 6;
      for (var i = 0; i < 6; i++) { var seg = sorted.slice(Math.floor(i * k), Math.floor((i + 1) * k)); hand.push(r.pick(seg)); }
      cur.hand = r.shuffle(hand).map(function (e) { return handInfo(G, spec, e); });
    }
    G.cur = cur;
    return cur;
  }
  function handInfo(G, spec, e) {
    var v = aiVal(G.P, spec, e);
    var known = memOf(G.M, G.cfg, 'u', wkey(spec, e.w)) != null && G.cfg.modeling;
    var sd = predictReading(G.M, G.cfg, v, wkey(spec, e.w), e.s, 'u').sd;
    var fam = sd <= 11 ? 3 : sd <= 15 ? 2 : 1;
    return { w: e.w, c: e.c, s: e.s, v: v, fam: fam, known: known };
  }

  // ---- 自由输入词的解析（本地：字面匹配/近义回退） ----
  var MODS = [['非常', 1.3], ['特别', 1.3], ['超级', 1.35], ['极其', 1.4], ['超', 1.3], ['极', 1.4], ['很', 1.2], ['太', 1.25], ['稍微', 0.8], ['有点', 0.8], ['有些', 0.8], ['微微', 0.75], ['略', 0.8]];
  function resolveWord(G, spec, text) {
    var t = String(text || '').replace(/[\s，。！？,.!?"'“”「」]/g, '');
    if (!t) return null;
    if (t.length > 10) t = t.slice(0, 10);
    var P = G.P;
    function mk(c, sigma, kind, note, base) {
      var v = aiValC(P, spec.id, base || t, c);
      return { word: t, c: c, v: v, s: sigma, kind: kind, note: note || '', key: kind === 'exact' ? wkey(spec, t) : null };
    }
    var ex = spec.words.filter(function (e) { return e.w === t; })[0];
    if (ex) return { word: t, c: ex.c, v: aiVal(P, spec, ex), s: ex.s, kind: 'exact', note: '', key: wkey(spec, t) };
    if (t === spec.r) return mk(88, 9, 'pole', '端点词，按「很' + spec.r + '」理解');
    if (t === spec.l) return mk(12, 9, 'pole', '端点词，按「很' + spec.l + '」理解');
    if (t === '不' + spec.r) return mk(35, 12, 'pole', '按「不太' + spec.r + '」理解');
    if (t === '不' + spec.l) return mk(65, 12, 'pole', '按「不太' + spec.l + '」理解');
    for (var i = 0; i < MODS.length; i++) {
      if (t.indexOf(MODS[i][0]) === 0 && t.length > MODS[i][0].length) {
        var sub = resolveWord(G, spec, t.slice(MODS[i][0].length));
        if (sub && sub.kind !== 'unknown') {
          var c2 = clamp(50 + (sub.c - 50) * MODS[i][1], 0, 100);
          return mk(c2, sub.s + 2, 'mod', '「' + MODS[i][0] + '」+「' + sub.word + '」', sub.word);
        }
      }
    }
    // 近义回退：共享汉字最多的词
    var best = null, bs = 0;
    spec.words.forEach(function (e) {
      var sc = 0; for (var j = 0; j < t.length; j++) if (e.w.indexOf(t[j]) >= 0) sc++;
      var ratio = sc / Math.max(t.length, e.w.length);
      if (sc > 0 && ratio > bs) { bs = ratio; best = e; }
    });
    if (best) {
      var s = { word: t, c: best.c, v: aiVal(P, spec, best), s: best.s + 6, kind: 'near', note: '没学过「' + t + '」，按「' + best.w + '」理解', key: null };
      return s;
    }
    if (t.indexOf(spec.r) >= 0) return mk(80, 14, 'near', '含「' + spec.r + '」字，按偏' + spec.r + '理解');
    if (t.indexOf(spec.l) >= 0) return mk(20, 14, 'near', '含「' + spec.l + '」字，按偏' + spec.l + '理解');
    return { word: t, c: 50, v: 50, s: 28, kind: 'unknown', note: '这个词我拿不准，只能凭感觉', key: null };
  }

  // ---- AI 出题（本地） ----
  function candidates(G) {
    var cur = G.cur, spec = cur.spec;
    return spec.words.filter(function (e) { return !G.used[wkey(spec, e.w)]; }).map(function (e) {
      var v = aiVal(G.P, spec, e), k = wkey(spec, e.w);
      var pr = predictReading(G.M, G.cfg, v, k, e.s, 'r');
      return { e: e, v: v, key: k, mu: pr.mu, sd: pr.sd };
    });
  }
  function styleBonus(G, cd) {
    var st = G.P.style;
    if (st === 'safe') return -0.06 * cd.sd;
    if (st === 'vivid') return 0.012 * Math.abs(cd.v - 50);
    return 0.9 * hu('odd' + G.seed + cd.key); // 墨墨：每局不同的"偏爱"
  }
  function aiClueLocal(G) {
    var cur = G.cur, T = cur.target, tau = G.P.temp;
    var cs = candidates(G);
    var pick = G.r.weighted(cs, function (cd) {
      var loss = (cd.mu - T) * (cd.mu - T) + 0.5 * cd.sd * cd.sd;
      return Math.exp(-loss / (2 * tau * tau) + styleBonus(G, cd));
    });
    var line = pickLine(G, pick.sd > 13 ? 'risky' : 'sure');
    return { word: pick.e.w, v: pick.v, s: pick.e.s, c: pick.e.c, mu: Math.round(pick.mu), sd: pick.sd, key: pick.key, line: line };
  }
  function pickLine(G, kind) { var V = G.P.voice; return G.r.pick(V.pre) + V[kind]; }
  function setAIClue(G, clue, src) {
    G.cur.clues = [clue]; G.cur.src.clue = src; G.used[clue.key || ('x|' + clue.word)] = 1;
  }
  /** 技能卡「追问」：AI 再给一个词（与第一个词一起框住目标） */
  function askSecond(G) {
    if (!G.cards.ask || !G.cur || G.cur.clues.length !== 1) return null;
    G.cards.ask = 0; G.cur.cardsUsed.push('ask');
    if (G.cur.type === 'player') return { pending: true };
    var c1 = G.cur.clues[0], T = G.cur.target;
    var cs = candidates(G).filter(function (cd) { return cd.e.w !== c1.word; });
    var best = null, bl = 1e9;
    cs.forEach(function (cd) {
      var l = Math.pow((c1.mu + cd.mu) / 2 - T, 2) + (c1.sd * c1.sd + cd.sd * cd.sd) / 4 + 2 * Math.abs(G.r() * G.P.quirk);
      if (l < bl) { bl = l; best = cd; }
    });
    var c2 = { word: best.e.w, v: best.v, s: best.e.s, c: best.e.c, mu: Math.round(best.mu), sd: best.sd, key: best.key };
    G.cur.clues.push(c2); G.used[c2.key] = 1;
    return c2;
  }
  /** 技能卡「对表」：AI 出题轮——公布把握度与修正方向；玩家出题轮——先看 AI 的猜测与不确定度，可修正一次 */
  function useBand(G) {
    if (!G.cards.band || !G.cur) return null;
    G.cards.band = 0; G.cur.cardsUsed.push('band');
    if (G.cur.type === 'ai') {
      var c = G.cur.clues, mu = c.reduce(function (s, x) { return s + x.mu; }, 0) / c.length;
      var sd = c.reduce(function (s, x) { return s + x.sd; }, 0) / c.length;
      var hint = Math.round((G.cur.target - mu) / 5) * 5;
      G.cur.band = { sd: Math.round(sd), hint: hint, mu: Math.round(mu) };
      return G.cur.band;
    }
    // 玩家出题轮：若 AI 已给出猜测，立即公布猜测与不确定度；否则等 AI 猜完再公布
    G.cur.band = G.cur.guess != null ? { guess: G.cur.guess, sd: (G.cur.aiMeta && G.cur.aiMeta.sd) || 12 } : { pending: true };
    return G.cur.band;
  }
  function bandText(G) {
    var b = G.cur.band, spec = G.cur.spec; if (!b || b.pending) return '';
    if (G.cur.type === 'ai') {
      var dir = b.hint === 0 ? '就按你的直觉读' : ('按我对你的了解，目标比你的直觉读法偏' + (b.hint > 0 ? spec.r : spec.l) + '约 ' + Math.abs(b.hint));
      return '把握度 ±' + b.sd + '；' + dir + '。';
    }
    return '我打算猜 ' + b.guess + '，把握 ±' + b.sd + '。要帮我往哪边挪 ' + G.cfg.nudge + ' 吗？';
  }

  // ---- 玩家出题 / AI 猜（本地） ----
  function playerGiveClue(G, words) {
    var cur = G.cur; if (cur.type !== 'player') return null;
    var max = cur.cardsUsed.indexOf('ask') >= 0 ? 2 : 1;
    var res = [];
    (Array.isArray(words) ? words : [words]).slice(0, max).forEach(function (w) {
      var x = resolveWord(G, cur.spec, w); if (x) res.push(x);
    });
    if (!res.length) return null;
    cur.clues = res;
    return res;
  }
  function aiGuessLocal(G) {
    var cur = G.cur, num = 0, den = 0, sds = [];
    cur.clues.forEach(function (cl) {
      var pr = predictReading(G.M, G.cfg, cl.v, cl.key, cl.s, 'u');
      var read = pr.mu + gauss(G.r) * cl.s * G.cfg.readNoise;
      var w = 1 / (pr.sd * pr.sd); num += read * w; den += w; sds.push(pr.sd);
    });
    var sd = Math.sqrt(1 / den);
    return { guess: c100(num / den), sd: Math.round(sd), thought: guessThought(G, sd) };
  }
  function guessThought(G, sd) {
    var cl = G.cur.clues[0];
    if (cl.kind === 'unknown') return '「' + cl.word + '」我没把握，凭感觉吧。';
    if (cl.kind === 'near') return cl.note + '。';
    var mem = G.cfg.modeling ? memOf(G.M, G.cfg, 'u', cl.key) : null;
    if (mem != null) return '上次你说「' + cl.word + '」，指的是 ' + mem + ' 附近，我记得。';
    return sd < 12 ? '我大概懂你的意思。' : '有点拿不准，按我对你的了解修正一下。';
  }
  function setAIGuess(G, g, src, meta) {
    G.cur.guess = c100(g); G.cur.src.guess = src; G.cur.aiMeta = meta || {};
    if (G.cur.band && G.cur.band.pending) { G.cur.band = { guess: G.cur.guess, sd: (meta && meta.sd) || 12 }; }
  }
  function nudge(G, dir) {
    if (!G.cur.band || G.cur.band.guess == null || G.cur.band.nudged) return G.cur.guess;
    G.cur.band.nudged = dir;
    G.cur.guess = c100(G.cur.guess + (dir > 0 ? 1 : dir < 0 ? -1 : 0) * G.cfg.nudge);
    return G.cur.guess;
  }

  // ---- 结算 ----
  function finishRound(G, playerGuess) {
    var cur = G.cur, cfg = G.cfg, spec = cur.spec, T = cur.target;
    if (cur.type === 'ai') cur.guess = c100(playerGuess);
    var d = Math.abs(cur.guess - T), pts = scoreOf(d, cfg);
    G.score += pts;
    var predErr = null, refl;
    if (cur.type === 'player') {
      // 揭晓：玩家用这些词表示了 T —— 学习
      // 两个词时目标在两词之间：用平均理解值作一条观测（不写单词记忆），避免把 A 压扁
      var vAvg = cur.clues.reduce(function (s, x) { return s + x.v; }, 0) / cur.clues.length;
      predErr = learn(G.M, cfg, 'u', vAvg, T, cur.clues.length === 1 ? cur.clues[0].key : null, cfg.uW);
      refl = reflectPlayer(G, cur.clues[0], T);
    } else {
      var avgV = cur.clues.reduce(function (s, x) { return s + x.v; }, 0) / cur.clues.length;
      var useHint = cur.band && cur.band.hint;
      var y = cur.guess - (useHint ? cur.band.hint : 0); // 扣掉 AI 给的修正，近似玩家的"直觉读法"
      // 若你的猜测几乎不随我的词变化（比如总猜中间），这些观测不可信——降权
      var gh = (G.M.gHist = G.M.gHist || []); gh.push(cur.guess); if (gh.length > 6) gh.shift();
      var gm = gh.reduce(function (s, x) { return s + x; }, 0) / gh.length;
      var gsd = Math.sqrt(gh.reduce(function (s, x) { return s + (x - gm) * (x - gm); }, 0) / gh.length);
      var flat = cfg.flatGuard && gh.length >= 3 && gsd < 8;
      predErr = learn(G.M, cfg, 'r', avgV, y, cur.clues.length === 1 ? cur.clues[0].key : null, cfg.guessObsW * (flat ? 0.1 : 1));
      refl = flat ? G.r.pick(['你好像总往中间猜……放心大胆按词的感觉拨！', '我的词你都拨到差不多的位置，是不是没信我？']) : reflectGuess(G, cur.clues[0], cur.guess, T);
    }
    var sync = updateSync(G.M, pts, predErr);
    var rec = { n: cur.n, type: cur.type, spec: spec.id, l: spec.l, r: spec.r, target: T, guess: cur.guess, d: d, pts: pts,
      clues: cur.clues.map(function (c) { return c.word; }), src: cur.src, cards: cur.cardsUsed.slice(), refl: refl, sync: sync, predErr: Math.round(predErr) };
    G.history.push(rec);
    return rec;
  }
  function reflectPlayer(G, cl, T) {
    var spec = G.cur.spec, R = spec.r, Lp = spec.l, w = cl.word, delta = T - cl.v, r = G.r;
    var L;
    if (cl.kind === 'unknown') L = r.pick(['「' + w + '」= ' + T + '，学到了一个新词。', '原来「' + w + '」在你那儿是 ' + T + '，记下了。']);
    else if (delta > 12) L = r.pick(['原来你觉得「' + w + '」挺' + R + '的！', '「' + w + '」在你心里比我想的更' + R + '。', '哈，你的「' + w + '」比我的' + R + '了 ' + Math.round(delta) + '。']);
    else if (delta < -12) L = r.pick(['「' + w + '」在你那儿没那么' + R + '啊。', '原来你觉得「' + w + '」偏' + Lp + '。', '我把「' + w + '」想得太' + R + '了，差了 ' + Math.round(-delta) + '。']);
    else if (Math.abs(delta) <= 5) L = r.pick(['「' + w + '」——我们想到一块儿去了。', '同频！「' + w + '」就该在这儿。', '这个词我俩理解一模一样。']);
    else L = r.pick(['「' + w + '」差不多是我想的位置。', '对「' + w + '」的感觉挺接近，微调一下。', '嗯，「' + w + '」小差了一点点。']);
    return L;
  }
  function reflectGuess(G, cl, g, T) {
    var spec = G.cur.spec, R = spec.r, Lp = spec.l, w = cl.word, d = g - T, r = G.r;
    if (Math.abs(d) <= 5) return r.pick(['完美接收！', '你读懂我了。', '一下就对上频道了！']);
    if (d > 12) return r.pick(['你把「' + w + '」读得比我想的更' + R + '。', '我说的「' + w + '」其实没那么' + R + '。', '下次我会挑个更' + Lp + '一点的词。']);
    if (d < -12) return r.pick(['你把「' + w + '」读得比我想的更' + Lp + '。', '我的「' + w + '」比你以为的更' + R + '。', '看来对你得说得再' + R + '一点。']);
    return r.pick(['差一点！方向是对的。', '挺接近，' + (d > 0 ? '稍微偏' + R : '稍微偏' + Lp) + '了。', '嗯，在一个频段里。']);
  }
  function nextRound(G) {
    G.round++;
    if (G.round >= G.cfg.rounds) { G.over = true; G.cur = null; G.result = Object.assign({ score: G.score, max: maxScore(G.cfg), goal: G.cfg.goal }, rating(G.score, G.cfg)); return null; }
    return startRound(G);
  }

  // ---------------- 云端：prompt 构造 / 解析 / 校验 / 融合 ----------------
  function anchorsFor(G, center, n, kind) {
    var spec = G.cur.spec;
    var cs = spec.words.map(function (e) {
      var v = aiVal(G.P, spec, e); var pr = predictReading(G.M, G.cfg, v, wkey(spec, e.w), 0, kind || 'r');
      return { w: e.w, mu: Math.round(pr.mu) };
    }).sort(function (a, b) { return Math.abs(a.mu - center) - Math.abs(b.mu - center); }).slice(0, n || 5);
    return cs.sort(function (a, b) { return a.mu - b.mu; }).map(function (a) { return a.w + '≈' + a.mu; }).join('，');
  }
  function historyLines(G) {
    var out = [];
    G.history.filter(function (h) { return h.type === 'player'; }).slice(-4).forEach(function (h) {
      out.push('「' + h.clues.join('+') + '」在「' + h.l + '↔' + h.r + '」上表示 ' + h.target);
    });
    return out.length ? out.join('；') : '暂无';
  }
  function personaSys(G) {
    return '你在合作猜词游戏「默契频道」里扮演玩家的 AI 队友「' + G.P.name + '」（' + G.P.tag + '）。游戏用 0~100 的语义刻度。只输出 JSON，不要多余文字。';
  }
  function buildCluePrompt(G) {
    var cur = G.cur, spec = cur.spec, T = cur.target;
    var usedW = Object.keys(G.used).filter(function (k) { return k.indexOf(spec.id + '|') === 0; }).map(function (k) { return k.split('|')[1]; });
    var u = '刻度：0=「' + spec.l + '」，100=「' + spec.r + '」。秘密目标位置：' + T + '。\n' +
      '请给队友一个中文线索词（2~6 个字，常见事物/形容/场景均可），让 TA 能把指针拨到 ' + T + ' 附近。\n' +
      '禁止：直接用「' + spec.l + '」「' + spec.r + '」本身；含数字；' + (usedW.length ? '本局用过的词（' + usedW.join('、') + '）；' : '') + '解释性长句。\n' +
      '你对队友的了解：' + describeModel(G.M, G.cfg, spec, '队友') + '队友过去的用词：' + historyLines(G) + '。\n' +
      '参考（按你对队友的了解，TA 大概会把这些词读到的位置）：' + anchorsFor(G, T, 6) + '。\n' +
      '输出 JSON：{"word":"线索词","pos":你认为队友会把它读到的位置(0~100整数),"line":"一句不超过20字、符合你人设的话"}';
    return [{ role: 'system', content: personaSys(G) }, { role: 'user', content: u }];
  }
  function parseJSONLoose(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  function cleanLine(s, n) { return String(s || '').replace(/[\r\n]+/g, ' ').slice(0, n || 40); }
  /** 校验云端出题；非法返回 null（UI 会回退本地）。合法则与本地词库融合出 AI 的"理解值"。 */
  function parseClue(G, text) {
    var j = parseJSONLoose(text); if (!j) return null;
    var spec = G.cur.spec, T = G.cur.target;
    var w = typeof j.word === 'string' ? j.word.trim().replace(/[「」"'“”。.!！]/g, '') : '';
    var pos = Number(j.pos);
    if (!w || w.length > 8 || /\d/.test(w)) return null;
    if (w === spec.l || w === spec.r || w === '很' + spec.l || w === '很' + spec.r) return null;
    if (G.used[wkey(spec, w)]) return null;
    if (!isFinite(pos) || pos < 0 || pos > 100) return null;
    if (Math.abs(pos - T) > 25) return null; // 自评都离目标很远——视为跑偏
    var lex = spec.words.filter(function (e) { return e.w === w; })[0];
    var p = post(G.M, G.cfg, 'r'), mu, v, s, key = null;
    if (lex) {
      v = aiVal(G.P, spec, lex); key = wkey(spec, w); s = lex.s;
      var pr = predictReading(G.M, G.cfg, v, key, s, 'r');
      mu = 0.5 * pos + 0.5 * pr.mu; // 融合：LLM 自评 + 本地模型
    } else {
      mu = pos; s = 12;
      v = c100(50 + (pos - 50 - p.B) / (Math.abs(p.A) > 0.3 ? p.A : 1)); // 反推到 AI 自身刻度，供学习
    }
    return { word: w, v: v, s: s, c: lex ? lex.c : null, mu: Math.round(mu), sd: s + 4, key: key, inLex: !!lex, llmPos: Math.round(pos), line: cleanLine(j.line, 30) || pickLine(G, 'sure') };
  }
  function buildGuessPrompt(G) {
    var cur = G.cur, spec = cur.spec;
    var ws = cur.clues.map(function (c) { return '「' + c.word + '」'; }).join(' 和 ');
    var u = '刻度：0=「' + spec.l + '」，100=「' + spec.r + '」。队友看到了秘密目标，给出的线索是：' + ws + (cur.clues.length > 1 ? '（目标大致在两个词之间）' : '') + '。\n' +
      '你对队友的了解：' + describeModel(G.M, G.cfg, spec, '队友') + '队友过去的用词：' + historyLines(G) + '。\n' +
      '参考（按你对队友的了解，TA 会把这些词读到的位置）：' + anchorsFor(G, cur.clues[0].kind === 'unknown' ? 50 : cur.clues[0].v, 6, 'u') + '。\n' +
      '请推测秘密目标位置。输出 JSON：{"guess":0~100整数,"thought":"一句不超过20字的推理，符合你的人设"}';
    return [{ role: 'system', content: personaSys(G) }, { role: 'user', content: u }];
  }
  /** 校验云端猜测并与本地估计融合；local 为 aiGuessLocal 的结果 */
  function parseGuess(G, text, local) {
    var j = parseJSONLoose(text); if (!j) return null;
    var g = Number(j.guess);
    if (!isFinite(g) || g < 0 || g > 100) return null;
    var known = G.cur.clues.every(function (c) { return c.kind === 'exact' || c.kind === 'mod' || c.kind === 'pole'; });
    var wl = known ? 0.5 : 0.75;
    var fused = c100(wl * g + (1 - wl) * local.guess);
    return { guess: fused, llm: Math.round(g), local: local.guess, sd: local.sd, thought: cleanLine(j.thought, 30) || local.thought };
  }

  // ---------------- 自检 ----------------
  function selfTest() {
    var tot = 0, rounds = 0, M = null;
    for (var gi = 0; gi < 2; gi++) {
      var G = newGame({ seed: 7 + gi, persona: ['wen', 'yan', 'mo'][gi], model: M });
      while (!G.over) {
        var cur = G.cur;
        if (cur.type === 'ai') {
          setAIClue(G, aiClueLocal(G), 'local');
          if (cur.n === 3) askSecond(G);
          if (cur.n === 5) useBand(G);
          var g = cur.clues.reduce(function (s, c) { return s + c.c; }, 0) / cur.clues.length;
          finishRound(G, g + (cur.band ? cur.band.hint : 0));
        } else {
          var best = cur.hand.slice().sort(function (a, b) { return Math.abs(a.c - cur.target) - Math.abs(b.c - cur.target); })[0];
          playerGiveClue(G, [best.w]);
          var lg = aiGuessLocal(G); setAIGuess(G, lg.guess, 'local', lg);
          finishRound(G);
        }
        rounds++; nextRound(G);
      }
      tot += G.score; M = G.M;
    }
    // 云端解析的校验路径
    var G2 = newGame({ seed: 3 }); setAIClue(G2, aiClueLocal(G2), 'local');
    var bad = parseClue(G2, '{"word":"' + G2.cur.spec.r + '","pos":50}');
    var msgs = buildCluePrompt(G2);
    return { ok: rounds === 16 && bad === null && msgs.length === 2, rounds: rounds, avgScore: tot / 2, spectra: SPECTRA.length, minWords: Math.min.apply(null, SPECTRA.map(function (s) { return s.words.length; })) };
  }

  return {
    SPECTRA: SPECTRA, PERSONAS: PERSONAS, CFG: CFG, CFG_V0: CFG_V0, CFG_V1: CFG_V1,
    newModel: newModel, newGame: newGame, startRound: startRound, nextRound: nextRound,
    aiClueLocal: aiClueLocal, setAIClue: setAIClue, askSecond: askSecond, useBand: useBand, bandText: bandText,
    playerGiveClue: playerGiveClue, resolveWord: resolveWord, aiGuessLocal: aiGuessLocal, setAIGuess: setAIGuess, nudge: nudge,
    finishRound: finishRound, scoreOf: scoreOf, rating: rating, maxScore: maxScore,
    post: post, predictReading: predictReading, describeModel: describeModel, aiVal: aiVal,
    buildCluePrompt: buildCluePrompt, parseClue: parseClue, buildGuessPrompt: buildGuessPrompt, parseGuess: parseGuess,
    selfTest: selfTest, _hu: hu
  };
});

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
  // v2：每位人设有不同的「学习方式」learn（仅在 cfg.styles=true 时生效；v1 配置下大家都用同一个贝叶斯学习器）
  //   aSd/bSd 先验宽度（越小越固执）；forget 每次观测前对旧统计的遗忘（<1 = 只信最近几次）；wordMem 单词记忆权重；
  //   memAlpha 单词/暗号记忆的更新步长（1 = 只记最近一次）；outlierW 「非标准用法」进入整体刻度回归的权重（1 = 全盘接受 → 会被带偏）；
  //   codeNeed 一个私用词要被一致地用几次才承认为「暗号」；decay 跨局保留比例；teach = 反过来教你它的尺子。
  var PERSONAS = {
    wen: { id: 'wen', name: '阿稳', icon: '◎', tag: '老实本分，说话留余地', learnTag: '固执型：很难被说服，暗号要连用 3 次才认', a: 0.86, b: 0, quirk: 4, temp: 6, style: 'safe',
      learn: { aSd: 0.1, bSd: 4, forget: 1, wordMem: 0.3, memAlpha: 0.34, outlierW: 0.05, codeNeed: 3, decay: 0.9, codeLike: 0 },
      voice: { pre: ['嗯，', '我想想…', '稳妥起见，'], sure: '这个词我挺有把握。', risky: '这个词有点冒险，你多想想。',
        cand: '「{w}」在 {p}？和我想的差好远。要是你是故意的，就再这么用几次，我才会信。（暗号候选 {n}/{need}）', code: '好吧，你坚持了 {n} 次——「{w}」= {p}，算我们的暗号。',
        betray: '上次「{w}」是 {p0}，这次是 {p}？我就知道不能乱信。', useCode: '按我们的老规矩：', hit: '暗号对上了，稳。' } },
    yan: { id: 'yan', name: '小焰', icon: '✦', tag: '爱夸张，喜欢鲜明的词', learnTag: '轻信型：你说啥它信啥，只记最近一次', a: 1.22, b: 2, quirk: 6, temp: 8, style: 'vivid',
      learn: { aSd: 0.35, bSd: 18, forget: 0.55, wordMem: 0.9, memAlpha: 1, outlierW: 1, codeNeed: 1, decay: 0.4, codeLike: 1.5 },
      voice: { pre: ['来了来了！', '嘿，', '就它了——'], sure: '绝对没问题！', risky: '赌一把！',
        cand: '「{w}」= {p}？好！我信你！', code: '「{w}」在你那儿是 {p}？和我想的完全不一样——不管你是不是故意的，我信了！暗号成立！',
        betray: '啊？「{w}」从 {p0} 变成 {p} 了？好吧……我信最新的！', useCode: '用我们的暗号！', hit: '暗号命中！我们太默契了！' } },
    mo: { id: 'mo', name: '墨墨', icon: '❖', tag: '脑回路清奇，偏爱冷门联想', learnTag: '反教型：不太迁就你，反过来教你它的尺子', a: 1.0, b: -9, quirk: 11, temp: 10, style: 'odd',
      learn: { aSd: 0.15, bSd: 6, forget: 1, wordMem: 0.4, memAlpha: 0.5, outlierW: 0.1, codeNeed: 3, decay: 0.8, codeLike: 0.3, teach: true },
      voice: { pre: ['唔…', '你猜我想到了什么：', '换个角度——'], sure: '这次很直白了。', risky: '这个联想有点绕。',
        cand: '「{w}」= {p}？你的尺子真怪。（候选 {n}/{need}）', code: '行吧，「{w}」= {p} 归你。不过我的尺子你也得记。',
        betray: '「{w}」又从 {p0} 跑到 {p}？你自己都没记住吧。', useCode: '用你的暗号说一次：', hit: '对上了。你看，互相记尺子是有用的。' } },
    jing: { id: 'jing', name: '小镜', icon: '◐', tag: '认真观察，会照着你调整', learnTag: '均衡型：稳步学习你的尺子，暗号连用 2 次即认', a: 1.08, b: 5, quirk: 6, temp: 7, style: 'safe',
      learn: { aSd: 0.25, bSd: 12, forget: 1, wordMem: 0.6, memAlpha: 0.5, outlierW: 0.3, codeNeed: 2, decay: 0.7, codeLike: 0.8 },
      voice: { pre: ['我看看…', '根据你的习惯，', '嗯——'], sure: '我觉得你会懂。', risky: '这个我不太确定。',
        cand: '咦，你把「{w}」用在 {p}？和我想的差很多。如果是你故意的，下次再这么用，它就成我们的暗号。（候选 {n}/{need}）', code: '两次都一样——「{w}」= {p}，记作我们的暗号。',
        betray: '「{w}」上次是 {p0}，这次是 {p}……我有点糊涂了。', useCode: '用我们的暗号：', hit: '暗号命中！' } }
  };
  var PERSONA_ORDER_V1 = ['wen', 'yan', 'mo'];

  // ---------------- 平衡参数（V0=调整前，V1=调整后；sim 会两者都跑） ----------------
  var CFG_V0 = { name: 'v0', rounds: 8, goal: 20, bands: [[5, 4], [12, 3], [20, 2]], readNoise: 0.6,
    aSd: 0.25, bSd: 12, noiseSd: 11, wordMem: 0.6, decay: 0.7, guessObsW: 0.7, nudge: 8, modeling: true, split: false, cross: 0.4, uW: 1, flatGuard: false };
  var CFG_V1 = Object.assign({}, CFG_V0, { name: 'v1' }); // 平衡调整后在下方覆盖
  // >>> BALANCE V1 (由 sim 结果驱动，详见 research/06-wavelength-duo.md)
  Object.assign(CFG_V1, { goal: 22, flatGuard: true });
  // <<<
  // V2（第二轮）：人设学习方式 + 暗号（私有语言）+ 老刻度回访 + 墨墨教尺子
  var CFG_V2 = Object.assign({}, CFG_V1, { name: 'v2', styles: true, codes: true, codeBonus: 3, codeTol: 12, offStd: 18, codeSd: 4,
    betrayCost: 0.35, revisit: 4, memAlpha: 0.5, outlierW: 1, codeNeed: 2, codeLike: 0, forget: 1, teach: false });
  // V3（第三轮，评审 A1/A4）：自适应频段 + 自适应目标分、刻度参考词、首局渐进披露、按玩家读词误差让 AI 出更直白的词
  //   频段（误差→得分）分三档；第 1 局从「入门频段 · 目标 16」开始，每局结束按本局得分调整下一局的目标/频段（规则见 adaptAfterGame）。
  var LEVELS = [null,
    { id: 1, name: '入门频段', bands: [[8, 4], [16, 3], [26, 2]], goal0: 16, gMin: 12, gMax: 22 },
    { id: 2, name: '标准频段', bands: [[5, 4], [12, 3], [20, 2]], goal0: 17, gMin: 16, gMax: 26 },
    { id: 3, name: '高手频段', bands: [[4, 4], [9, 3], [15, 2]], goal0: 17, gMin: 16, gMax: 26 }];
  var CFG_V3 = Object.assign({}, CFG_V2, { name: 'v3', adaptive: true, anchors: true, clarity: true, staged: true });
  var CFG_V4 = Object.assign({}, CFG_V3, { name: 'v4', season: true });
  // V5（第五轮，round-4 评审待办）：自适应目标防锯齿——只在「连续两局同向」（都达标 / 都没达标）时才调整目标或频段，调整后重新计数。
  //   第四轮发现：每局都调 → 赢了下局变难 → P(赢|上局赢)=0.38 < P(赢|上局输)=0.55，连玩时"想再来"跟着输赢一高一低。
  var CFG_V5 = Object.assign({}, CFG_V4, { name: 'v5', adaptMode: 'hys2' });
  var CFG = CFG_V5;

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
    return { S: { r: zs(), u: zs() }, n: 0, words: {}, wordsR: {}, acc: 0.35, fitErr: 18, sync: 36, syncHist: [], games: 0, lastObs: [],
      codes: {}, trust: 1, taught: {}, seen: [] };
  }
  function fixModel(M) { // 兼容第一轮存档
    M.codes = M.codes || {}; M.taught = M.taught || {}; M.seen = M.seen || []; if (M.trust == null) M.trust = 1; return M;
  }
  /** 已确立（且未因信任崩塌而失效）的暗号 */
  function codeOf(M, cfg, key) {
    if (!cfg.codes || !cfg.modeling || !key || !M.codes) return null;
    var c = M.codes[key]; return c && c.ok && M.trust >= 0.5 ? c : null;
  }
  /** 本刻度上的暗号（含候选）列表 */
  function codesFor(M, specId, onlyOk) {
    var out = []; if (!M || !M.codes) return out;
    Object.keys(M.codes).forEach(function (k) { var c = M.codes[k]; if (c.spec === specId && (!onlyOk || c.ok)) out.push(c); });
    return out.sort(function (a, b) { return a.pos - b.pos; });
  }
  function taughtOf(M, cfg, key) { return cfg.teach && key && M.taught ? M.taught[key] : null; }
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
  function predictReading(M, cfg, v, wkey, sigma, kind, noMem) {
    if (!noMem) {
      var code = codeOf(M, cfg, wkey);
      if (code) return { mu: code.pos, sd: cfg.codeSd || 4, code: true };
      var tv = taughtOf(M, cfg, wkey); // 反教型：它教过你的词，它就按自己的尺子期待你
      if (tv != null) return { mu: tv, sd: Math.sqrt(36 + 0.25 * sigma * sigma), taught: true };
    }
    var p = post(M, cfg, kind), x = v - 50;
    var mu = 50 + p.A * x + p.B;
    var varM = x * x * p.C[0][0] + 2 * x * p.C[0][1] + p.C[1][1];
    var sd = Math.sqrt(varM + sigma * sigma);
    var mem = !noMem && cfg.modeling && cfg.wordMem > 0 ? memOf(M, cfg, kind, wkey) : null;
    if (mem != null) { var wm = cfg.wordMem * (M.trust == null ? 1 : M.trust); mu = wm * mem + (1 - wm) * mu; sd = Math.sqrt(Math.max(0.2, 1 - wm / 1.2) * sd * sd + 16); }
    return { mu: clamp(mu, 0, 100), sd: sd };
  }
  function learn(M, cfg, kind, v, y, wkey, w) {
    w = w == null ? 1 : w;
    var pr = predictReading(M, cfg, v, wkey, 0, kind);
    var err = Math.abs(pr.mu - y);
    if (cfg.modeling) {
      var x = v - 50, yy = y - 50, S = M.S[kind];
      if (w > 0 && cfg.forget != null && cfg.forget < 1) { ['r', 'u'].forEach(function (t) { var Q = M.S[t]; Object.keys(Q).forEach(function (f) { Q[f] *= cfg.forget; }); }); }
      S.xx += w * x * x; S.x += w * x; S.n += w; S.xy += w * x * yy; S.y += w * yy; M.n++;
      var W = kind === 'r' ? M.wordsR : M.words, al = cfg.memAlpha == null ? 0.5 : cfg.memAlpha;
      if (wkey) W[wkey] = W[wkey] == null ? Math.round(y) : Math.round((1 - al) * W[wkey] + al * y);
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
    var R = spec ? '「' + spec.r + '」' : '刻度右边那头', Lp = spec ? '「' + spec.l + '」' : '刻度左边那头';
    var parts = [];
    if (M.n < 2) return '我还在了解' + who + '的用词习惯。';
    if (['v3', 'v4'].indexOf((cfg || CFG).name) < 0) { // 第二轮旧措辞（A/B 复现用）
      if (Math.abs(p.B) >= 3) parts.push('整体比我偏' + (p.B > 0 ? (spec ? spec.r : '右端') : (spec ? spec.l : '左端')) + '约 ' + Math.round(Math.abs(p.B)) + ' 格');
      if (p.A > 1.08) parts.push('同一个词你会拨得比我更靠两头'); else if (p.A < 0.92) parts.push('同一个词你会拨得比我更靠中间');
      return parts.length ? who + '的刻度：' + parts.join('，') + '。' : who + '的刻度和我很接近。';
    }
    if (Math.abs(p.B) >= 3) parts.push('同一个词，' + who + '放的位置平均比我想的更靠' + (p.B > 0 ? R : Lp) + '约 ' + Math.round(Math.abs(p.B)) + ' 格');
    if (p.A > 1.08) parts.push(who + '比我更爱往两头放（我觉得一般，' + who + '觉得很极端）');
    else if (p.A < 0.92) parts.push(who + '比我更爱往中间放（我觉得很极端，' + who + '觉得一般）');
    return parts.length ? '我对' + who + '的了解：' + parts.join('；') + '。' : '我对' + who + '的了解：咱俩的尺子差不多。';
  }
  /** v3：每轮揭晓后的具体对照（"你说的X，我以为在a，你其实指b"），替代抽象的"偏N格/更收敛" */
  function roundNote(G, rec) {
    var spec = SPEC_BY_ID[rec.spec], w = rec.clues[0], e = spec && spec.words.filter(function (x) { return x.w === w; })[0];
    var mine = e ? aiVal(G.P, spec, e) : null;
    if (rec.type === 'player') {
      if (mine == null) return '你用了新词「' + w + '」指 ' + rec.target + '，我记下了。';
      var dd = rec.target - mine;
      return '你用「' + w + '」指 ' + rec.target + '；在我的尺子上「' + w + '」≈ ' + mine + '。' +
        (Math.abs(dd) <= 6 ? '咱俩一样。' : '你的「' + w + '」比我的更靠「' + (dd > 0 ? spec.r : spec.l) + '」' + Math.abs(dd) + ' 格——我记下了，下次照你的来。');
    }
    if (mine == null) return '';
    var gd = rec.guess - rec.target;
    return '我说「' + w + '」，是想让你拨到 ' + rec.target + '（我的尺子上「' + w + '」≈ ' + mine + '）；你拨到 ' + rec.guess + '。' +
      (Math.abs(gd) <= 6 ? '' : '下次我出题会把你的读法算进去。');
  }
  /** v3：本条刻度的 3 个参考词（AI 自己的尺子；排除本轮线索与用过的词） */
  function anchorWords(G) {
    var cur = G.cur; if (!cur || !G.cfg.anchors) return [];
    var spec = cur.spec, avoid = (cur.clues || []).map(function (c) { return c.word; });
    var pool = spec.words.filter(function (e) { return avoid.indexOf(e.w) < 0 && !G.used[wkey(spec, e.w)]; })
      .map(function (e) { return { w: e.w, v: aiVal(G.P, spec, e) }; });
    var out = [];
    [8, 50, 92].forEach(function (c) {
      var best = null; pool.forEach(function (x) { if (out.indexOf(x) < 0 && (!best || Math.abs(x.v - c) < Math.abs(best.v - c))) best = x; });
      if (best) out.push(best);
    });
    return out.sort(function (a, b) { return a.v - b.v; });
  }
  function anchorText(G) {
    var a = anchorWords(G); if (!a.length) return '';
    return '参考（' + G.P.name + '的尺子）：' + a.map(function (x) { return x.w + '≈' + x.v; }).join(' · ');
  }
  function bandsText(cfg) { return cfg.bands.map(function (b) { return '误差≤' + b[0] + '得' + b[1]; }).join('，'); }
  /** v3：一局结束后调整下一局的频段与目标分（写进 M，跨局保留）。规则公开写在结算页。 */
  function adaptAfterGame(M, score, cfg) {
    var mode = (cfg && cfg.adaptMode) || 'every';
    if (mode !== 'every') {
      // 第五轮：两局同向才调。M.adapt = 本档本目标下最近的达标记录（+1 达标 / -1 没达标）；调整后清空。
      var lv0 = M.lvl || 1, g0 = M.goal || LEVELS[lv0].goal0, dir = score >= g0 ? 1 : -1;
      var hist = (M.adapt || []).concat([{ d: dir, m: score - g0 }]).slice(-2);
      var same = hist.length === 2 && hist[0].d === hist[1].d;
      if (mode === 'win3') { // 备选（只在模拟里比较）：最近 3 局相对目标的平均差
        hist = (M.adapt || []).concat([{ d: dir, m: score - g0 }]).slice(-3);
        var mm = hist.reduce(function (s, x) { return s + x.m; }, 0) / hist.length;
        same = hist.length >= 2 && (mm >= 0 ? 1 : -1) === dir && Math.abs(mm) >= 1;
      }
      if (!same) {
        M.adapt = hist; M.lvl = lv0; M.goal = g0;
        return { lvl: lv0, levelName: LEVELS[lv0].name, goal: g0, why: (dir > 0 ? '达标' : '没达标') + ' → 目标不变（连续两局都达标才上调、都没达标才下调）', hold: true };
      }
      // 两局同向：按两局里"较温和"的那一局决定调多少（避免一局爆发就跳档）
      var mild = dir > 0 ? Math.min(hist[0].m, hist[1].m) : Math.max(hist[0].m, hist[1].m);
      M.adapt = [];
      var r = adaptStep(M, g0 + mild, cfg);
      r.why = '连续两局' + (dir > 0 ? '达标' : '没达标') + '：' + r.why;
      return r;
    }
    return adaptStep(M, score, cfg);
  }
  function adaptStep(M, score, cfg) {
    var lv = M.lvl || 1, L0 = LEVELS[lv], goal = M.goal || L0.goal0, why;
    if (score >= goal + 4 && lv < 3) { lv++; goal = LEVELS[lv].goal0; why = '超出目标 4 分以上 → 升到「' + LEVELS[lv].name + '」（得分更难拿），目标 ' + goal; }
    else if (score >= goal + 4) { goal = Math.min(L0.gMax, goal + 2); why = '超出目标 4 分以上 → 目标 +2'; }
    else if (score >= goal) { goal = Math.min(L0.gMax, goal + 1); why = '达标 → 目标 +1'; }
    else if (score < goal - 6 && goal <= L0.gMin && lv > 1) { lv--; goal = LEVELS[lv].goal0; why = '差得较多 → 回到「' + LEVELS[lv].name + '」，目标 ' + goal; }
    else if (score < goal - 6) { goal = Math.max(L0.gMin, goal - 3); why = '差得较多 → 目标 -3'; }
    else { goal = Math.max(L0.gMin, goal - 1); why = '差一点 → 目标 -1'; }
    M.lvl = lv; M.goal = goal;
    return { lvl: lv, levelName: LEVELS[lv].name, goal: goal, why: why };
  }
  // ---------------- v4（第四轮，评审 A）：搭档季 = 6 局连玩 ----------------
  // 一季 6 局：每局结束给出「我对你的了解」（它猜你的误差 / 你猜它的误差 / 它记住的词，与上局对比）、
  // 下一局的「复赛挑战」（把本局偏得最多的那条刻度放进下一局，看它/你有没有学会——研究报告 02 的 H2 应用窗口 + H3 留一个问题），
  // 跨局成就与季目标，第 6 局结束给出结局。只读取已有的玩家模型，不改变得分规则。
  var SEASON_LEN = 6;
  var SEASON_GOAL = '搭档季 6 局：赢 4 局，并让它猜你的词平均误差降到 10 格以内 → 结局「心有灵犀」';
  var ACH = [
    { id: 'bull', name: '初次同频', desc: '第一次正中' },
    { id: 'readyou', name: '它读懂你了', desc: '一局里它猜你的词平均误差 ≤ 8' },
    { id: 'readit', name: '你读懂它了', desc: '一局里你猜它的词平均误差 ≤ 8' },
    { id: 'words10', name: '它的小本本', desc: '它记住了你用过的 10 个词' },
    { id: 'code', name: '心照不宣', desc: '确立第一个暗号' },
    { id: 'rematch', name: '复赛成功', desc: '完成一次复赛挑战' },
    { id: 'streak3', name: '三连胜', desc: '连续 3 局达标' },
    { id: 'level', name: '更上一档', desc: '升到「标准频段」或更高' },
    { id: 'four', name: '一局四中', desc: '一局里正中 4 次' }
  ];
  var ACH_BY_ID = {}; ACH.forEach(function (a) { ACH_BY_ID[a.id] = a; });
  function meanOf(a) { return a.length ? Math.round(a.reduce(function (s, x) { return s + x; }, 0) / a.length) : null; }
  function newSeason(old) { return { no: old ? old.no + 1 : 1, len: SEASON_LEN, games: [], ach: old ? old.ach.slice() : [], challenge: null, done: false }; }
  /** 「我对你的了解」：本局的具体数字 + 它记得最清楚、和它自己的尺子差最多的两个词 */
  function knowledge(G) {
    var M = G.M, H = G.history;
    var uErr = meanOf(H.filter(function (h) { return h.type === 'player'; }).map(function (h) { return h.d; }));
    var rErr = meanOf(H.filter(function (h) { return h.type === 'ai'; }).map(function (h) { return h.d; }));
    var facts = [];
    Object.keys(M.words).forEach(function (k) {
      var p = k.split('|'), spec = SEC_SPEC(p[0]); if (!spec) return;
      var e = spec.words.filter(function (x) { return x.w === p[1]; })[0]; if (!e) return;
      var mine = aiVal(G.P, spec, e), yours = M.words[k];
      facts.push({ w: p[1], l: spec.l, r: spec.r, mine: mine, yours: yours, gap: yours - mine });
    });
    facts.sort(function (a, b) { return Math.abs(b.gap) - Math.abs(a.gap); });
    var pb = post(M, G.cfg, 'r').B;
    return { uErr: uErr, rErr: rErr, words: Object.keys(M.words).length, codes: codeBook(M).filter(function (c) { return c.ok; }).length,
      bias: Math.round(pb), facts: facts.slice(0, 2) };
  }
  function SEC_SPEC(id) { return SPEC_BY_ID[id]; }
  function pickChallenge(G) {
    var pl = G.history.filter(function (h) { return h.type === 'player'; }).sort(function (a, b) { return b.d - a.d; })[0];
    var ai = G.history.filter(function (h) { return h.type === 'ai'; }).sort(function (a, b) { return b.d - a.d; })[0];
    // 优先「它没懂你」的那一轮（玩家能主动做点什么：用同一个词验证它学会没有，或换个更准的词）
    if (pl && pl.d > 8) return { kind: 'player', spec: pl.spec, l: pl.l, r: pl.r, word: pl.clues[0], target: pl.target, guess: pl.guess, d: pl.d,
      text: '复赛挑战：上局你用「' + pl.clues[0] + '」指 ' + pl.target + '，它猜到 ' + pl.guess + '（差 ' + pl.d + '）。它已经记下了你的用法——这局「' + pl.l + '↔' + pl.r + '」会在你出题时再出现，让它猜到误差 ≤ 8。' };
    if (ai && ai.d > 8) return { kind: 'ai', spec: ai.spec, l: ai.l, r: ai.r, word: ai.clues[0], target: ai.target, guess: ai.guess, d: ai.d,
      text: '复赛挑战：上局它说「' + ai.clues[0] + '」想让你拨到 ' + ai.target + '，你拨到 ' + ai.guess + '（差 ' + ai.d + '）。这局「' + ai.l + '↔' + ai.r + '」会在它出题时再出现，把误差压到 ≤ 8。' };
    return null;
  }
  /** 把复赛刻度放进本局对应类型的回合（玩家出题 = 第 2/4/6/8 轮，AI 出题 = 第 1/3/5/7 轮；放在第 2 或第 3 轮，第一局之后马上就能用上） */
  function placeChallenge(G, ch) {
    var slot = ch.kind === 'player' ? 1 : 2, spec = SPEC_BY_ID[ch.spec]; if (!spec) return;
    var at = G.specs.indexOf(spec);
    if (at >= 0) { G.specs[at] = G.specs[slot]; }
    G.specs[slot] = spec;
  }
  function seasonAfterGame(G) {
    var M = G.M, S = M.season; if (!S) return null;
    var k = knowledge(G), prev = S.games[S.games.length - 1] || null, H = G.history;
    var ch = G.challenge, chDone = null;
    if (ch) { var hr = H.filter(function (h) { return h.spec === ch.spec && h.type === ch.kind; })[0]; chDone = !!(hr && hr.d <= 8); ch.result = hr ? { d: hr.d, done: chDone } : null; }
    var rec = { g: S.games.length + 1, score: G.score, goal: G.cfg.goal, win: !!G.result.win, uErr: k.uErr, rErr: k.rErr, words: k.words, codes: k.codes, level: M.lvl || 1, challenge: ch ? { text: ch.text, done: chDone } : null };
    S.games.push(rec);
    var got = [];
    function earn(id, cond) { if (cond && S.ach.indexOf(id) < 0) { S.ach.push(id); got.push(ACH_BY_ID[id]); } }
    earn('bull', H.some(function (h) { return h.pts === G.cfg.bands[0][1]; }));
    earn('readyou', k.uErr != null && k.uErr <= 8);
    earn('readit', k.rErr != null && k.rErr <= 8);
    earn('words10', k.words >= 10);
    earn('code', k.codes >= 1);
    earn('rematch', chDone === true);
    var last3 = S.games.slice(-3); earn('streak3', last3.length === 3 && last3.every(function (x) { return x.win; }));
    earn('level', (M.lvl || 1) >= 2);
    earn('four', H.filter(function (h) { return h.pts === G.cfg.bands[0][1]; }).length >= 4);
    var delta = prev ? { uErr: k.uErr != null && prev.uErr != null ? k.uErr - prev.uErr : null, rErr: k.rErr != null && prev.rErr != null ? k.rErr - prev.rErr : null, words: k.words - prev.words } : null;
    var out = { no: S.no, g: rec.g, len: S.len, k: k, delta: delta, got: got, achCount: S.ach.length, achTotal: ACH.length, wins: S.games.filter(function (x) { return x.win; }).length };
    if (rec.g >= S.len) { S.done = true; S.challenge = null; out.ending = seasonEnding(S); }
    else { S.challenge = pickChallenge(G); out.challenge = S.challenge; }
    return out;
  }
  function seasonEnding(S) {
    var gs = S.games, wins = gs.filter(function (x) { return x.win; }).length;
    var u = gs.map(function (x) { return x.uErr; }).filter(function (x) { return x != null; }), r = gs.map(function (x) { return x.rErr; }).filter(function (x) { return x != null; });
    var u0 = meanOf(u.slice(0, 2)), u1 = meanOf(u.slice(-2)), r0 = meanOf(r.slice(0, 2)), r1 = meanOf(r.slice(-2));
    var title, line;
    if (wins >= 4 && u1 != null && u1 <= 10) { title = '心有灵犀'; line = '六局下来，它已经能读懂你的词了。'; }
    else if (wins >= 3) { title = '老搭档'; line = '赢多输少，还有几条刻度上没对齐。'; }
    else if ((u0 - u1) >= 5 || (r0 - r1) >= 5) { title = '渐入佳境'; line = '分数还不够，但你们越来越懂对方。'; }
    else { title = '还在磨合'; line = '这一季没对上频道，下一季它会带着对你的记忆重新开始。'; }
    return { title: title, line: line, wins: wins, len: gs.length, uFrom: u0, uTo: u1, rFrom: r0, rTo: r1, ach: S.ach.length, achTotal: ACH.length,
      table: gs.map(function (x) { return { g: x.g, score: x.score, goal: x.goal, win: x.win, uErr: x.uErr, rErr: x.rErr }; }) };
  }
  /** 「我对你的了解」变化的文字版（UI 与试玩适配器共用） */
  function knowledgeText(P, sa) {
    var k = sa.k, d = sa.delta, out = [];
    function arrow(v) { return v == null ? '' : v < 0 ? '（比上局 ↓' + (-v) + '，更准了）' : v > 0 ? '（比上局 ↑' + v + '）' : '（和上局一样）'; }
    if (k.uErr != null) out.push('我猜你的词，平均差 ' + k.uErr + ' 格' + arrow(d && d.uErr));
    if (k.rErr != null) out.push('你猜我的词，平均差 ' + k.rErr + ' 格' + arrow(d && d.rErr));
    out.push('我记住了你用过的 ' + k.words + ' 个词' + (d && d.words > 0 ? '（新增 ' + d.words + '）' : '') + (k.codes ? '，暗号 ' + k.codes + ' 个' : ''));
    k.facts.forEach(function (f) { if (Math.abs(f.gap) >= 6) out.push('你的「' + f.w + '」≈ ' + f.yours + '，我原来以为 ' + f.mine + '（' + f.l + '↔' + f.r + '）'); });
    return out;
  }

  /** v3：本局玩家读 AI 词的平均误差 → AI 出题时对"歧义大的词"加罚（越读不准，越挑直白的词） */
  function clarityK(G) {
    if (!G.cfg.clarity) return 0;
    var e = G.history.filter(function (h) { return h.type === 'ai'; }).map(function (h) { return h.d; });
    if (!e.length) return G.M.readErr != null ? Math.max(0, Math.min(1.5, (G.M.readErr - 10) / 10)) : 0.5; // 首轮默认偏直白
    var m = e.reduce(function (s, x) { return s + x; }, 0) / e.length;
    return Math.max(0, Math.min(1.5, (m - 10) / 10));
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
    var P = PERSONAS[opt.persona] || PERSONAS.wen;
    var cfg = Object.assign({}, opt.cfg || CFG);
    if (cfg.styles && P.learn) Object.assign(cfg, P.learn); // 人设的学习方式覆盖通用参数
    if (opt.modeling === false) cfg.modeling = false;
    var seed = opt.seed == null ? (Math.random() * 1e9) >>> 0 : opt.seed;
    var r = RNG.make(seed);
    var M = fixModel(opt.model ? cloneModel(opt.model) : newModel());
    if (opt.model) { ['r', 'u'].forEach(function (t) { var S = M.S[t]; Object.keys(S).forEach(function (k) { S[k] *= cfg.decay; }); }); }
    M.games = (M.games || 0) + 1;
    var stage = 3;
    if (cfg.adaptive) { var LV = LEVELS[M.lvl || 1]; cfg.bands = LV.bands; cfg.goal = M.goal || LV.goal0; cfg.levelName = LV.name; }
    if (cfg.staged) { stage = Math.min(3, M.games); if (stage < 3) cfg.codes = false; } // 渐进披露：第 1 局无技能卡无暗号；第 2 局解锁技能卡；第 3 局起解锁暗号
    var specs = r.shuffle(SPECTRA).slice(0, cfg.rounds);
    // 老刻度回访：从第 2 局起，最多 cfg.revisit 条刻度取自「你们有暗号/暗号候选」的刻度
    if (cfg.revisit && cfg.codes && cfg.modeling) {
      var cs = {}; Object.keys(M.codes).forEach(function (k) { var c = M.codes[k]; cs[c.spec] = (cs[c.spec] || 0) + (c.ok ? 2 : 1); });
      var pool = r.shuffle(Object.keys(cs)).sort(function (a, b) { return cs[b] - cs[a]; }).slice(0, cfg.revisit);
      pool.forEach(function (id) {
        if (specs.some(function (s) { return s.id === id; })) return;
        var slot = r.int(specs.length), tries = 0;
        while (pool.indexOf(specs[slot].id) >= 0 && tries++ < 20) slot = r.int(specs.length);
        specs[slot] = SPEC_BY_ID[id];
      });
    }
    specs.forEach(function (s) { if (M.seen.indexOf(s.id) < 0) M.seen.push(s.id); });
    var challenge = null;
    if (cfg.season) { if (!M.season || M.season.done) M.season = newSeason(M.season); challenge = M.season.challenge ? JSON.parse(JSON.stringify(M.season.challenge)) : null; }
    var nc = stage >= 2 ? 1 : 0;
    var G = { seed: seed, r: r, cfg: cfg, P: P, M: M, specs: specs, round: 0, score: 0, cards: { ask: nc, band: nc }, stage: stage,
      used: {}, history: [], cur: null, over: false, syncStart: M.sync, challenge: challenge, seasonGame: cfg.season ? M.season.games.length + 1 : null };
    if (challenge) placeChallenge(G, challenge);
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
      // v4 复赛挑战：上局那个词一定在手牌里（可以用同一个词验证它学会没有，也可以换词）
      var ch = G.challenge;
      if (ch && ch.kind === 'player' && ch.spec === spec.id) {
        var ce = spec.words.filter(function (e) { return e.w === ch.word; })[0];
        if (ce && hand.indexOf(ce) < 0) { var ri = 0, bd = -1; hand.forEach(function (e, i) { var dd = Math.abs(e.c - ce.c); if (bd < 0 || dd < bd) { bd = dd; ri = i; } }); hand[ri] = ce; }
      }
      cur.hand = r.shuffle(hand).map(function (e) { return handInfo(G, spec, e); });
    }
    cur.codes = G.cfg.codes && G.cfg.modeling ? codesFor(G.M, spec.id).map(function (c) { return { w: c.w, pos: c.pos, ok: c.ok && G.M.trust >= 0.5, n: c.n, uses: c.uses || 0, fresh: Math.max(0, (G.cfg.codeBonus || 0) - Math.floor((c.uses || 0) / 2)) }; }) : [];
    cur.revisit = cur.codes.length > 0;
    G.cur = cur;
    return cur;
  }
  function handInfo(G, spec, e) {
    var v = aiVal(G.P, spec, e);
    var known = memOf(G.M, G.cfg, 'u', wkey(spec, e.w)) != null && G.cfg.modeling;
    var sd = predictReading(G.M, G.cfg, v, wkey(spec, e.w), e.s, 'u').sd;
    var fam = sd <= 11 ? 3 : sd <= 15 ? 2 : 1;
    var code = codeOf(G.M, G.cfg, wkey(spec, e.w)), tv = taughtOf(G.M, G.cfg, wkey(spec, e.w));
    return { w: e.w, c: e.c, s: e.s, v: v, fam: fam, known: known, code: code ? code.pos : null, taught: tv != null ? Math.round(tv / 5) * 5 : null };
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
    var out = spec.words.filter(function (e) { return !G.used[wkey(spec, e.w)]; }).map(function (e) {
      var v = aiVal(G.P, spec, e), k = wkey(spec, e.w);
      var pr = predictReading(G.M, G.cfg, v, k, e.s, 'r');
      return { e: e, v: v, key: k, mu: pr.mu, sd: pr.sd, code: !!pr.code, taught: !!pr.taught };
    });
    // 词库外的暗号（玩家自创词）也能被 AI 拿来出题
    codesFor(G.M, spec.id, true).forEach(function (c) {
      var k = wkey(spec, c.w);
      if (G.used[k] || !codeOf(G.M, G.cfg, k) || spec.words.some(function (e) { return e.w === c.w; })) return;
      out.push({ e: { w: c.w, c: null, s: 4 }, v: c.pos, key: k, mu: c.pos, sd: G.cfg.codeSd || 4, code: true });
    });
    // 还没确立的暗号候选：AI 可能在出题时「试用」一次（你接住了就算一次确认）
    if (G.cfg.codes && G.cfg.modeling && G.M.trust >= 0.5) codesFor(G.M, spec.id).forEach(function (c) {
      var k = wkey(spec, c.w); if (c.ok || G.used[k]) return;
      var lex = spec.words.filter(function (e) { return e.w === c.w; })[0];
      out.push({ e: lex || { w: c.w, c: null, s: 9 }, v: lex ? aiVal(G.P, spec, lex) : c.pos, key: k, mu: c.pos, sd: 9, test: true });
    });
    return out;
  }
  function styleBonus(G, cd) {
    var st = G.P.style;
    if (cd.code) return G.cfg.codeLike || 0;
    if (cd.test) return 0.5 * (G.cfg.codeLike || 0);
    if (cd.taught && G.cfg.teach) return 0.6; // 反教型：爱用教过你的词
    if (st === 'safe') return -0.06 * cd.sd;
    if (st === 'vivid') return 0.012 * Math.abs(cd.v - 50);
    return 0.9 * hu('odd' + G.seed + cd.key); // 墨墨：每局不同的"偏爱"
  }
  function aiClueLocal(G) {
    var cur = G.cur, T = cur.target, tau = G.P.temp;
    var cs = candidates(G), ck = clarityK(G);
    var pick = G.r.weighted(cs, function (cd) {
      var loss = (cd.mu - T) * (cd.mu - T) + (0.5 + ck) * cd.sd * cd.sd;
      return Math.exp(-loss / (2 * tau * tau) + styleBonus(G, cd));
    });
    var clearNote = G.cfg.clarity && ck >= 0.6 && !G.clarityNoted && G.history.some(function (h) { return h.type === 'ai'; });
    if (clearNote) G.clarityNoted = true;
    var line = clearNote ? '我的词你好像不太好读——接下来我挑更没有歧义的词。' : pick.code ? G.P.voice.useCode + '「' + pick.e.w + '」！' : pick.test ? '试试你上次教我的「' + pick.e.w + '」？' : pickLine(G, pick.sd > 13 ? 'risky' : 'sure');
    return { word: pick.e.w, v: pick.v, s: pick.e.s, c: pick.e.c, mu: Math.round(pick.mu), sd: pick.sd, key: pick.key, line: line, isCode: pick.code, codePos: pick.code || pick.test ? Math.round(pick.mu) : null, taught: pick.taught, test: !!pick.test };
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
    var c2 = { word: best.e.w, v: best.v, s: best.e.s, c: best.e.c, mu: Math.round(best.mu), sd: best.sd, key: best.key, isCode: best.code, codePos: best.code ? Math.round(best.mu) : null, taught: best.taught };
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
    res.forEach(function (x) {
      x.ckey = wkey(cur.spec, x.word);
      var cd = codeOf(G.M, G.cfg, x.ckey);
      if (cd) { x.isCode = true; x.note = '暗号「' + x.word + '」= ' + cd.pos; }
    });
    cur.clues = res;
    return res;
  }
  function aiGuessLocal(G) {
    var cur = G.cur, num = 0, den = 0, sds = [];
    cur.clues.forEach(function (cl) {
      var pr = predictReading(G.M, G.cfg, cl.v, cl.isCode ? cl.ckey : cl.key, cl.s, 'u');
      var read = pr.mu + gauss(G.r) * (pr.code ? 2 : cl.s * G.cfg.readNoise);
      var w = 1 / (pr.sd * pr.sd); num += read * w; den += w; sds.push(pr.sd);
    });
    var sd = Math.sqrt(1 / den);
    return { guess: c100(num / den), sd: Math.round(sd), thought: guessThought(G, sd) };
  }
  function guessThought(G, sd) {
    var cl = G.cur.clues[0];
    if (cl.isCode) return G.P.voice.useCode + '「' + cl.word + '」= ' + codeOf(G.M, G.cfg, cl.ckey).pos + '，我记得！';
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
    // 暗号加成：本轮用了（揭晓前就已确立的）暗号且误差 ≤12
    var usedCode = cfg.codes && cur.clues.some(function (c) { return c.isCode; });
    // 暗号加成随「新鲜度」递减：每个暗号前 2 次 +2，再 2 次 +1，之后 0（老梗用烂了）——鼓励不断发明新暗号，而不是重复同一个套路
    var bonus = 0, stale = false;
    if (usedCode) cur.clues.forEach(function (c) {
      var C = c.isCode && G.M.codes[c.ckey || c.key]; if (!C) return;
      var fresh = Math.max(0, (cfg.codeBonus || 0) - Math.floor((C.uses || 0) / 2));
      if (d <= 12) { bonus = Math.max(bonus, fresh); if (!fresh) stale = true; }
      C.uses = (C.uses || 0) + 1;
    });
    G.score += pts + bonus;
    var predErr = null, refl, ev = null;
    if (cur.type === 'player') {
      // 揭晓：玩家用这些词表示了 T —— 学习
      // 两个词时目标在两词之间：用平均理解值作一条观测（不写单词记忆），避免把 A 压扁
      var vAvg = cur.clues.reduce(function (s, x) { return s + x.v; }, 0) / cur.clues.length;
      var cl0 = cur.clues[0], wU = cfg.uW;
      if (cfg.codes && cfg.modeling && cur.clues.length === 1) {
        ev = codeLearn(G, cl0, T);
        if (ev.free || cl0.isCode) wU = 0; // 自创词/暗号不代表你的整体尺子
        else if (ev.off) wU *= cfg.outlierW; // 「非标准用法」：固执/谨慎的队友不让它带偏整体刻度；轻信的会全盘接受（反噬）
      } else if (cfg.codes && cfg.modeling && cur.clues.length === 2) {
        // 「释义」：追问卡给两个词，一个是它认识的词、一个是你自创的新词 → 它按认识的词猜，并把新词记作暗号候选
        var isFree = function (c) { return c.kind === 'unknown' || c.kind === 'near'; };
        var fr = cur.clues.filter(isFree), kn = cur.clues.filter(function (c) { return !isFree(c); });
        if (fr.length === 1 && kn.length === 1 && !fr[0].isCode) {
          ev = codeLearn(G, fr[0], T); vAvg = kn[0].v; cl0 = kn[0];
          if (ev.line) ev.line = '「' + fr[0].word + '」≈「' + kn[0].word + '」那一带？' + ev.line;
        }
      }
      predErr = learn(G.M, cfg, 'u', vAvg, T, cur.clues.length === 1 && !cl0.isCode ? cl0.key : null, wU);
      refl = reflectPlayer(G, cl0, T);
      if (ev && ev.line) refl = ev.line;
    } else {
      var avgV = cur.clues.reduce(function (s, x) { return s + x.v; }, 0) / cur.clues.length;
      var useHint = cur.band && cur.band.hint;
      var y = cur.guess - (useHint ? cur.band.hint : 0); // 扣掉 AI 给的修正，近似玩家的"直觉读法"
      // 若你的猜测几乎不随我的词变化（比如总猜中间），这些观测不可信——降权
      var gh = (G.M.gHist = G.M.gHist || []); gh.push(cur.guess); if (gh.length > 6) gh.shift();
      var gm = gh.reduce(function (s, x) { return s + x; }, 0) / gh.length;
      var gsd = Math.sqrt(gh.reduce(function (s, x) { return s + (x - gm) * (x - gm); }, 0) / gh.length);
      var flat = cfg.flatGuard && gh.length >= 3 && gsd < 8;
      var anyCode = cur.clues.some(function (c) { return c.isCode || c.taught || c.test; });
      var tc = cur.clues[0].test && G.M.codes[cur.clues[0].key];
      if (tc) { // AI 在出题轮试用你的暗号候选：你接住了 = 一次确认
        if (Math.abs(cur.guess - T) <= 10) {
          tc.n++; if (tc.n >= (cfg.codeNeed || 2)) { tc.ok = true; ev = { type: 'code' }; } else ev = { type: 'cand' };
        } else { delete G.M.codes[cur.clues[0].key]; ev = { type: 'drop' }; }
      }
      predErr = learn(G.M, cfg, 'r', avgV, y, cur.clues.length === 1 ? cur.clues[0].key : null, anyCode ? 0 : cfg.guessObsW * (flat ? 0.1 : 1));
      refl = flat ? G.r.pick(['你好像总往中间猜……放心大胆按词的感觉拨！', '我的词你都拨到差不多的位置，是不是没信我？']) : reflectGuess(G, cur.clues[0], cur.guess, T);
      if (tc) refl = ev.type === 'code' ? '你接住了！「' + tc.w + '」= ' + tc.pos + ' 正式成为我们的暗号。' : ev.type === 'cand' ? '你接住了「' + tc.w + '」，再确认一次就算暗号。（' + tc.n + '/' + (cfg.codeNeed || 2) + '）' : '看来「' + cur.clues[0].word + '」不是这个意思……这个暗号候选我划掉了。';
    }
    if (bonus) refl = G.P.voice.hit + '（暗号 +' + bonus + '）' + refl;
    else if (stale) refl = '这个暗号我们都用烂了，没新鲜感了（不再加分）。' + refl;
    // 反教型：揭晓后告诉你它自己的尺子
    var teachLine = '';
    if (cfg.teach) {
      cur.clues.forEach(function (c) {
        if (!c.key || c.isCode || c.kind && c.kind !== 'exact') return;
        var tv = c.v; G.M.taught[c.key] = tv;
        teachLine = '记住：在我这儿「' + c.word + '」≈ ' + (Math.round(tv / 5) * 5) + '。';
      });
      if (teachLine) refl += ' ' + teachLine;
    }
    var sync = updateSync(G.M, pts, predErr);
    var rec = { n: cur.n, type: cur.type, spec: spec.id, l: spec.l, r: spec.r, target: T, guess: cur.guess, d: d, pts: pts, bonus: bonus,
      clues: cur.clues.map(function (c) { return c.word; }), src: cur.src, cards: cur.cardsUsed.slice(), refl: refl, sync: sync, predErr: Math.round(predErr),
      code: usedCode, ev: ev ? ev.type : null, trust: Math.round(G.M.trust * 100) / 100, revisit: !!cur.revisit };
    G.history.push(rec);
    return rec;
  }
  var CAND_FREE = '「{w}」？没听过这个词——原来你说的是 {p}？我先记下，再这么用就算我们的暗号。（候选 {n}/{need}）';
  /** 暗号学习：玩家出题轮揭晓后调用。返回 {type: null|cand|code|codeHit|betray, off, free, line} */
  function codeLearn(G, cl, T) {
    var M = G.M, cfg = G.cfg, k = cl.ckey, V = G.P.voice, need = cfg.codeNeed || 2;
    var free = cl.kind === 'unknown' || cl.kind === 'near';
    var mu0 = free ? null : predictReading(M, cfg, cl.v, null, 0, 'u', true).mu;
    var off = free || Math.abs(T - mu0) >= cfg.offStd;
    var C = M.codes[k], type = null, line = '';
    function fill(t, p0) { return t.replace(/\{w\}/g, cl.word).replace(/\{p\}/g, T).replace(/\{p0\}/g, p0).replace(/\{n\}/g, C ? C.n : 1).replace(/\{need\}/g, need); }
    if (C) {
      if (Math.abs(T - C.pos) <= cfg.codeTol) {
        C.n++; C.pos = Math.round((1 - cfg.memAlpha) * C.pos + cfg.memAlpha * T);
        M.trust = Math.min(1, M.trust + 0.1);
        if (!C.ok && C.n >= need) { C.ok = true; type = 'code'; line = fill(V.code); }
        else if (!C.ok) { type = 'cand'; line = fill(V.cand); }
        else { type = 'codeHit'; line = '我们的暗号「' + cl.word + '」——就是 ' + T + ' 附近，没错。'; }
      } else if (!C.ok) { // 只是候选，被你的正常用法推翻：静默划掉/重新开始，不扣信任
        if (off) { C.pos = T; C.n = 1; type = 'cand'; line = fill(free ? CAND_FREE : V.cand); } else { delete M.codes[k]; type = 'drop'; line = '哦，「' + cl.word + '」还是正常意思啊——那个暗号候选我划掉了。'; }
      } else {
        var p0 = C.pos; type = 'betray';
        M.trust = Math.max(0, M.trust - cfg.betrayCost * (cfg.memAlpha >= 1 ? 0.4 : 1));
        if (off && cfg.memAlpha >= 1) { C.pos = T; C.n = 1; } else delete M.codes[k]; // 轻信型直接改写暗号；其他人设作废
        line = fill(V.betray, p0) + (M.trust < 0.5 ? '（它现在不太信你的暗号了）' : '');
      }
    } else if (off && M.trust >= 0.25) {
      C = M.codes[k] = { w: cl.word, spec: G.cur.spec.id, l: G.cur.spec.l, r: G.cur.spec.r, pos: T, n: 1, ok: need <= 1, g: M.games };
      type = C.ok ? 'code' : 'cand'; line = fill(C.ok ? V.code : free ? CAND_FREE : V.cand);
    }
    return { type: type, off: off, free: free, line: line };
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
    if (G.round >= G.cfg.rounds) {
      G.over = true; G.cur = null; G.result = Object.assign({ score: G.score, max: maxScore(G.cfg), goal: G.cfg.goal, levelName: G.cfg.levelName }, rating(G.score, G.cfg));
      var re = G.history.filter(function (h) { return h.type === 'ai'; }).map(function (h) { return h.d; });
      if (re.length) G.M.readErr = Math.round(re.reduce(function (s, x) { return s + x; }, 0) / re.length);
      if (G.cfg.adaptive) G.result.next = adaptAfterGame(G.M, G.score, G.cfg);
      if (G.cfg.season) G.result.season = seasonAfterGame(G);
      return null;
    }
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
  function codeLine(G) {
    var cs = codesFor(G.M, G.cur.spec.id, true).filter(function (c) { return codeOf(G.M, G.cfg, wkey(G.cur.spec, c.w)); });
    if (!cs.length) return '';
    return '你们俩在这条刻度上的私有暗号（队友自己教你的，非公认含义，但对你们俩来说很准）：' + cs.map(function (c) { return '「' + c.w + '」=' + c.pos; }).join('，') + '。\n';
  }
  /** 暗号本（给 UI 展示） */
  function codeBook(M) {
    return Object.keys((M && M.codes) || {}).map(function (k) { var c = M.codes[k]; return { w: c.w, spec: c.spec, l: c.l, r: c.r, pos: c.pos, ok: c.ok, n: c.n }; })
      .sort(function (a, b) { return (b.ok - a.ok) || a.spec.localeCompare(b.spec); });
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
      '参考（按你对队友的了解，TA 大概会把这些词读到的位置）：' + anchorsFor(G, T, 6) + '。\n' + codeLine(G) +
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
    var cd = codeOf(G.M, G.cfg, wkey(spec, w));
    if (cd) return { word: w, v: lex ? aiVal(G.P, spec, lex) : cd.pos, s: 4, c: lex ? lex.c : null, mu: cd.pos, sd: G.cfg.codeSd || 4, key: wkey(spec, w), inLex: !!lex, llmPos: Math.round(pos), isCode: true, codePos: cd.pos, line: cleanLine(j.line, 30) || G.P.voice.useCode };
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
      '参考（按你对队友的了解，TA 会把这些词读到的位置）：' + anchorsFor(G, cur.clues[0].kind === 'unknown' ? 50 : cur.clues[0].v, 6, 'u') + '。\n' + codeLine(G) +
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
    // 暗号：小镜（codeNeed=2）连续两次把自创词用在同一位置 → 确立暗号
    var G3 = newGame({ seed: 11, persona: 'jing', cfg: CFG_V2 }), sp = SPECTRA[0];
    G3.cur = { n: 2, type: 'player', spec: sp, target: 60, clues: [], cardsUsed: [], src: {}, codes: [] };
    playerGiveClue(G3, ['老地方']); setAIGuess(G3, 50, 'local'); var e1 = finishRound(G3).ev;
    G3.cur = { n: 4, type: 'player', spec: sp, target: 63, clues: [], cardsUsed: [], src: {}, codes: [] };
    playerGiveClue(G3, ['老地方']); setAIGuess(G3, 50, 'local'); var e2 = finishRound(G3).ev;
    G3.cur = { n: 6, type: 'player', spec: sp, target: 62, clues: [], cardsUsed: [], src: {}, codes: [] };
    playerGiveClue(G3, ['老地方']); var g3 = aiGuessLocal(G3).guess;
    var codeOk = e1 === 'cand' && e2 === 'code' && Math.abs(g3 - 62) <= 8;
    // 云端解析的校验路径
    var G2 = newGame({ seed: 3 }); setAIClue(G2, aiClueLocal(G2), 'local');
    var bad = parseClue(G2, '{"word":"' + G2.cur.spec.r + '","pos":50}');
    var msgs = buildCluePrompt(G2);
    return { ok: rounds === 16 && bad === null && msgs.length === 2 && codeOk, codeOk: codeOk, rounds: rounds, avgScore: tot / 2, spectra: SPECTRA.length, minWords: Math.min.apply(null, SPECTRA.map(function (s) { return s.words.length; })) };
  }

  return {
    SPECTRA: SPECTRA, PERSONAS: PERSONAS, PERSONA_ORDER_V1: PERSONA_ORDER_V1, CFG: CFG, CFG_V5: CFG_V5, CFG_V0: CFG_V0, CFG_V1: CFG_V1, CFG_V2: CFG_V2, CFG_V3: CFG_V3, CFG_V4: CFG_V4, LEVELS: LEVELS, ACH: ACH, SEASON_LEN: SEASON_LEN, SEASON_GOAL: SEASON_GOAL, knowledge: knowledge, knowledgeText: knowledgeText, seasonEnding: seasonEnding,
    roundNote: roundNote, anchorWords: anchorWords, anchorText: anchorText, bandsText: bandsText, adaptAfterGame: adaptAfterGame, clarityK: clarityK,
    codeOf: codeOf, codesFor: codesFor, codeBook: codeBook, fixModel: fixModel,
    newModel: newModel, newGame: newGame, startRound: startRound, nextRound: nextRound,
    aiClueLocal: aiClueLocal, setAIClue: setAIClue, askSecond: askSecond, useBand: useBand, bandText: bandText,
    playerGiveClue: playerGiveClue, resolveWord: resolveWord, aiGuessLocal: aiGuessLocal, setAIGuess: setAIGuess, nudge: nudge,
    finishRound: finishRound, scoreOf: scoreOf, rating: rating, maxScore: maxScore,
    post: post, predictReading: predictReading, describeModel: describeModel, aiVal: aiVal,
    buildCluePrompt: buildCluePrompt, parseClue: parseClue, buildGuessPrompt: buildGuessPrompt, parseGuess: parseGuess,
    selfTest: selfTest, _hu: hu
  };
});

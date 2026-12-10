/* 夜话吹牛骰 —— 纯逻辑 + 本地 AI + 云端 prompt 构造/解析。无 DOM，UMD。
 * 规则：1v1，各 5 颗暗骰；轮流叫"至少 N 个 X 点"（1 点万能，叫 1 点时只算 1），或"开"。
 * 叫价顺序：数量更大；或数量相同、点数更"大"（2<3<4<5<6<1）。
 * 开：数场上符合的骰子，>=N 则叫的人赢，开的人掉 1 颗；否则叫的人掉 1 颗。掉光者输。
 * 每次叫/开附一句"台词"（语气 tone）。AI 的台词语气与它是否诈唬统计相关（随性格不同）；
 * AI 用 Beta 分布建模玩家的诈唬率（整体 + 分语气），每轮揭骰后更新。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  var TONES = ['自信', '示弱', '挑衅', '沉默'];
  var START_DICE = 5;
  var BLUFF_CUT = 0.45;
  var BLUFF_L = 0.3; // 诈唬者叫出"这一口"的相对似然
  var LH_POW = 2; // 老实叫价者的似然 ∝ 自身视角成立概率^LH_POW（越大=越相信叫价反映手牌）

  // ---------------- 性格 ----------------
  // toneBluff / toneTrue：诈唬时 / 老实时 各语气的权重（形成 tell）
  // bluff：主动诈唬倾向；chBias：开的倾向（正=更爱开）；model：对玩家建模的依赖程度(0~1)
  var PERSONAS = {
    honest: {
      id: 'honest', name: '老实人', who: '老周', avatar: '周',
      desc: '老实巴交，很少诈唬；一旦心虚就话多、示弱（正向 tell）。',
      bluff: 0.20, chBias: 0.02, model: 0.6, jump: 0.1,
      toneBluff: { '自信': 0.12, '示弱': 0.58, '挑衅': 0.12, '沉默': 0.18 },
      toneTrue: { '自信': 0.45, '示弱': 0.08, '挑衅': 0.17, '沉默': 0.30 }
    },
    fox: {
      id: 'fox', name: '老狐狸', who: '九爷', avatar: '九',
      desc: '中等诈唬，反向 tell：越笃定越可能是虚的，示弱时反而是真货；最会读你。',
      bluff: 0.28, chBias: 0.0, model: 1.0, jump: 0.2,
      toneBluff: { '自信': 0.52, '示弱': 0.08, '挑衅': 0.25, '沉默': 0.15 },
      toneTrue: { '自信': 0.12, '示弱': 0.45, '挑衅': 0.13, '沉默': 0.30 }
    },
    crazy: {
      id: 'crazy', name: '疯子', who: '阿飙', avatar: '飙',
      desc: '高频诈唬、爱跳叫，台词几乎随机（几乎没有 tell），但不太会读人。',
      bluff: 0.36, chBias: -0.03, model: 0.35, jump: 0.45,
      toneBluff: { '自信': 0.27, '示弱': 0.23, '挑衅': 0.32, '沉默': 0.18 },
      toneTrue: { '自信': 0.27, '示弱': 0.25, '挑衅': 0.28, '沉默': 0.20 }
    }
  };
  var PERSONA_IDS = ['honest', 'fox', 'crazy'];

  // ---------------- 台词库 ----------------
  var LINES = {
    honest: {
      '自信': ['这把我心里有数。', '实话实说，就这个数。', '我不骗人的，你知道的。', '嗯，稳的。', '放心，我有底。', '这个数我有把握。', '老实讲，牌面不错。', '我这人从不虚报。', '就这样，踏踏实实。', '你信我一回。', '这把没毛病。', '数过了，没问题。'],
      '示弱': ['呃……那个……就、就这么叫吧，应该……应该没问题吧？', '哎呀今天手气一般般，我、我随便叫叫。', '你别这么看我啊，我……我就叫这个。', '唉，我也不太确定，硬着头皮上吧。', '其实吧……算了算了，就这个。', '手心有点出汗……天热，天热。', '我、我可没紧张啊，这茶有点烫。', '这个嘛……嗯……差不多吧……', '你先别急着开，听我说……算了不说了。', '我这把……反正……就这么着吧。', '哈、哈哈，叫个保守的。', '嗯嗯，对，就这个，对。'],
      '挑衅': ['你敢开吗？', '有本事你开呀。', '这回轮到你头疼了。', '接不接？', '我看你怎么跟。', '来嘛，别怂。', '这把你压力大了吧。', '你要是开，你就输了。', '慢慢想，不着急。', '该你了，大师。'],
      '沉默': ['……', '（点点头）', '（喝了一口茶）', '（摸了摸杯沿）', '（憨憨地笑了笑）', '（把骰盅往前推了推）', '（看了你一眼）', '（没说话）', '（敲了敲桌子）', '（挠了挠头）']
    },
    fox: {
      '自信': ['这把，稳如泰山。', '我从不叫没底的数。', '年轻人，这个数你得认。', '你看我像骗人的样子吗？', '这数，我闭着眼都能叫。', '今晚手气正旺。', '不用多想，就是有。', '九爷叫的数，向来作数。', '喝口酒，你慢慢信。', '这把赢定了，不急。', '笃定。', '哈，这把没有悬念。'],
      '示弱': ['老了老了，眼神不行咯。', '手气背啊……随便叫个。', '哎，今晚怕是要输给你了。', '这把……难说，难说。', '我这手骰子，惨不忍睹。', '不瞒你说，我心里没底。', '输了就输了，图个乐呵。', '你手气好，我跟着混混。', '唉，凑合叫吧。', '这把我认怂，叫小点。'],
      '挑衅': ['你那点心思，我看得一清二楚。', '刚才那把，你手抖了吧？', '接着装，我陪你。', '你开一个我看看？', '小朋友，别太着急。', '你这表情，有点意思。', '来，让我看看你的胆子。', '上一把是运气，这把呢？', '我等着你犯错。', '嘴硬没用，骰子说话。'],
      '沉默': ['……', '（眯起眼睛）', '（慢慢转着酒杯）', '（嘴角一勾）', '（往椅背上一靠）', '（拨了拨灯芯）', '（不紧不慢地吹了吹茶）', '（看着你，不说话）', '（用指节轻敲骰盅）', '（哼了一声）']
    },
    crazy: {
      '自信': ['哈哈哈！这把天下无敌！', '我感觉骰子在对我笑！', '稳！稳得不得了！', '老天爷站我这边！', '今晚我就是骰神！', '闭眼都赢！', '你信不信我能叫到满桌！', '这把就是我的！', '嘿嘿，满的！', '骰子都听我的！'],
      '示弱': ['完了完了完了，瞎叫的！', '我也不知道我在干嘛哈哈！', '救命，这把好烂！', '随便啦随便啦！', '输就输，怕啥！', '我脑子一热就叫了！', '啊啊啊不管了！', '我好像数错了……管他呢！', '你猜我有没有？我也不知道！', '哎呀，手滑了手滑了！'],
      '挑衅': ['开啊！开啊！你开啊！', '你怂了？你肯定怂了！', '来来来，正面刚！', '我赌你不敢开！', '哈！看你那脸色！', '跟不跟？不跟就认输！', '刺激！再来！', '你要是开错了我笑一晚上！', '我就喜欢这种局！', '上啊！别磨蹭！'],
      '沉默': ['……嘿。', '（疯狂摇骰盅）', '（哼起了歌）', '（在椅子上晃来晃去）', '（冲你挤眉弄眼）', '（拍了一下桌子）', '（突然安静下来）', '（咧嘴大笑，没出声）', '（把骰盅转了三圈）', '（打了个响指）']
    }
  };
  var CHALLENGE_LINES = {
    honest: ['这个……我觉得不太可能，开吧。', '不好意思，我开了。', '这数有点大，开！', '老实说，我不信。', '开吧，看看。', '我数了数，不像。', '哎，我还是开了吧。', '太多了，开。', '这个我真不信，开。', '对不住，我得开一下。'],
    fox: ['开。', '年轻人，露馅了。', '你这把，虚。', '我等的就是这一下。开！', '可惜了，开。', '戏演得不错，开。', '这数，过了。', '开，别心疼。', '你刚才那句话出卖你了。', '掀开看看吧。'],
    crazy: ['开开开开开！', '我不信！开！', '哈！抓到你了吧！开！', '开！错了我请客！', '管它的，开！', '开！刺激！', '你肯定在骗我！开！', '我直觉说开！', '开！开！开！', '来，掀了它！']
  };
  var REACT = {
    honest: { win: ['嘿嘿，运气，运气。', '我就说吧，我不骗人。', '承让承让。', '哎呀，赢了一把。', '你看，老实人有好报。', '这把托你的福。'],
              lose: ['唉，我就知道……', '失算了失算了。', '你厉害，你厉害。', '算了，下把再来。', '我脸上写字了吗……', '哎，手心又出汗了。'] },
    fox: { win: ['嗯，在意料之中。', '年轻人，还得练。', '你的习惯，我记下了。', '这一手，我等很久了。', '承让。', '下次换个演法吧。'],
           lose: ['有点意思。', '这把算你的。', '哦？我小看你了。', '好，好，记住你了。', '老狐狸也有打盹的时候。', '你学得挺快。'] },
    crazy: { win: ['哈哈哈哈我就说吧！', '爽！再来！', '骰神附体！', '耶！', '你看你看，我说什么来着！', '刺激！太刺激了！'],
             lose: ['啊啊啊啊不服！', '再来再来！', '哈哈哈输了也爽！', '我不管，下把我赢！', '哎呀，玩脱了！', '刺激！再来一把！'] }
  };
  var PLAYER_CARDS = {
    '自信': ['这把我稳了。', '有就是有。', '数过了，放心。', '我手气不错。', '实打实的。', '别犹豫，就这个数。', '你可以信我。', '这把没悬念。', '我不说虚的。', '骰子在我这边。', '这数我有。'],
    '示弱': ['唉，手气一般……', '随便叫叫。', '这把有点虚……', '别开我啊。', '我也不确定。', '将就吧。', '今晚手太黑了。', '嗯……就这吧。', '你下手轻点。', '我先认个怂。'],
    '挑衅': ['你敢开吗？', '该你头疼了。', '接得住吗？', '来啊。', '别怂。', '你的表情出卖你了。', '开一个试试？', '慢慢想。', '你刚才手抖了。', '我看你怎么跟。'],
    '沉默': ['（不说话）', '（盯着对方）', '（喝了口茶）', '（敲敲桌子）', '（笑而不语）', '（转了转骰盅）', '（靠在椅背上）', '（面无表情）', '（打了个哈欠）', '（看向窗外）']
  };

  // ---------------- 数学 ----------------
  var _c = {};
  function choose(n, k) { if (k < 0 || k > n) return 0; var key = n + ',' + k; if (_c[key]) return _c[key]; var r = 1; for (var i = 1; i <= k; i++) r = r * (n - k + i) / i; return (_c[key] = r); }
  function binomPmf(n, p, k) { return choose(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k); }
  /** P(X >= k), X~Bin(n,p) */
  function binomTail(n, p, k) { if (k <= 0) return 1; if (k > n) return 0; var s = 0; for (var i = k; i <= n; i++) s += binomPmf(n, p, i); return Math.min(1, s); }
  function faceP(f, wild) { return (wild && f !== 1) ? 1 / 3 : 1 / 6; }
  function countMatch(dice, f, wild) { var c = 0; for (var i = 0; i < dice.length; i++) if (dice[i] === f || (wild && f !== 1 && dice[i] === 1)) c++; return c; }
  function rank(f) { return f === 1 ? 7 : f; }
  function bidGreater(a, b) { if (!b) return true; return a.q > b.q || (a.q === b.q && rank(a.f) > rank(b.f)); }
  /** 叫价者自己视角：该叫价成立的概率（只看自己骰子，对手骰子按先验） */
  function bidSupport(ownDice, oppN, bid, wild) { return binomTail(oppN, faceP(bid.f, wild), bid.q - countMatch(ownDice, bid.f, wild)); }
  function isBluff(ownDice, oppN, bid, wild) { return bidSupport(ownDice, oppN, bid, wild) < BLUFF_CUT; }

  /**
   * 听者视角：对手叫了 bid，"对手诈唬概率"为 beta，求叫价成立的后验概率。
   * 对手手里匹配数 k 的先验 Bin(oppN,p)；若对手老实，则其叫价应被自己手牌支撑：
   * L_honest(k) = clamp(P_对手视角成立(k)/BLUFF_CUT)^2；诈唬时与 k 无关。
   */
  function posteriorTrue(ownDice, oppN, bid, beta, wild, pow) {
    pow = pow == null ? LH_POW : pow;
    var p = faceP(bid.f, wild), mine = countMatch(ownDice, bid.f, wild), need = bid.q - mine;
    var num = 0, den = 0;
    for (var k = 0; k <= oppN; k++) {
      var pr = binomPmf(oppN, p, k);
      var sup = binomTail(ownDice.length, p, bid.q - k);
      var lh = Math.pow(sup, pow);
      var w = pr * ((1 - beta) * lh + beta * BLUFF_L);
      den += w; if (k >= need) num += w;
    }
    return den > 0 ? num / den : 0;
  }

  // ---------------- 状态 ----------------
  function defaults() {
    return { wild: true, personaWeights: null, aiModel: true, params: {} };
  }
  /**
   * newGame(opts) opts: {seed, wild, persona, aiModel, params}
   * params 可覆盖 PERSONAS 里的数值（模拟平衡用），如 {fox:{bluff:0.3}}；以及 {betaPrior:[a,b]}
   */
  function newGame(opts) {
    opts = Object.assign(defaults(), opts || {});
    var rng = RNG.make(opts.seed);
    var pid = opts.persona && PERSONAS[opts.persona] ? opts.persona : rng.pick(PERSONA_IDS);
    var persona = Object.assign({}, PERSONAS[pid], (opts.params && opts.params[pid]) || {});
    var prior = (opts.params && opts.params.betaPrior) || [1.5, 4.5];
    var tm = {}; TONES.forEach(function (t) { tm[t] = { b: 0, n: 0 }; });
    var s = {
      rng: rng, seed: opts.seed, wild: opts.wild !== false, aiModel: opts.aiModel !== false,
      persona: persona, lhPow: (opts.params && opts.params.lhPow) || LH_POW,
      dice: { p: START_DICE, a: START_DICE },
      hands: { p: [], a: [] },
      round: 0, bids: [], turn: null, over: false, winner: null,
      peekUsed: false, peeked: null,
      // AI 对玩家的模型
      model: { a: prior[0], b: prior[1], prior: prior.slice(), tone: tm, chOpp: 0, chDid: 0, notes: [], noteKeys: {} },
      history: [], // 每轮记录
      stats: { aiBids: 0, aiBluffs: 0, aiTone: {}, pBids: 0, pBluffs: 0, turns: 0 },
      usedLines: {}, lastLine: null
    };
    TONES.forEach(function (t) { s.stats.aiTone[t] = { n: 0, bluff: 0 }; });
    startRound(s, rng.chance(0.5) ? 'p' : 'a');
    return s;
  }
  function roll(s, n) { var a = []; for (var i = 0; i < n; i++) a.push(1 + s.rng.int(6)); return a.sort(); }
  function startRound(s, starter) {
    s.round++;
    s.hands.p = roll(s, s.dice.p); s.hands.a = roll(s, s.dice.a);
    s.bids = []; s.turn = starter; s.peeked = null;
  }
  function total(s) { return s.dice.p + s.dice.a; }
  function lastBid(s) { return s.bids.length ? s.bids[s.bids.length - 1] : null; }
  function isLegalBid(s, bid) {
    if (!bid || typeof bid.q !== 'number' || typeof bid.f !== 'number') return false;
    if (bid.q !== Math.floor(bid.q) || bid.f !== Math.floor(bid.f)) return false;
    if (bid.f < 1 || bid.f > 6 || bid.q < 1 || bid.q > total(s)) return false;
    return bidGreater(bid, lastBid(s));
  }
  /** 所有合法叫价（可限制数量上限） */
  function legalBids(s, maxQ) {
    var out = [], lb = lastBid(s), T = Math.min(total(s), maxQ || total(s));
    for (var q = lb ? lb.q : 1; q <= T; q++) for (var f = 1; f <= 6; f++) { var b = { q: q, f: f }; if (bidGreater(b, lb)) out.push(b); }
    return out;
  }
  function minQForFace(s, f) { var lb = lastBid(s); if (!lb) return 1; return rank(f) > rank(lb.f) ? lb.q : lb.q + 1; }

  // ---------------- 行动 ----------------
  /**
   * act(s, who, action) action: {type:'bid', q, f, tone, line, src} | {type:'challenge', tone, line, src}
   * 返回 {ok, error?, result?}；result 为开骰结果（round 结束）
   */
  function act(s, who, a) {
    if (s.over) return { ok: false, error: '对局已结束' };
    if (s.turn !== who) return { ok: false, error: '还没轮到' };
    var tone = TONES.indexOf(a.tone) >= 0 ? a.tone : '沉默';
    s.stats.turns++;
    if (a.type === 'challenge') {
      var lb = lastBid(s); if (!lb) return { ok: false, error: '还没人叫，不能开' };
      return { ok: true, result: resolve(s, who, a, tone) };
    }
    var bid = { q: a.q, f: a.f };
    if (!isLegalBid(s, bid)) return { ok: false, error: '叫价不合法' };
    var own = who === 'p' ? s.hands.p : s.hands.a, oppN = who === 'p' ? s.dice.a : s.dice.p;
    var rec = { who: who, q: bid.q, f: bid.f, tone: tone, line: a.line || '', src: a.src || 'local', bluff: isBluff(own, oppN, bid, s.wild), sup: +bidSupport(own, oppN, bid, s.wild).toFixed(3) };
    // 记录玩家对 AI 叫价的反应（AI 用来调整诈唬频率）
    if (who === 'p' && s.bids.length && lastBid(s).who === 'a') s.model.chOpp++;
    s.bids.push(rec);
    if (who === 'a') { s.stats.aiBids++; if (rec.bluff) s.stats.aiBluffs++; s.stats.aiTone[tone].n++; if (rec.bluff) s.stats.aiTone[tone].bluff++; }
    else { s.stats.pBids++; if (rec.bluff) s.stats.pBluffs++; }
    s.turn = who === 'p' ? 'a' : 'p';
    return { ok: true, bid: rec };
  }
  function resolve(s, who, a, tone) {
    var lb = lastBid(s);
    if (who === 'p' && lb.who === 'a') { s.model.chOpp++; s.model.chDid++; }
    var all = s.hands.p.concat(s.hands.a), cnt = countMatch(all, lb.f, s.wild);
    var bidTrue = cnt >= lb.q;
    var loser = bidTrue ? who : lb.who;
    var r = { round: s.round, challenger: who, challengeTone: tone, challengeLine: a.line || '', challengeSrc: a.src || 'local',
      bid: lb, count: cnt, bidTrue: bidTrue, loser: loser, hands: { p: s.hands.p.slice(), a: s.hands.a.slice() }, bids: s.bids.slice(), notes: [] };
    // AI 更新玩家模型（所有玩家叫价在揭骰后都能判断真假）
    if (s.aiModel) r.notes = updateModel(s, s.bids);
    s.history.push(r);
    s.dice[loser]--;
    if (s.dice[loser] <= 0) { s.over = true; s.winner = loser === 'p' ? 'a' : 'p'; s.turn = null; r.gameOver = true; r.winner = s.winner; }
    else startRound(s, loser);
    return r;
  }
  function updateModel(s, bids) {
    var m = s.model, notes = [];
    bids.forEach(function (b) {
      if (b.who !== 'p') return;
      if (b.bluff) m.a++; else m.b++;
      m.tone[b.tone].n++; if (b.bluff) m.tone[b.tone].b++;
    });
    // 生成"它的笔记"：某语气样本足够且明显偏离
    TONES.forEach(function (t) {
      var x = m.tone[t]; if (x.n < 3) return;
      var r = x.b / x.n, key = t + (r >= 0.6 ? 'B' : r <= 0.2 ? 'H' : '');
      if (key.length === t.length || m.noteKeys[key]) return;
      m.noteKeys[key] = 1;
      var txt = r >= 0.6 ? '你一「' + t + '」，多半是在吹。' : '你「' + t + '」的时候，倒是挺实在。';
      m.notes.push(txt); notes.push(txt);
    });
    var tr = trust(s);
    if (tr < 0.35 && !m.noteKeys.lowTrust) { m.noteKeys.lowTrust = 1; m.notes.push('总体来看，你的话不太能信。'); notes.push('总体来看，你的话不太能信。'); }
    if (tr > 0.8 && !m.noteKeys.highTrust) { m.noteKeys.highTrust = 1; m.notes.push('你是个老实人，叫的数基本作数。'); notes.push('你是个老实人，叫的数基本作数。'); }
    return notes;
  }
  /** AI 估计的玩家诈唬率（整体） */
  function playerBluffRate(s) { var m = s.model; return m.a / (m.a + m.b); }
  /** AI 对你的信任度 0~1 */
  function trust(s) { return 1 - playerBluffRate(s); }
  /** 模糊显示：返回 {level 0-4, label, fuzzy 0~1(带抖动)} */
  function trustView(s, jitterRng) {
    var t = trust(s), lv = t > 0.8 ? 4 : t > 0.65 ? 3 : t > 0.5 ? 2 : t > 0.35 ? 1 : 0;
    var labels = ['满腹狐疑', '不太信你', '将信将疑', '比较信你', '深信不疑'];
    var j = jitterRng ? (jitterRng() - 0.5) * 0.08 : 0;
    return { level: lv, label: labels[lv], fuzzy: Math.max(0.03, Math.min(0.97, t + j)) };
  }
  /** AI 对某语气下玩家的诈唬估计（分语气 Beta，先验取整体估计） */
  function toneBluffRate(s, tone) {
    var m = s.model, base = playerBluffRate(s), x = m.tone[tone] || { b: 0, n: 0 }, k = 3;
    return (base * k + x.b) / (k + x.n);
  }

  // ---------------- 本地 AI ----------------
  function aiBeta(s, tone) {
    var P = s.persona;
    if (!s.aiModel) return 0.33;
    var b = (1 - P.model) * 0.33 + P.model * (P.model >= 0.8 ? toneBluffRate(s, tone) : playerBluffRate(s));
    return Math.max(0.03, Math.min(0.95, b));
  }
  function aiBluffProb(s) {
    var P = s.persona, m = s.model;
    var pr = P.bluff;
    if (s.aiModel && m.chOpp >= 3) { var cr = m.chDid / m.chOpp; pr *= (1.25 - cr * 0.9); } // 你越爱开，它越少吹
    if (s.dice.a < s.dice.p) pr *= 1.15; // 落后时更敢赌
    return Math.max(0.02, Math.min(0.8, pr));
  }
  /** AI 对候选叫价的成立概率估计（若同点数，利用玩家上一口叫价的后验信息） */
  function aiEvalBid(s, bid, lastP, beta) {
    if (lastP && lastP.f === bid.f) return posteriorTrue(s.hands.a, s.dice.p, bid, beta, s.wild, s.lhPow);
    return bidSupport(s.hands.a, s.dice.p, bid, s.wild);
  }
  function raiseValue(p) { return 0.3 + 0.6 * p; }
  function weightedPick(rng, items, w) { return rng.weighted(items, w); }
  function pickTone(s, bluff) { var tb = bluff ? s.persona.toneBluff : s.persona.toneTrue; return weightedPick(s.rng, TONES, function (t) { return tb[t]; }); }
  function pickLine(s, pool, key) {
    var used = s.usedLines[key] || (s.usedLines[key] = {});
    var fresh = pool.filter(function (x) { return !used[x]; });
    if (!fresh.length) { s.usedLines[key] = used = {}; fresh = pool.slice(); }
    var l = s.rng.pick(fresh); used[l] = 1; return l;
  }
  /**
   * 本地 AI 决策。返回 {type:'bid'|'challenge', q, f, tone, line, bluff, why}
   * 不修改游戏规则状态（但会消耗 rng、记录用过的台词）。
   */
  function aiDecide(s) {
    var P = s.persona, rng = s.rng, lb = lastBid(s);
    var beta = lb ? aiBeta(s, lb.tone) : 0.33;
    var lastP = lb && lb.who === 'p' ? lb : null;
    var pTrue = lb ? posteriorTrue(s.hands.a, s.dice.p, lb, beta, s.wild, s.lhPow) : 1;
    var maxQ = lb ? lb.q + 2 + (rng.chance(P.jump) ? 1 : 0) : total(s);
    var cands = legalBids(s, maxQ).map(function (b) { return { q: b.q, f: b.f, p: aiEvalBid(s, b, lastP, beta) }; });
    var why = { pTrue: +pTrue.toFixed(3), beta: +beta.toFixed(3) };
    if (!cands.length) return mkChallenge(s, why);
    var best = cands.reduce(function (a, b) { return b.p > a.p ? b : a; });
    why.best = +best.p.toFixed(3);
    var noise = (rng() - 0.5) * 0.16;
    // 加注的价值 ≈ 成立概率 + "即使不成立对手也未必开"的余量
    why.raiseV = +raiseValue(best.p).toFixed(3);
    if (lb && (1 - pTrue) > why.raiseV - P.chBias + noise) return mkChallenge(s, why);
    // 叫：诈唬 or 老实
    var choice, bluffP = aiBluffProb(s);
    var bluffPool = cands.filter(function (c) { return c.p >= 0.12 && c.p < BLUFF_CUT; });
    if (lb) bluffPool = bluffPool.filter(function (c) { return c.q <= lb.q + 1 + (rng.chance(P.jump) ? 1 : 0); });
    if (bluffPool.length && rng.chance(bluffP)) {
      // 诈唬：偏好自己不太有的点数（误导），疯子更爱大数
      choice = weightedPick(rng, bluffPool, function (c) { return (0.5 + c.p) * (countMatch(s.hands.a, c.f, s.wild) <= 1 ? 1.5 : 1); });
    } else {
      var honest;
      if (!lb) {
        // 开局：在有把握(≥0.6)的叫价里偏向较大的数，给对手压力
        honest = cands.filter(function (c) { return c.p >= 0.6; });
        if (!honest.length) honest = [best];
        choice = weightedPick(rng, honest, function (c) { return c.p * Math.pow(c.q, 1.5 + P.jump * 2); });
      } else {
        var floor = Math.max(0.5, best.p - 0.15);
        honest = cands.filter(function (c) { return c.p >= floor; });
        if (!honest.length) honest = [best];
        // 强牌时偶尔价值加注（跳叫）
        choice = weightedPick(rng, honest, function (c) { return c.p * c.p * (1 + (c.q - lb.q) * P.jump); });
      }
    }
    var bl = isBluff(s.hands.a, s.dice.p, choice, s.wild);
    var tone = pickTone(s, bl);
    return { type: 'bid', q: choice.q, f: choice.f, tone: tone, bluff: bl, line: pickLine(s, LINES[P.id][tone], P.id + tone), why: why };
  }
  function mkChallenge(s, why) {
    var P = s.persona;
    return { type: 'challenge', tone: '挑衅', line: pickLine(s, CHALLENGE_LINES[P.id], P.id + 'ch'), why: why };
  }
  function reactLine(s, aiWon) { var P = s.persona; return pickLine(s, REACT[P.id][aiWon ? 'win' : 'lose'], P.id + (aiWon ? 'w' : 'l')); }
  /** 盯眼：查看 AI 一颗骰子（每局 1 次） */
  function peek(s) {
    if (s.peekUsed || s.over) return null;
    s.peekUsed = true; var i = s.rng.int(s.hands.a.length);
    s.peeked = { idx: i, val: s.hands.a[i], round: s.round };
    return s.peeked;
  }
  /** 给玩家抽 3 张台词卡（3 种不同语气，随机文字） + 默认沉默 */
  function drawCards(s, rng) {
    rng = rng || s.rng;
    var tones = rng.shuffle(TONES).slice(0, 3);
    return tones.map(function (t) { return { tone: t, text: rng.pick(PLAYER_CARDS[t]) }; });
  }
  /** 本地关键词语气分类（云端不可用/回退时） */
  var KW = {
    '示弱': ['唉', '哎', '随便', '将就', '不确定', '一般', '虚', '没底', '别开', '认怂', '手黑', '太黑', '轻点', '难说', '凑合', '算了', '完了', '惨', '不行'],
    '挑衅': ['敢', '别怂', '来啊', '接得住', '试试', '头疼', '手抖', '出卖', '有本事', '磨蹭', '跟不跟', '你开', '开一个', '怕了', '就这', '？', '?'],
    '自信': ['稳', '有就是有', '放心', '实打实', '信我', '没悬念', '有底', '把握', '肯定', '绝对', '必', '数过', '没问题', '赢定']
  };
  /** 本地关键词语气分类（云端不可用/回退时） */
  function classifyLocal(text) {
    var t = String(text || '').trim();
    var core = t.replace(/（[^）]*）|\([^)]*\)|[…\.。，,！!\s~～]/g, '');
    if (!core) return '沉默';
    var best = '自信', bs = 0;
    ['示弱', '挑衅', '自信'].forEach(function (k) { var sc = 0; KW[k].forEach(function (w) { if (t.indexOf(w) >= 0) sc++; }); if (sc > bs) { bs = sc; best = k; } });
    return best;
  }

  // ---------------- 云端 prompt ----------------
  function bidText(b) { return b.q + ' 个 ' + b.f; }
  /**
   * 云端：LLM 扮演对手"说话"。决策（叫/开、语气）由本地概率 AI 决定，LLM 只把它演出来；
   * 若玩家自由输入了台词，同时让 LLM 给玩家台词归类语气（用于 AI 建模）。
   * @param s 状态 @param dec aiDecide 的结果 @param playerText 玩家最后一句自由台词（可空）
   */
  function buildLinePrompt(s, dec, playerText) {
    var P = s.persona, lb = lastBid(s);
    var sys = '你在一款中文吹牛骰（大话骰）游戏里扮演玩家的对手"' + P.who + '"，性格：' + P.name + '——' + P.desc +
      '\n你只负责说一句符合性格和指定语气的台词（≤24字，口语，可带动作描写如"（眯眼）"）。' +
      '\n硬性要求：不得透露自己骰子的点数或个数，不得承认/暗示自己在诈唬，不得出现阿拉伯数字，不要解释规则。' +
      '\n只输出 JSON：{"line":"台词","player_tone":"自信|示弱|挑衅|沉默|null"}';
    var ctx = '局势：第' + s.round + '轮；你剩 ' + s.dice.a + ' 颗骰，对方剩 ' + s.dice.p + ' 颗。' +
      (lb ? '对方刚叫"' + bidText(lb) + '"（语气：' + lb.tone + '）。' : '这轮由你先叫。') +
      '\n你的动作：' + (dec.type === 'challenge' ? '开！（质疑对方）' : '叫"' + bidText(dec) + '"') +
      '；你这手' + (dec.type === 'challenge' ? '是在质疑' : (dec.bluff ? '其实是在诈唬（心虚，但别说出来）' : '是有底气的真货')) +
      '。\n要求语气：' + dec.tone + (P.id === 'honest' && dec.bluff ? '（老实人心虚时会话多、结巴）' : '') +
      (P.id === 'fox' ? '（老狐狸：老练、慢条斯理、带点调侃）' : '') + (P.id === 'crazy' ? '（疯子：咋咋呼呼、跳脱）' : '') +
      '\n参考风格（勿照抄）：' + LINES[P.id][dec.tone === '挑衅' && dec.type === 'challenge' ? '挑衅' : dec.tone].slice(0, 3).join(' / ') +
      (playerText ? '\n另：对方刚才说的话是「' + String(playerText).slice(0, 60) + '」，请判断其语气填入 player_tone（四选一）。' : '\nplayer_tone 填 null。');
    return [{ role: 'system', content: sys }, { role: 'user', content: ctx }];
  }
  var LEAK_RE = /[0-9０-９]|[一二三四五六七八九十两]\s*[个颗粒]|我(?:在|是在)?(?:诈|骗|吹|虚)|其实我没|我没有|骗你的|假的|诈唬/;
  /** 解析 + 校验云端台词。非法返回 null（触发回退） */
  var ZH = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  /** 把台词里"报出本次叫价"的部分（如"三个五""仨六""四颗四"）去掉——叫价本就是公开信息，不算泄露；
   *  但"我有三个五"这类声称自己手牌的说法仍算泄露。返回去掉后的文本，或 null 表示泄露。 */
  function stripBid(line, dec) {
    if (!dec || dec.type !== 'bid') return line;
    var qs = [ZH[dec.q] || '', dec.q === 2 ? '两|俩' : '', dec.q === 3 ? '仨' : ''].filter(Boolean).join('|');
    var fs = [ZH[dec.f], dec.f === 1 ? '幺' : ''].filter(Boolean).join('|');
    var re = new RegExp('(' + qs + ')\\s*(?:个|颗|只|粒)?\\s*(' + fs + ')(?:点|字)?', 'g');
    var leak = false;
    var out = line.replace(re, function (m, a, b, off) { if (/我(?:手里|手上)?(?:就|还)?有\s*$/.test(line.slice(0, off))) leak = true; return '◇'; });
    out = out.replace(new RegExp('(' + fs + ')(?:字头|点)', 'g'), '◇');
    return leak ? null : out;
  }
  function parseLineReply(text, dec) {
    var j = null;
    if (typeof text === 'string') {
      var t = text.replace(/```(?:json)?/gi, ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
      if (a >= 0 && b > a) { try { j = JSON.parse(t.slice(a, b + 1)); } catch (e) { j = null; } }
    }
    if (!j || typeof j.line !== 'string') return null;
    var line = j.line.trim().replace(/^["“「]|["”」]$/g, '');
    if (line.length < 1 || line.length > 40) return null;
    var chk = stripBid(line, dec);
    if (chk == null || LEAK_RE.test(chk)) return null;
    var pt = TONES.indexOf(j.player_tone) >= 0 ? j.player_tone : null;
    return { line: line, playerTone: pt };
  }

  // ---------------- 自测 ----------------
  /** 简单脚本玩家（概率派）：供 selfTest / 页面 __smoke 使用 */
  function simplePlayer(s, rng) {
    var lb = lastBid(s);
    if (lb) { var pt = posteriorTrue(s.hands.p, s.dice.a, lb, 0.35, s.wild); if (pt < 0.5) return { type: 'challenge', tone: '挑衅' }; }
    var c = legalBids(s, lb ? lb.q + 1 : total(s)).map(function (b) { return { q: b.q, f: b.f, p: bidSupport(s.hands.p, s.dice.a, b, s.wild) }; });
    if (!c.length) return { type: 'challenge', tone: '挑衅' };
    var ok = c.filter(function (x) { return x.p >= 0.5; });
    var pick = ok.length ? ok[ok.length - 1] : c[0];
    if (!lb) pick = ok.length ? ok[Math.floor(ok.length / 2)] : c[0];
    return { type: 'bid', q: pick.q, f: pick.f, tone: rng.pick(TONES) };
  }
  function playGame(seed, playerFn, opts) {
    var s = newGame(Object.assign({ seed: seed }, opts || {})), guard = 0, prng = RNG.make((seed || 1) * 7 + 3);
    while (!s.over && guard++ < 500) {
      var r;
      if (s.turn === 'p') { r = act(s, 'p', playerFn(s, prng)); if (!r.ok) r = act(s, 'p', { type: lastBid(s) ? 'challenge' : 'bid', q: 1, f: 2, tone: '沉默' }); }
      else { var d = aiDecide(s); r = act(s, 'a', d); if (!r.ok) throw new Error('AI 非法动作 ' + JSON.stringify(d)); }
    }
    return { s: s, guard: guard };
  }
  function selfTest() {
    var g1 = playGame(42, simplePlayer), g2 = playGame(7, simplePlayer, { persona: 'fox' });
    var ok = g1.s.over && g2.s.over && parseLineReply('{"line":"（眯眼）有点意思。","player_tone":"挑衅"}') && !parseLineReply('{"line":"我有三个五"}') && !!parseLineReply('{"line":"（拍桌）三个五！"}', { type: 'bid', q: 3, f: 5 }) && !parseLineReply('{"line":"我有三个五"}', { type: 'bid', q: 3, f: 5 });
    return { ok: !!ok, turns: g1.s.stats.turns + g2.s.stats.turns, rounds: g1.s.round + g2.s.round, winners: [g1.s.winner, g2.s.winner], persona: [g1.s.persona.id, g2.s.persona.id] };
  }

  return {
    TONES: TONES, PERSONAS: PERSONAS, PERSONA_IDS: PERSONA_IDS, LINES: LINES, CHALLENGE_LINES: CHALLENGE_LINES, PLAYER_CARDS: PLAYER_CARDS, BLUFF_CUT: BLUFF_CUT,
    binomTail: binomTail, raiseValue: raiseValue, faceP: faceP, countMatch: countMatch, bidGreater: bidGreater, bidSupport: bidSupport, isBluff: isBluff, posteriorTrue: posteriorTrue,
    newGame: newGame, lastBid: lastBid, isLegalBid: isLegalBid, legalBids: legalBids, minQForFace: minQForFace, total: total,
    act: act, aiDecide: aiDecide, reactLine: reactLine, peek: peek, drawCards: drawCards, classifyLocal: classifyLocal,
    trust: trust, trustView: trustView, playerBluffRate: playerBluffRate, toneBluffRate: toneBluffRate,
    buildLinePrompt: buildLinePrompt, parseLineReply: parseLineReply, bidText: bidText,
    simplePlayer: simplePlayer, playGame: playGame, selfTest: selfTest
  };
});

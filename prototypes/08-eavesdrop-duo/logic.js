/* 隔墙有耳 · 纯逻辑（无 DOM）
 * 混合形式：06「默契频道」的 AI 队友互相建模 + 对抗/社交推理（AI 窃听者）。
 * 你 + AI 队友 vs AI 窃听者。每轮一条语义刻度 + 秘密目标，出题者给一个词，窃听者先公开猜（并说出推理），队友再猜。
 * 窃听者猜得不比队友差（误差 ≤ 队友）就把这一轮的分抢走。
 * 不对称：队友有你的私有模型（局内 + 跨局：你的刻度偏差、你们共同用过的词「暗号本」），
 *         窃听者只有公开信息（词的公认值 + 本局揭晓记录；人设「老八」还会把往局揭晓记进小本本，按局衰减）。
 * 复用 06 的词库（SPECTRA）、队友人设（PERSONAS）与队友读词函数（aiVal）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'), require('../06-wavelength-duo/logic.js'));
  else root.GameLogic = factory(root.RNG, root.GameLogic);
})(typeof self !== 'undefined' ? self : this, function (RNG, W) {
  'use strict';
  if (!W || !W.SPECTRA || !W.PERSONAS || !W.aiVal) throw new Error('08 需要先加载 06-wavelength-duo/logic.js');

  var SPECTRA = W.SPECTRA, SPEC_BY_ID = {};
  SPECTRA.forEach(function (s) { SPEC_BY_ID[s.id] = s; });
  var hu = W._hu || function (s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return (h / 4294967295) * 2 - 1; };
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function c100(x) { return Math.round(clamp(x, 0, 100)); }
  function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function erf(x) { var s = x < 0 ? -1 : 1; x = Math.abs(x); var t = 1 / (1 + 0.3275911 * x); var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
  function Phi(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }

  // ---------------- 角色 ----------------
  // 队友：沿用 06 的三位人设（自己的刻度偏差 a/b/quirk），加上本作的"造暗号"倾向与台词
  var MATE_EXTRA = {
    wen: { coin: 0.25, tau: 0.25, lines: { book: ['老规矩。', '你记得的那个意思。'], lex: ['就字面意思，稳一点。', '这个词应该不会错。'], coin: ['这回合横竖要被听走，不如造个暗号：记住它。'] } },
    yan: { coin: 0.45, tau: 0.35, lines: { book: ['懂的都懂！', '上次那个！你懂！'], lex: ['冲就完事了！', '这词够鲜明吧！'], coin: ['新暗号诞生！揭晓后它就是我们的了！'] } },
    mo: { coin: 0.7, tau: 0.5, lines: { book: ['……你应该还记得。', '想想我们以前。'], lex: ['换个角度想。', '字面之下还有一层。'], coin: ['一个只属于我们的词。这轮当学费。'] } }
  };
  var MATES = {};
  Object.keys(W.PERSONAS).forEach(function (k) { if (MATE_EXTRA[k]) MATES[k] = Object.assign({}, W.PERSONAS[k], MATE_EXTRA[k]); });

  // 窃听者：只用公开信息。learn=局内揭晓记忆权重；bias=是否学说话人的刻度偏差；keep=跨局小本本保留率（0=每局从零开始）
  var EAVES = {
    feng: { id: 'feng', name: '听风', icon: '🦉', tag: '耳朵灵、局内学得快，但每局从零开始', learn: 0.9, bias: 1, keep: 0, noise: 3, quirk: 3,
      pre: ['嗯哼，', '让我听听……', '隔着墙也听得清：'], win: ['这分我收下了。', '你们的悄悄话，我听懂了。'], lose: ['可恶，又是你们的暗号……', '这个我真没听懂。'], learnL: '记下了：「{w}」= {t}。' },
    ba: { id: 'ba', name: '老八', icon: '🐦', tag: '局内学得慢，但把你们以前的暗号记在小本本上', learn: 0.7, bias: 0.6, keep: 0.6, noise: 4, quirk: 4,
      pre: ['嘎，', '翻翻我的小本本……', '老八我呀，'], win: ['嘎嘎，抢到了！', '小本本又立功了。'], lose: ['嘎？这个没记过……', '你们又换了新词。'], learnL: '记进小本本：「{w}」= {t}。' }
  };

  // 队友在本地模式下"造暗号"时的词池（与刻度无关的私房词；揭晓后才有意义）
  var COIN_POOL = ['老地方', '那个下午', '三号柜', '阿嬷拖鞋', '小黄鸭', '火车头', '半杯水', '旧雨伞', '绿皮本', '月亮井', '歪脖树', '二号桥',
    '纸飞机', '老槐树', '七楼', '南瓜灯', '跳房子', '橘子汽水', '铁皮盒', '回形针', '啤酒盖', '蒲公英', '风筝线', '大头贴', '玻璃珠', '小卖部',
    '后门', '那把吉他', '周三', '老猫', '红围巾', '自行车铃', '蓝窗户', '旧磁带', '天台', '第九排'];

  // ---------------- 平衡参数 ----------------
  var CFG_V0 = { name: 'v0', rounds: 8, specsPerGame: 4, pool: 10, bands: [[5, 4], [12, 3], [20, 2]], steal: true, tieToE: true,
    aSd: 0.25, bSd: 12, noiseSd: 11, decay: 0.7, guessObsW: 0.6, mateNoise: 2, minGap: 3, coinThr: 0.9, coinCap: 2, bookSd: 4, goal: 0, baKeep: 0.6, dossierDecay: 0.6, cloudEvGuard: 0, cloudGuessW: 0.5, tauScale: 1, eNoiseEV: false };
  var CFG_V1 = Object.assign({}, CFG_V0, { name: 'v1' });
  // >>> BALANCE V1（由 sim 驱动，详见 research/08-eavesdrop-duo.md）
  // v0 问题：随机/摆烂画像也有 ~50% 胜率（双方都低分时"比窃听者多"是掷硬币）；老八的小本本衰减太快，跨局复用暗号几乎不贬值。
  Object.assign(CFG_V1, { goal: 12, baKeep: 0.85, dossierDecay: 0.8 });
  // 云端（见 research/data/08-eavesdrop-duo-cloud-v0.json → -cloud.json）：LLM 出题需达到本地最优期望分的 70%；猜题融合权重 0.5→0.25
  Object.assign(CFG_V1, { cloudEvGuard: 0.7, cloudGuessW: 0.25 });
  // 试玩者访谈(LLM) n=1 暴露：墨墨在第 1 局所有候选期望都低时几乎随机挑词（「西瓜」指 6）。
  // → 队友挑词温度 ×0.4（更贪心），期望分把窃听者 ±noise 的不确定性平均进去（不再把"它大概会猜偏一点"的词当成必输）
  Object.assign(CFG_V1, { tauScale: 0.4, eNoiseEV: true });
  // <<<
  var CFG = CFG_V1;

  // ---------------- 小型贝叶斯线性回归 y = A·x + B（x、y 都以 50 为中心） ----------------
  function zs() { return { xx: 0, x: 0, n: 0, xy: 0, y: 0 }; }
  function blrAdd(S, x, y, w) { S.xx += w * x * x; S.x += w * x; S.n += w; S.xy += w * x * y; S.y += w * y; }
  function blrPost(S, aSd, bSd, ns) {
    var s2 = ns * ns, ia = 1 / (aSd * aSd);
    var p00 = ia + S.xx / s2, p01 = S.x / s2, p11 = 1 / (bSd * bSd) + S.n / s2;
    var r0 = ia * 1 + S.xy / s2, r1 = S.y / s2;
    var det = p00 * p11 - p01 * p01;
    var C = [[p11 / det, -p01 / det], [-p01 / det, p00 / det]];
    return { A: C[0][0] * r0 + C[0][1] * r1, B: C[1][0] * r0 + C[1][1] * r1, C: C };
  }
  function blrPredict(p, v) { var x = v - 50; return { mu: 50 + p.A * x + p.B, v: x * x * p.C[0][0] + 2 * x * p.C[0][1] + p.C[1][1] }; }
  function robustAdd(S, cfgA, v, y, w) {
    var p = blrPost(S, cfgA.aSd, cfgA.bSd, cfgA.noiseSd), res = y - blrPredict(p, v).mu;
    blrAdd(S, v - 50, y - 50, w / (1 + (res / 20) * (res / 20)));
  }

  // ---------------- 跨局存档（carry） ----------------
  // M：队友对你读/用词的回归；book：你们共同的历史（刻度|词 → 揭晓位置）；dossier：老八的小本本
  function newCarry() { return { M: zs(), book: {}, dossier: {}, games: 0, pool: null, stats: { won: 0, played: 0 } }; }
  function cloneCarry(c) { return JSON.parse(JSON.stringify(c)); }
  function key(specId, w) { return specId + '|' + w; }

  function newGame(opt) {
    opt = opt || {};
    var cfg = Object.assign({}, CFG, opt.cfg || {});
    var seed = opt.seed == null ? (Math.random() * 1e9) >>> 0 : opt.seed;
    var r = RNG.make(seed);
    var carry = opt.carry ? cloneCarry(opt.carry) : newCarry();
    if (opt.carry) Object.keys(carry.M).forEach(function (k) { carry.M[k] *= cfg.decay; });
    carry.games = (carry.games || 0) + 1;
    if (!carry.pool) carry.pool = r.shuffle(SPECTRA).slice(0, cfg.pool).map(function (s) { return s.id; });
    var P = MATES[opt.mate] || MATES.wen, E = EAVES[opt.eaves] || EAVES.feng;
    // 本局 4 条刻度各出现 2 次：前半 4 轮一轮一条，后半再来一遍（同一招可能被"听过"）
    var four = r.shuffle(carry.pool).slice(0, cfg.specsPerGame);
    var a = r.shuffle(four), b = r.shuffle(four);
    if (b[0] === a[a.length - 1]) b.push(b.shift());
    var specs = a.concat(b).slice(0, cfg.rounds).map(function (id) { return SPEC_BY_ID[id]; });
    // 第三轮（评审：08 只做 06 的进阶模式，必须有教程关；不加机制）：教程关 = 3 轮、目标 6 分、第 2 轮（你出题）预置一个"上次留下的暗号"
    if (opt.tutorial) { cfg.rounds = 3; cfg.goal = 6; }
    var G = { tutorial: !!opt.tutorial, seed: seed, r: r, cfg: cfg, P: P, E: E, carry: carry, gameNo: carry.games, specs: specs, round: 0, scoreT: 0, scoreE: 0,
      eMem: { seen: {}, S: { you: zs(), mate: zs() } }, history: [], cur: null, over: false, coins: 0, coinUsed: {} };
    startRound(G);
    return G;
  }

  function startRound(G) {
    var r = G.r, spec = G.specs[G.round];
    var type = G.round % 2 === 0 ? 'mate' : 'you';
    var cur = { n: G.round + 1, type: type, spec: spec, target: r.range(4, 96), clue: null, eaves: null, guess: null, src: {} };
    if (type === 'you') {
      var sorted = spec.words.slice().sort(function (x, y) { return x.c - y.c; });
      var hand = [], k = sorted.length / 6;
      for (var i = 0; i < 6; i++) hand.push(r.pick(sorted.slice(Math.floor(i * k), Math.floor((i + 1) * k))));
      cur.hand = r.shuffle(hand).map(function (e) { return e.w; });
      if (G.tutorial && G.round === 1) { // 教程：暗号本里预置一条（窃听者没听过、只有你和队友知道）
        var tk = key(spec.id, '老地方');
        if (!G.carry.book[tk]) G.carry.book[tk] = { w: '老地方', spec: spec.id, pos: cur.target, n: 2, by: 'you', c: null, g: 0, lastG: 0, tut: true };
      }
    }
    G.cur = cur;
    return cur;
  }

  // ---------------- 暗号本 ----------------
  function bookOf(G, specId) {
    var out = [];
    Object.keys(G.carry.book).forEach(function (k) { var b = G.carry.book[k]; if (b.spec === specId) out.push(b); });
    return out.sort(function (x, y) { return x.pos - y.pos; });
  }
  /** 窃听者对某个词的"知情程度"：seen=本局听过；dossier=小本本里有（权重 wt）；fresh=没听过 */
  function eStatus(G, specId, w) {
    var k = key(specId, w);
    if (G.eMem.seen[k] != null) return { s: 'seen', pos: G.eMem.seen[k] };
    var d = G.E.keep > 0 && G.carry.dossier[k];
    if (d) { var wt = G.cfg.baKeep * Math.pow(G.cfg.dossierDecay, Math.max(0, G.gameNo - d.g - 1)); if (wt > 0.05) return { s: 'dossier', pos: d.pos, wt: wt }; }
    return { s: 'fresh' };
  }
  /** 你出题轮可选的私房词（暗号本里本刻度的词） */
  function bookOptions(G) {
    var spec = G.cur.spec;
    return bookOf(G, spec.id).map(function (b) {
      var st = eStatus(G, spec.id, b.w);
      return { w: b.w, pos: b.pos, n: b.n, by: b.by, coined: b.c == null, priv: b.c == null || Math.abs(b.pos - b.c) >= 10, e: st };
    });
  }

  // ---------------- 解析一个线索词 ----------------
  function lexOf(spec, w) { for (var i = 0; i < spec.words.length; i++) if (spec.words[i].w === w) return spec.words[i]; return null; }
  function nearLex(spec, t) {
    var best = null, bs = 0;
    spec.words.forEach(function (e) {
      var sc = 0; for (var j = 0; j < t.length; j++) if (e.w.indexOf(t[j]) >= 0) sc++;
      var ratio = sc / Math.max(t.length, e.w.length);
      if (sc > 0 && ratio > bs) { bs = ratio; best = e; }
    });
    return best;
  }
  function cleanWord(text) { return String(text || '').replace(/[\s，。！？,.!?"'“”「」]/g, '').slice(0, 8); }
  /** 把一个词解析成线索对象；非法返回 {error} */
  function resolveClue(G, text, by) {
    var spec = G.cur.spec, w = cleanWord(text);
    if (!w) return { error: '请写一个词。' };
    if (/\d/.test(w)) return { error: '不能用数字。' };
    var lex = lexOf(spec, w);
    if (!lex && (w.indexOf(spec.l) >= 0 || w.indexOf(spec.r) >= 0)) return { error: '不能直接用刻度两端的词（' + spec.l + '/' + spec.r + '）。' };
    var b = G.carry.book[key(spec.id, w)];
    var kind = b ? 'book' : lex ? 'lex' : 'coin';
    var near = !lex ? nearLex(spec, w) : null;
    return { word: w, key: key(spec.id, w), kind: kind, c: lex ? lex.c : null, s: lex ? lex.s : null, v: lex ? W.aiVal(G.P, spec, lex) : null,
      bookPos: b ? b.pos : null, near: near ? near.w : null, by: by };
  }

  // ---------------- 窃听者：只用公开信息的估计 ----------------
  function eSpeakerPost(G, who) { return blrPost(G.eMem.S[who], 0.25, 12, 11); }
  /** 窃听者对 speaker 说出的线索的确定性估计 {mu, sd, basis, ...}（UI/队友/画像都可以读：它的推理是公开的） */
  function eavesEstimate(G, who, clue) {
    var spec = G.cur.spec, E = G.E, st = eStatus(G, spec.id, clue.word);
    var prior, basis, extra = {};
    var lex = lexOf(spec, clue.word);
    if (lex) {
      var c = lex.c + E.quirk * hu(E.id + '|' + clue.key);
      var p = eSpeakerPost(G, who);
      var pr = blrPredict(p, c);
      var mu0 = E.bias * pr.mu + (1 - E.bias) * c;
      prior = { mu: mu0, sd: Math.sqrt(pr.v) + lex.s * 0.6 + 3 };
      basis = 'lex'; extra.c = Math.round(c); extra.B = Math.round(p.B * E.bias); extra.A = p.A;
    } else {
      var nl = nearLex(spec, clue.word);
      if (nl) { prior = { mu: nl.c, sd: 18 }; basis = 'near'; extra.near = nl.w; extra.c = nl.c; }
      else { prior = { mu: 50, sd: 28 }; basis = 'blind'; }
    }
    var mu = prior.mu, sd = prior.sd;
    if (st.s === 'seen') { mu = E.learn * st.pos + (1 - E.learn) * prior.mu; sd = 6; basis = 'seen'; extra.pos = st.pos; }
    else if (st.s === 'dossier') { mu = st.wt * st.pos + (1 - st.wt) * prior.mu; sd = 8 + 10 * (1 - st.wt); basis = 'dossier'; extra.pos = st.pos; extra.wt = st.wt; }
    return Object.assign({ mu: clamp(mu, 0, 100), sd: sd, basis: basis, who: who }, extra);
  }
  function eavesGuessLocal(G) {
    var cur = G.cur, who = cur.type === 'you' ? 'you' : 'mate';
    var est = eavesEstimate(G, who, cur.clue);
    var g = c100(est.mu + clamp(gauss(G.r), -2, 2) * G.E.noise);
    return { guess: g, est: est, line: eavesLine(G, est, g) };
  }
  function eavesLine(G, est, g) {
    var E = G.E, w = cur(G).clue.word, side, R = cur(G).spec.r, Lp = cur(G).spec.l, who = est.who === 'you' ? '你' : G.P.name, s;
    if (est.basis === 'seen') s = '「' + w + '」？这局你们用它指过 ' + est.pos + '，我照抄。';
    else if (est.basis === 'dossier') s = '「' + w + '」……小本本上记过，你们以前用它指 ' + est.pos + '，有点印象。';
    else if (est.basis === 'lex') {
      s = '「' + w + '」按常理在 ' + est.c + ' 左右';
      if (Math.abs(est.B) >= 4) { side = est.B > 0 ? R : Lp; s += '，' + who + '这局习惯往' + side + '偏 ' + Math.abs(est.B); }
      s += '。';
    } else if (est.basis === 'near') s = '没听过「' + w + '」，字面上像「' + est.near + '」，就按那个来。';
    else s = '「' + w + '」是你们的黑话吧？听不懂，只能押中间。';
    return G.r.pick(E.pre) + s + '我押 ' + g + '。';
  }
  function cur(G) { return G.cur; }
  function setEaves(G, e, src) { G.cur.eaves = { guess: c100(e.guess), line: e.line, est: e.est }; G.cur.src.eaves = src; }

  // ---------------- 队友：私有模型 ----------------
  function matePost(G) { var c = G.cfg; return blrPost(G.carry.M, c.aSd, c.bSd, c.noiseSd); }
  /** 队友预测：你会把它的某个词读到哪（kind='read'），或你用某个词时目标在哪（kind='use'）。两者共用同一个回归（同 06 默认） */
  function mateEstimate(G, clue) {
    var spec = G.cur.spec, b = G.carry.book[key(spec.id, clue.word)];
    if (b) return { mu: b.pos, sd: G.cfg.bookSd + 6 / b.n, basis: 'book' };
    var lex = lexOf(spec, clue.word);
    if (lex) {
      var p = matePost(G), pr = blrPredict(p, W.aiVal(G.P, spec, lex));
      return { mu: clamp(pr.mu, 0, 100), sd: Math.sqrt(pr.v + lex.s * lex.s), basis: 'lex' };
    }
    var nl = nearLex(spec, clue.word);
    if (nl) return { mu: W.aiVal(G.P, spec, nl), sd: 20, basis: 'near', near: nl.w };
    return { mu: 50, sd: 30, basis: 'blind' };
  }
  /** 期望得分：猜测者 ~N(mu,sd)，窃听者误差 dE（平局归窃听者） */
  function evVsE(G, mu, sd, T, dE) {
    var bands = G.cfg.bands, ev = 0, prevP = 0;
    for (var i = 0; i < bands.length; i++) {
      var rr = G.cfg.steal ? Math.min(bands[i][0], dE - 0.5) : bands[i][0];
      var P = rr <= 0 ? 0 : Phi((T + rr - mu) / sd) - Phi((T - rr - mu) / sd);
      P = Math.max(P, prevP);
      ev += bands[i][1] * (P - prevP); prevP = P;
    }
    return ev;
  }
  /** 同上，但把窃听者的猜测噪声平均进去（eNoiseEV=true 时） */
  function evVsEN(G, mu, sd, T, eMu) {
    if (!G.cfg.eNoiseEV) return evVsE(G, mu, sd, T, Math.abs(eMu - T));
    var n = G.E.noise * 1.2, s = 0;
    [-n, 0, n].forEach(function (o) { s += evVsE(G, mu, sd, T, Math.abs(eMu + o - T)); });
    return s / 3;
  }
  /** 队友出题的候选：词库 16 词 + 暗号本里本刻度的词 */
  function mateCandidates(G) {
    var spec = G.cur.spec, T = G.cur.target, seen = {}, out = [];
    function add(w) {
      if (seen[w]) return; seen[w] = 1;
      var cl = resolveClue(G, w, 'mate'); if (cl.error) return;
      var me = mateEstimate(G, cl), ee = eavesEstimate(G, 'mate', cl);
      var ev = evVsEN(G, me.mu, me.sd + 3, T, ee.mu);
      out.push({ cl: cl, me: me, ee: ee, ev: ev });
    }
    bookOf(G, spec.id).forEach(function (b) { add(b.w); });
    spec.words.forEach(function (e) { add(e.w); });
    return out;
  }
  function mateClueLocal(G) {
    var P = G.P, cs = mateCandidates(G), cfg = G.cfg;
    var best = cs.reduce(function (a, b) { return b.ev > a.ev ? b : a; });
    // 横竖要被听走：造一个新暗号（当学费），揭晓后成为你们的私有词
    if (best.ev < cfg.coinThr && G.coins < cfg.coinCap && G.r() < P.coin) {
      var pool = COIN_POOL.filter(function (w) { return !G.carry.book[key(G.cur.spec.id, w)] && !lexOf(G.cur.spec, w) && !G.coinUsed[w] && !resolveClue(G, w, 'mate').error; });
      if (pool.length) {
        var w = G.r.pick(pool); G.coins++; G.coinUsed[w] = 1;
        var cl = resolveClue(G, w, 'mate');
        return Object.assign(cl, { line: G.r.pick(P.lines.coin), ev: 0, mu: 50 });
      }
    }
    var tau = P.tau * G.cfg.tauScale;
    var pick = G.r.weighted(cs, function (c) {
      var st = 0;
      if (P.style === 'vivid' && c.cl.c != null) st = 0.004 * Math.abs(c.cl.c - 50);
      if (P.style === 'odd') st = 0.15 * hu('odd' + G.seed + c.cl.key);
      if (P.style === 'safe') st = -0.01 * c.me.sd;
      return Math.exp((c.ev + st - best.ev) / tau);
    });
    var kind = pick.cl.kind;
    return Object.assign(pick.cl, { line: G.r.pick(P.lines[kind === 'book' ? 'book' : 'lex']), ev: pick.ev, mu: Math.round(pick.me.mu) });
  }
  function setClue(G, clue, src) { G.cur.clue = clue; G.cur.src.clue = src; }
  /** 队友猜你的词：看了窃听者的公开猜测后，避免和它撞车（平局归窃听者） */
  function mateGuessLocal(G) {
    var me = mateEstimate(G, G.cur.clue);
    var g = me.mu + gauss(G.r) * G.cfg.mateNoise;
    g = avoidTie(G, g, me.mu);
    return { guess: c100(g), mu: Math.round(me.mu), sd: Math.round(me.sd), basis: me.basis, thought: mateThought(G, me) };
  }
  function avoidTie(G, g, mu) {
    var e = G.cur.eaves ? G.cur.eaves.guess : null;
    if (e == null || !G.cfg.steal) return g;
    if (Math.abs(g - e) < G.cfg.minGap) { var dir = mu > e ? 1 : mu < e ? -1 : (G.r() < 0.5 ? -1 : 1); g = e + dir * G.cfg.minGap; }
    return g;
  }
  function mateThought(G, me) {
    var w = G.cur.clue.word, e = G.cur.eaves;
    if (me.basis === 'book') return '「' + w + '」！我们的老词，你上次用它指 ' + Math.round(me.mu) + '。' + (e && Math.abs(e.guess - me.mu) > 10 ? G.E.name + '没听懂。' : '');
    if (me.basis === 'blind') return '「' + w + '」……新暗号？我只能瞎蒙了，揭晓后我会记住。';
    if (me.basis === 'near') return '没学过「' + w + '」，按「' + me.near + '」的感觉来。';
    var p = matePost(G);
    var s = Math.abs(p.B) >= 3 ? '按我对你的了解（你偏' + (p.B > 0 ? G.cur.spec.r : G.cur.spec.l) + ' ' + Math.round(Math.abs(p.B)) + '）' : '按字面';
    return s + '，我觉得是 ' + Math.round(me.mu) + (e && Math.abs(e.guess - me.mu) < G.cfg.minGap ? '，但别跟' + G.E.name + '撞车。' : '。');
  }
  function setMateGuess(G, g, src, meta) { G.cur.guess = c100(g); G.cur.src.guess = src; G.cur.mateMeta = meta || {}; }

  // ---------------- 结算 ----------------
  function band(G, d) { var b = G.cfg.bands; for (var i = 0; i < b.length; i++) if (d <= b[i][0]) return b[i][1]; return 0; }
  function finishRound(G, playerGuess) {
    var cur = G.cur, cfg = G.cfg, spec = cur.spec, T = cur.target, cl = cur.clue;
    if (cur.type === 'mate') cur.guess = c100(playerGuess);
    var e = cur.eaves ? cur.eaves.guess : 50;
    var dT = Math.abs(cur.guess - T), dE = Math.abs(e - T), pT = band(G, dT), pE = band(G, dE);
    var stolen = cfg.steal && pE > 0 && (cfg.tieToE ? dE <= dT : dE < dT);
    if (stolen) G.scoreE += pE; else G.scoreT += pT;
    var eBefore = eStatus(G, spec.id, cl.word);
    // ---- 学习 ----
    var lex = lexOf(spec, cl.word), bk = key(spec.id, cl.word), bookBefore = G.carry.book[bk];
    if (lex && !bookBefore) {
      // 队友：你出题 → 你"用"这个词指 T；队友出题 → 你把它的词"读"到 guess
      var v = W.aiVal(G.P, spec, lex);
      if (cur.type === 'you') robustAdd(G.carry.M, cfg, v, T, 1);
      else robustAdd(G.carry.M, cfg, v, cur.guess, cfg.guessObsW);
    }
    // 共同历史：揭晓后这个词在这条刻度上的意思进入暗号本（你们俩都记得）
    if (bookBefore) { bookBefore.pos = Math.round((bookBefore.pos * bookBefore.n + T) / (bookBefore.n + 1)); bookBefore.n++; bookBefore.lastG = G.gameNo; }
    else G.carry.book[bk] = { w: cl.word, spec: spec.id, pos: T, n: 1, by: cur.type, c: lex ? lex.c : null, g: G.gameNo, lastG: G.gameNo };
    // 窃听者：公开揭晓 → 本局记忆 + 说话人偏差
    var who = cur.type === 'you' ? 'you' : 'mate';
    if (lex && G.E.bias > 0) robustAdd(G.eMem.S[who], { aSd: 0.25, bSd: 12, noiseSd: 11 }, lex.c, T, 1);
    G.eMem.seen[bk] = T;
    var rec = { n: cur.n, type: cur.type, spec: spec.id, l: spec.l, r: spec.r, target: T, word: cl.word, kind: cl.kind, by: cl.by,
      guess: cur.guess, eGuess: e, dT: dT, dE: dE, pT: pT, pE: pE, stolen: stolen, got: stolen ? 0 : pT, eStatus: eBefore.s,
      bookPos: bookBefore ? bookBefore.pos : null, src: cur.src, scoreT: G.scoreT, scoreE: G.scoreE };
    rec.eLine = G.E.learnL.replace('{w}', cl.word).replace('{t}', T) + ' ' + G.r.pick(stolen ? G.E.win : (pT > 0 ? G.E.lose : ['都没中，扯平。']));
    rec.mateLine = reflect(G, rec);
    G.history.push(rec);
    return rec;
  }
  function reflect(G, rec) {
    var r = G.r;
    if (rec.stolen) return r.pick(['被' + G.E.name + '听走了……', '它离得比我们近，可惜。', '下次换个它听不懂的说法。']);
    if (rec.kind === 'coin') return rec.pT ? '新暗号第一次就对上了！' : '「' + rec.word + '」= ' + rec.target + '。记住了，下次就是我们的暗号。';
    if (rec.kind === 'book' && rec.pT) return r.pick(['老暗号还好使！', '就知道你记得「' + rec.word + '」。']);
    if (rec.pT >= 3) return r.pick(['同频！', '对上了！']);
    if (rec.pT) return '沾边，保住了这一轮。';
    return r.pick(['没对上。', '这词我们俩理解差得有点远。']);
  }
  function nextRound(G) {
    G.round++;
    if (G.round >= G.cfg.rounds) { endGame(G); return null; }
    return startRound(G);
  }
  function endGame(G) {
    G.over = true; G.cur = null;
    var diff = G.scoreT - G.scoreE, delivered = G.scoreT >= G.cfg.goal, win = diff > 0 && delivered;
    G.result = { scoreT: G.scoreT, scoreE: G.scoreE, win: win, diff: diff, goal: G.cfg.goal, delivered: delivered,
      grade: !win ? (diff <= 0 ? 'D' : 'C') : diff >= 10 ? 'S' : diff >= 5 ? 'A' : 'B',
      title: !win ? (diff <= 0 ? '被听穿了' : '情报没送够（' + G.scoreT + '/' + G.cfg.goal + '）') : diff >= 10 ? '密不透风' : diff >= 5 ? '心照不宣' : '险胜' };
    // 老八：把本局揭晓抄进小本本
    if (G.E.keep > 0) G.history.forEach(function (h) { G.carry.dossier[key(h.spec, h.word)] = { pos: h.target, g: G.gameNo }; });
    G.carry.stats.played++; if (win) G.carry.stats.won++;
  }
  function carryOut(G) {
    var c = cloneCarry(G.carry);
    Object.keys(c.book).forEach(function (k) { if (c.book[k].tut) delete c.book[k]; }); // 教程预置的暗号不带进正式局
    if (G.tutorial) c.games = Math.max(0, c.games - 1);
    return c;
  }
  /** 教程关每轮的一句话引导 */
  var TUTORIAL = [
    '第 1 轮：队友出了一个词。注意——窃听者也听到了，而且先公开猜。你拨的位置必须比它更接近目标，这分才归你们；打平或更远，分被它抢走。',
    '第 2 轮：轮到你出题。词卡上的"公认词"窃听者也懂。你们的暗号本里有一个它没听过的词「老地方」（上次留下的）——用它试试。',
    '第 3 轮：注意窃听者的公开笔记——本局揭晓过的词它都记下了，同一招第二次就不灵了。'
  ];
  function describeMate(G) {
    var p = matePost(G), parts = [], n = Object.keys(G.carry.book).length;
    if (Math.abs(p.B) >= 3) parts.push('你整体比我偏' + (p.B > 0 ? '右' : '左') + ' ' + Math.round(Math.abs(p.B)));
    if (p.A > 1.08) parts.push('两端读得更极端');
    else if (p.A < 0.92) parts.push('两端读得更收敛');
    return (parts.length ? parts.join('，') : '你的刻度和我差不多') + '；我们共有 ' + n + ' 个词的记忆。';
  }
  /** 窃听者公开的笔记（UI 显示，等于它的推理依据） */
  function eavesNotes(G) {
    var out = [];
    ['you', 'mate'].forEach(function (who) {
      var p = eSpeakerPost(G, who), B = Math.round(p.B * G.E.bias);
      if (Math.abs(B) >= 4) out.push((who === 'you' ? '你' : G.P.name) + '习惯偏' + (B > 0 ? '右' : '左') + ' ' + Math.abs(B));
    });
    var seen = Object.keys(G.eMem.seen).length;
    if (seen) out.push('本局听过 ' + seen + ' 个词');
    if (G.E.keep > 0) out.push('小本本 ' + Object.keys(G.carry.dossier).length + ' 条');
    return out;
  }

  // ---------------- 云端：prompt 构造 / 解析 / 校验 ----------------
  function parseJSONLoose(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  function cleanLine(s, n) { return String(s || '').replace(/[\r\n]+/g, ' ').slice(0, n || 40); }
  function bookLines(G, specId) {
    var bs = bookOf(G, specId);
    if (!bs.length) return '（本刻度还没有共同用过的词）';
    return bs.map(function (b) {
      var st = eStatus(G, specId, b.w);
      return '「' + b.w + '」=' + b.pos + (b.c == null ? '（自造词）' : '（公认 ' + b.c + '）') + (st.s === 'seen' ? '［窃听者本局已听过］' : st.s === 'dossier' ? '［窃听者小本本里有］' : '');
    }).join('；');
  }
  function sysMate(G) {
    return '你在双人合作游戏「隔墙有耳」里扮演玩家的 AI 队友「' + G.P.name + '」（' + G.P.tag + '）。你们俩对抗一个只听得到公开信息的窃听者「' + G.E.name + '」。' +
      '刻度 0~100。窃听者的猜测只要不比你们差，就会抢走这一轮的分，所以要用"队友懂、窃听者不懂"的说法。只输出 JSON。';
  }
  // v1（云端实测驱动）：v0 让 LLM 在全部候选里自由挑，它挑的词期望分只有本地最优的 56%（常选窃听者也懂的词）。
  // 现在只给按期望分排好的前 4 个候选 + "自造新词"选项，并由本地仲裁：期望分低于本地最优 70% 的选择视为跑偏，回退本地。
  function buildMateCluePrompt(G) {
    var cur = G.cur, spec = cur.spec, T = cur.target;
    var cs = mateCandidates(G).sort(function (a, b) { return b.ev - a.ev; }).slice(0, 4);
    var u = '刻度：0=「' + spec.l + '」，100=「' + spec.r + '」。秘密目标：' + T + '。\n' +
      '规则提醒：窃听者先猜，它离目标和队友一样近或更近，这轮分就归它。所以要选"队友读得离 ' + T + ' 近、窃听者猜得离 ' + T + ' 远"的词。\n' +
      '你们的暗号本（只有你和队友知道揭晓位置）：' + bookLines(G, spec.id) + '\n' +
      '你对队友的了解：' + describeMate(G) + '\n' +
      '本地模型算好的候选（按期望得分从高到低）：' + cs.map(function (c, i) { return (i + 1) + '.「' + c.cl.word + '」队友≈' + Math.round(c.me.mu) + '，窃听者≈' + Math.round(c.ee.mu) + '，期望' + c.ev.toFixed(1); }).join('；') + '\n' +
      '请从候选里选一个（通常选第 1 个，除非你有更好的理由），或者在所有候选期望都低于 1 时新造一个"只有队友能懂"的词（2~6 字，揭晓后成为暗号）。禁止含「' + spec.l + '」「' + spec.r + '」和数字。\n' +
      '输出 JSON：{"word":"线索词","pos":你认为队友会读到的位置,"eaves":你认为窃听者会猜的位置,"line":"一句不超过20字、窃听者也会听到的话，不要泄露目标数字"}';
    return [{ role: 'system', content: sysMate(G) }, { role: 'user', content: u }];
  }
  /** 校验云端出题；非法返回 null。数值仍按本地模型（LLM 只决定说什么词 + 台词）；期望分明显低于本地最优视为跑偏 */
  function parseMateClue(G, text) {
    var j = parseJSONLoose(text); if (!j) return null;
    var T = G.cur.target, pos = Number(j.pos);
    var cl = resolveClue(G, j.word, 'mate'); if (cl.error) return null;
    if (cl.word.length > 8) return null;
    if (!isFinite(pos) || pos < 0 || pos > 100 || Math.abs(pos - T) > 25) return null;
    var line = cleanLine(j.line, 30);
    if (line.indexOf(String(T)) >= 0) line = '';
    var me = mateEstimate(G, cl), ee = eavesEstimate(G, 'mate', cl);
    var cs = mateCandidates(G), best = cs.reduce(function (a, b) { return b.ev > a.ev ? b : a; });
    var ev = evVsEN(G, me.mu, me.sd + 3, T, ee.mu);
    if (cl.kind === 'coin') { if (best.ev >= 1) return null; }
    else if (G.cfg.cloudEvGuard && ev < G.cfg.cloudEvGuard * best.ev) return null;
    return Object.assign(cl, { line: line || G.r.pick(G.P.lines[cl.kind === 'book' ? 'book' : cl.kind === 'coin' ? 'coin' : 'lex']), llmPos: Math.round(pos), llmEaves: isFinite(+j.eaves) ? Math.round(+j.eaves) : null, ev: ev, mu: Math.round(cl.kind === 'coin' ? pos : me.mu) });
  }
  function buildMateGuessPrompt(G) {
    var cur = G.cur, spec = cur.spec, e = cur.eaves, local = mateEstimate(G, cur.clue);
    var u = '刻度：0=「' + spec.l + '」，100=「' + spec.r + '」。队友看到了目标，给的线索是「' + cur.clue.word + '」。\n' +
      '窃听者「' + G.E.name + '」已经公开猜了 ' + e.guess + '，它的理由：' + e.line + '\n' +
      '你们的暗号本：' + bookLines(G, spec.id) + '\n你对队友的了解：' + describeMate(G) + '\n' +
      '本地模型估计：' + Math.round(local.mu) + '（±' + Math.round(local.sd) + '）。\n' +
      '注意：你的猜测必须比窃听者更接近目标才得分（平局归窃听者）。输出 JSON：{"guess":0~100整数,"thought":"一句不超过25字的推理，符合人设"}';
    return [{ role: 'system', content: sysMate(G) }, { role: 'user', content: u }];
  }
  /** 校验云端猜测：与本地估计融合（词库/暗号本词 50:50，陌生词 80:20），再做"别和窃听者撞车"的本地仲裁 */
  function parseMateGuess(G, text, local) {
    var j = parseJSONLoose(text); if (!j) return null;
    var g = Number(j.guess);
    if (!isFinite(g) || g < 0 || g > 100) return null;
    // v1：v0 融合 50:50 时 LLM 猜测误差 16 vs 本地 8.2，拖累融合结果 → 已知词只给 LLM 25%；陌生词（本地没依据）仍以 LLM 为主
    var wl = local.basis === 'blind' || local.basis === 'near' ? 0.8 : G.cfg.cloudGuessW;
    var fused = avoidTie(G, wl * g + (1 - wl) * local.guess, local.mu);
    return { guess: c100(fused), llm: Math.round(g), local: local.guess, mu: local.mu, sd: local.sd, basis: local.basis, thought: cleanLine(j.thought, 34) || local.thought };
  }
  function buildEavesPrompt(G, local) {
    var cur = G.cur, spec = cur.spec, est = local.est;
    var facts = est.basis === 'seen' ? '这个词本局揭晓过，位置 ' + est.pos : est.basis === 'dossier' ? '你的小本本上记过它以前指 ' + est.pos : est.basis === 'lex' ? '按常理它在 ' + est.c + (Math.abs(est.B) >= 4 ? '，说话人这局习惯偏 ' + est.B : '') : '这是没听过的词';
    var u = '你是游戏里的窃听者「' + G.E.name + '」（' + G.E.tag + '），只能听到公开信息。刻度：0=「' + spec.l + '」，100=「' + spec.r + '」。' +
      (cur.type === 'you' ? '玩家' : '玩家的队友') + '刚说出线索「' + cur.clue.word + '」。' + (cur.clue.line ? '还说了一句：「' + cur.clue.line + '」。' : '') + '\n' +
      '你的推理依据：' + facts + '。\n' +
      (est.basis === 'blind' || est.basis === 'near' ? '请用常识估计这个词在刻度上的位置。' : '你最终押 ' + local.guess + '。') + '\n' +
      '输出 JSON：{"guess":0~100整数,"line":"一句不超过40字、带人设口吻的公开推理，必须提到你押的数字"}';
    return [{ role: 'system', content: '你在扮演一个嘴碎但聪明的窃听者。只输出 JSON。' }, { role: 'user', content: u }];
  }
  /** 窃听者云端：数值由本地仲裁——只有"陌生词"才采纳 LLM 的常识估计（与本地 70:30），其余按本地；台词必须含最终数字 */
  function parseEaves(G, text, local) {
    var j = parseJSONLoose(text); if (!j) return null;
    var g = Number(j.guess), line = cleanLine(j.line, 60);
    if (!isFinite(g) || g < 0 || g > 100 || !line) return null;
    var est = local.est, fin = local.guess;
    if (est.basis === 'blind' || est.basis === 'near') fin = c100(0.7 * g + 0.3 * local.guess);
    // 台词不得泄露非公开信息（目标数字）——它本来也不知道；校验：台词里出现的数字必须是最终押注
    var nums = (line.match(/\d+/g) || []).map(Number);
    if (nums.indexOf(fin) < 0) line = line.replace(/\d+/g, '').replace(/押\s*$/, '') + '我押 ' + fin + '。';
    return { guess: fin, line: line, est: est, llm: Math.round(g) };
  }

  // ---------------- 自检 ----------------
  function selfTest() {
    var carry = null, rounds = 0, wins = 0;
    for (var gi = 0; gi < 3; gi++) {
      var G = newGame({ seed: 11 + gi, mate: ['wen', 'yan', 'mo'][gi], eaves: gi % 2 ? 'ba' : 'feng', carry: carry });
      while (!G.over) {
        var c = G.cur;
        if (c.type === 'mate') {
          setClue(G, mateClueLocal(G), 'local');
          var e = eavesGuessLocal(G); setEaves(G, e, 'local');
          var me = mateEstimate(G, c.clue); // 画像：按共同记忆/公认值读
          finishRound(G, c.clue.c != null && c.clue.kind !== 'book' ? c.clue.c : me.mu);
        } else {
          var opts = bookOptions(G).filter(function (o) { return o.e.s === 'fresh' && Math.abs(o.pos - c.target) < 8; });
          var w = opts.length ? opts[0].w : c.hand.slice().sort(function (a, b) { return Math.abs(lexOf(c.spec, a).c - c.target) - Math.abs(lexOf(c.spec, b).c - c.target); })[0];
          setClue(G, resolveClue(G, w, 'you'), 'local');
          setEaves(G, eavesGuessLocal(G), 'local');
          var mg = mateGuessLocal(G); setMateGuess(G, mg.guess, 'local', mg);
          finishRound(G);
        }
        rounds++; nextRound(G);
      }
      if (G.result.win) wins++;
      carry = carryOut(G);
    }
    var G2 = newGame({ seed: 5 }); setClue(G2, mateClueLocal(G2), 'local');
    var bad = parseMateClue(G2, '{"word":"' + G2.cur.spec.r + '","pos":50}');
    var bad2 = resolveClue(G2, '12');
    var msgs = buildMateCluePrompt(G2);
    return { ok: rounds === 24 && bad === null && !!bad2.error && msgs.length === 2 && Object.keys(carry.book).length > 0, rounds: rounds, wins: wins, book: Object.keys(carry.book).length, dossier: Object.keys(carry.dossier).length };
  }

  return {
    TUTORIAL: TUTORIAL,
    SPECTRA: SPECTRA, MATES: MATES, EAVES: EAVES, CFG: CFG, CFG_V0: CFG_V0, CFG_V1: CFG_V1, COIN_POOL: COIN_POOL,
    newCarry: newCarry, newGame: newGame, startRound: startRound, nextRound: nextRound, carryOut: carryOut,
    resolveClue: resolveClue, lexOf: lexOf, bookOf: bookOf, bookOptions: bookOptions, eStatus: eStatus,
    eavesEstimate: eavesEstimate, eavesGuessLocal: eavesGuessLocal, setEaves: setEaves, eavesNotes: eavesNotes,
    mateEstimate: mateEstimate, mateCandidates: mateCandidates, mateClueLocal: mateClueLocal, setClue: setClue,
    mateGuessLocal: mateGuessLocal, setMateGuess: setMateGuess, avoidTie: avoidTie, evVsE: evVsE, evVsEN: evVsEN,
    finishRound: finishRound, band: band, describeMate: describeMate, matePost: matePost,
    buildMateCluePrompt: buildMateCluePrompt, parseMateClue: parseMateClue, buildMateGuessPrompt: buildMateGuessPrompt, parseMateGuess: parseMateGuess,
    buildEavesPrompt: buildEavesPrompt, parseEaves: parseEaves,
    selfTest: selfTest, _hu: hu, _gauss: gauss
  };
});

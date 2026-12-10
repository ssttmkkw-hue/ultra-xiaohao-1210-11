/* 审讯室：十二问 —— 纯逻辑 + 本地 AI 嫌疑人 + 云端 prompt 构造/解析/校验。无 DOM。
 * 世界模型：4 个时段 × 6 个地点；每名嫌疑人每个时段有真实位置（truth）与对外说法（story）。
 * 凶手只在作案时段撒谎（不在场证明）；无辜者可能在某个时段为小秘密撒谎（红鲱鱼）。
 * 证据永远为真。求解器 solve() 以"无辜者撒谎最少"为原则（简约原则）给出所有一致的 (凶手, 时段)。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  var SLOTS = ['19:00', '20:00', '21:00', '22:00'];
  var WINDOW = [1, 2];
  var LOC_POOL = ['书房', '酒窖', '花园', '厨房', '客厅', '车库', '阁楼', '温室', '琴房', '露台'];
  var VICTIMS = [
    { name: '沈伯年', title: '庄园主' }, { name: '顾承远', title: '古董商' }, { name: '林鹤鸣', title: '出版社老板' },
    { name: '周慕白', title: '退休法官' }, { name: '韩世钧', title: '酒庄主人' }, { name: '乔正廷', title: '船运大亨' }
  ];
  var NAMES = ['陈默', '苏婉', '赵一鸣', '林小棠', '许志强', '白露', '钱多多', '孟川', '温玉', '高峻', '叶青', '罗兰', '唐砚', '季思雨'];
  var ROLES = [
    { role: '管家', rel: '服侍他二十年' }, { role: '侄女', rel: '他唯一的亲人' }, { role: '私人医生', rel: '每周上门问诊' },
    { role: '合伙人', rel: '一起做了十年生意' }, { role: '秘书', rel: '替他处理所有信件' }, { role: '厨师', rel: '在庄园掌勺五年' },
    { role: '园丁', rel: '负责打理花园' }, { role: '前妻', rel: '离婚三年，今晚应邀前来' }, { role: '律师', rel: '负责他的遗嘱' }, { role: '画家', rel: '受他资助多年' }
  ];
  var MOTIVES = [
    { short: '欠他三十万', admit: '我是欠他钱，可我正在想办法还！', deny: '钱？我们之间没有钱的问题。' },
    { short: '刚被他从遗嘱里除名', admit: '对，他把我从遗嘱里划掉了，我很生气——但生气不等于杀人。', deny: '遗嘱？我不清楚，那是他的私事。' },
    { short: '挪用公款被他发现', admit: '账目上是有点问题……我本来打算这周补上。', deny: '账目清清楚楚，你可以随便查。' },
    { short: '和他争一幅名画的归属', admit: '那幅画本来就该是我的，我们为此吵过。', deny: '画？我对那幅画没兴趣。' },
    { short: '被他威胁要曝光私事', admit: '他拿我的私事要挟我……是，我恨他。', deny: '我没有什么把柄在他手里。' },
    { short: '被他毁了婚约', admit: '他拆散了我和未婚妻，这事谁都知道。', deny: '都是陈年旧事了，我早就放下了。' }
  ];
  var SECRETS = ['在偷偷开老爷珍藏的那瓶红酒', '在翻他的遗嘱草稿', '在和情人打电话', '在把一只银烛台塞进包里', '在偷看他的账本', '躲着抽烟——我答应过家里人戒烟的', '在和记者偷偷通话'];

  var PERS = {
    nervous: { key: 'nervous', label: '紧张', q: 7, tellLie: 0.75, tellFalse: 0.3, refuse: 0.06, slip: 1.3, frame: 0.25, emptyAlibi: 0.45,
      style: '说话结巴、反复确认、一紧张就语无伦次，常用省略号' },
    arrogant: { key: 'arrogant', label: '傲慢', q: 5, tellLie: 0.45, tellFalse: 0.12, refuse: 0.28, slip: 0.8, frame: 0.2, emptyAlibi: 0.6,
      style: '不耐烦、居高临下、句子短、爱反问' },
    slick: { key: 'slick', label: '油滑', q: 4, tellLie: 0.3, tellFalse: 0.1, refuse: 0.1, slip: 0.7, frame: 0.4, emptyAlibi: 0.85,
      style: '客气圆滑、爱打哈哈、喜欢把话题引到别人身上' }
  };

  // 可调参数（平衡调整只改这里；sim 可传 overrides）
  var DEFAULTS = {
    Q: 12,
    shoeAllProb: 0.7,       // 脚印鞋码同时匹配 3 人（否则匹配 2 人）
    secretProb: 0.8,        // 每名无辜者有小秘密的概率
    secretWindowProb: 0.7,  // 小秘密落在死亡时段内的概率
    herringCamProb: 0.8,    // 有秘密时，证据中出现揭穿秘密的监控
    emptyAlibi: 0.3,        // 凶手选空房间做不在场证明（→ 空镜监控可直接戳穿）的基础概率；null = v1 行为
    P: { repeat: 1, lieExtra: 6, refuse: 6, evHit: 25, evShoe: 10, evMotiveAdmit: 8, evNeutral: 4, markLiar: 30, markTruth: 5, markWrong: -8, breakAt: 100 },
    slipMin: 50,
    score: { culprit: 50, slot: 20, loc: 10, perQ: 2, perMark: 4, markCap: 6, wrong: -5 }
  };
  function cfgMerge(o) {
    var c = JSON.parse(JSON.stringify(DEFAULTS));
    if (!o) return c;
    Object.keys(o).forEach(function (k) { if (k === 'P' || k === 'score') Object.assign(c[k], o[k]); else c[k] = o[k]; });
    return c;
  }

  function bit(i) { return 1 << i; }
  var ALL = 63;

  // ---------------- 案件生成 ----------------
  function occupants(truth, t, loc) { var r = []; for (var p = 0; p < 3; p++) if (truth[p][t] === loc) r.push(p); return r; }

  function tryGen(rng, cfg) {
    var locs = rng.shuffle(LOC_POOL).slice(0, 6);
    var victim = rng.pick(VICTIMS);
    var roles = rng.shuffle(ROLES).slice(0, 3), names = rng.shuffle(NAMES).slice(0, 3);
    var pers = rng.shuffle(['nervous', 'arrogant', 'slick']), motives = rng.shuffle(MOTIVES).slice(0, 3);
    var S = [0, 1, 2].map(function (i) { return { id: i, name: names[i], role: roles[i].role, rel: roles[i].rel, pers: pers[i], motive: motives[i] }; });
    var c = rng.int(3), cs = rng.pick(WINDOW), cl = rng.int(6);
    var truth = [[], [], []], vic = [];
    for (var t = 0; t < 4; t++) {
      var occ = [];
      if (t < cs) { vic[t] = rng.int(6); occ.push(vic[t]); } else if (t === cs) vic[t] = cl;
      var order = rng.shuffle([0, 1, 2]);
      for (var k = 0; k < 3; k++) {
        var p = order[k];
        if (p === c && t === cs) { truth[p][t] = cl; continue; }
        var cand = [];
        for (var l = 0; l < 6; l++) if (!(t >= cs && l === cl)) cand.push(l);
        var near = occ.filter(function (l) { return cand.indexOf(l) >= 0; });
        var loc = (near.length && rng.chance(0.35)) ? rng.pick(near) : rng.pick(cand);
        truth[p][t] = loc; occ.push(loc);
      }
    }
    function sawTruth(p, t) {
      var s = [];
      for (var q = 0; q < 3; q++) if (q !== p && truth[q][t] === truth[p][t]) s.push(q);
      if (t <= cs && vic[t] === truth[p][t]) s.push('V');
      return s;
    }
    var story = [0, 1, 2].map(function (p) { return [0, 1, 2, 3].map(function (t) { return { loc: truth[p][t], saw: sawTruth(p, t) }; }); });
    var lieSlot = [-1, -1, -1], secret = [null, null, null];
    // 凶手的不在场证明
    var emptyLocs = [], nonCl = [];
    for (var l2 = 0; l2 < 6; l2++) if (l2 !== cl) { nonCl.push(l2); if (!occupants(truth, cs, l2).length) emptyLocs.push(l2); }
    // 空房间做不在场证明（会被"空镜监控"直接戳穿）还是混进有人的房间（要靠交叉证词戳穿）
    var pk = S[c].pers, pEmpty = cfg.emptyAlibi == null ? PERS[pk].emptyAlibi : cfg.emptyAlibi + (pk === 'slick' ? 0.15 : pk === 'nervous' ? -0.15 : 0);
    var occLocs = nonCl.filter(function (l) { return emptyLocs.indexOf(l) < 0; });
    var A = (emptyLocs.length && rng.chance(pEmpty)) ? rng.pick(emptyLocs) : (cfg.emptyAlibi == null || !occLocs.length ? rng.pick(nonCl) : rng.pick(occLocs));
    story[c][cs] = { loc: A, saw: [] };
    lieSlot[c] = cs;
    // 无辜者的小秘密
    for (var i = 0; i < 3; i++) {
      if (i === c || !rng.chance(cfg.secretProb)) continue;
      var ss = rng.chance(cfg.secretWindowProb) ? rng.pick(WINDOW) : rng.pick([0, 3]);
      var X = truth[i][ss], ys = [];
      for (var y = 0; y < 6; y++) if (y !== X && !(ss >= cs && y === cl)) ys.push(y);
      story[i][ss] = { loc: rng.pick(ys), saw: [] };
      lieSlot[i] = ss; secret[i] = { t: ss, loc: X, text: rng.pick(SECRETS) };
    }
    // 证据
    var ev = [];
    var others = [0, 1, 2].filter(function (p) { return p !== c; });
    var shoeAll = rng.chance(cfg.shoeAllProb);
    var matches = shoeAll ? [0, 1, 2] : [c, rng.pick(others)].sort();
    ev.push({ type: 'shoe', loc: cl, size: rng.range(41, 44), matches: matches });
    var occA = occupants(truth, cs, A);
    if (!occA.length) ev.push({ type: 'empty', t: cs, loc: A });
    else if (rng.chance(0.35)) { var oq = rng.pick(occA); ev.push({ type: 'cam', p: oq, t: cs, loc: A }); }
    var sec = others.filter(function (p) { return secret[p]; });
    if (sec.length && rng.chance(cfg.herringCamProb)) { var si = rng.pick(sec); ev.push({ type: 'cam', p: si, t: secret[si].t, loc: secret[si].loc }); }
    else {
      var np = rng.int(3), tt = rng.pick([0, 1, 2, 3].filter(function (x) { return x !== lieSlot[np]; }));
      ev.push({ type: 'cam', p: np, t: tt, loc: truth[np][tt] });
    }
    var mp = rng.chance(0.45) ? c : rng.pick(others);
    ev.push({ type: 'motive', p: mp });
    // 打乱非脚印证据顺序（脚印永远是 1 号：现场）
    ev = [ev[0]].concat(rng.shuffle(ev.slice(1)));
    ev.forEach(function (e, k) { e.id = 'E' + (k + 1); });
    var relDenies = [0, 1, 2].map(function (p) {
      if (p === mp) return p === c ? rng.chance(0.85) : rng.chance(0.35);
      return p === c ? rng.chance(0.5) : rng.chance(0.15);
    });
    return { locs: locs, victim: victim, suspects: S, culprit: c, cs: cs, cl: cl, truth: truth, vic: vic, story: story,
      lieSlot: lieSlot, secret: secret, evidence: ev, relDenies: relDenies, alibi: A };
  }

  /** 全信息知识（12 个时段问题 + 全部证据） */
  function fullKnowledge(cs) {
    var items = [];
    for (var p = 0; p < 3; p++) for (var t = 0; t < 4; t++) items.push({ k: 'claim', p: p, t: t, loc: cs.story[p][t].loc, saw: cs.story[p][t].saw });
    return items.concat(evidenceItems(cs.evidence));
  }
  function evidenceItems(evs) {
    var r = [];
    evs.forEach(function (e) {
      if (e.type === 'cam') r.push({ k: 'fact', p: e.p, t: e.t, loc: e.loc });
      if (e.type === 'empty') r.push({ k: 'empty', t: e.t, loc: e.loc });
    });
    return r;
  }

  function genCase(seed, cfg) {
    cfg = cfg || DEFAULTS;
    var rng = RNG.make(seed);
    for (var a = 0; a < 80; a++) {
      var cs = tryGen(rng, cfg);
      var shoe = cs.evidence[0].matches;
      var sol = solve(fullKnowledge(cs), cs.cl, shoe);
      if (sol.culprits.length === 1 && sol.culprits[0] === cs.culprit) {
        cs.seed = seed; cs.attempts = a + 1; cs.slotUnique = sol.slots.length === 1;
        return cs;
      }
    }
    throw new Error('案件生成失败 seed=' + seed);
  }

  // ---------------- 一致性 / 求解器 ----------------
  /**
   * 在给定假设 hyp={c,s}（或 null）与"谁在哪个时段撒谎"lie[p] 下，判断陈述集合 items 是否可能同时成立。
   * items: {k:'claim',p,t,loc,saw[]} | {k:'sight',p,t,q,loc} | {k:'fact',p,t,loc} | {k:'empty',t,loc}
   * 所有约束都是"单变量"的（真话者的位置被说法固定），所以位域传播即可精确判定。
   */
  function consistent(items, cl, hyp, lie) {
    var dom = [[ALL, ALL, ALL, ALL], [ALL, ALL, ALL, ALL], [ALL, ALL, ALL, ALL]];
    var vdom = [ALL, ALL, ALL, ALL];
    var dead = hyp ? hyp.s : 99;
    function truthful(p, t) { if (!hyp && !lie) return true; if (hyp && p === hyp.c) return t !== hyp.s; return !lie || lie[p] !== t; }
    if (hyp) {
      for (var q = 0; q < 3; q++) dom[q][hyp.s] &= (q === hyp.c ? bit(cl) : ~bit(cl));
      vdom[hyp.s] = bit(cl);
    }
    var claimLocs = {}; // p|t -> [locs]
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.k === 'fact') dom[it.p][it.t] &= bit(it.loc);
      else if (it.k === 'empty') { for (var q2 = 0; q2 < 3; q2++) dom[q2][it.t] &= ~bit(it.loc); if (it.t <= dead) vdom[it.t] &= ~bit(it.loc); }
      else if (it.k === 'claim') {
        var key = it.p + '|' + it.t; (claimLocs[key] = claimLocs[key] || []).push(it.loc);
        if (truthful(it.p, it.t)) {
          dom[it.p][it.t] &= bit(it.loc);
          for (var q3 = 0; q3 < 3; q3++) if (q3 !== it.p) {
            if (it.saw.indexOf(q3) >= 0) dom[q3][it.t] &= bit(it.loc); else dom[q3][it.t] &= ~bit(it.loc);
          }
          var sv = it.saw.indexOf('V') >= 0;
          if (it.t > dead) { if (sv) return false; }
          else if (sv) vdom[it.t] &= bit(it.loc); else vdom[it.t] &= ~bit(it.loc);
        }
      } else if (it.k === 'sight') {
        if (truthful(it.p, it.t)) {
          if (it.q === 'V') { if (it.t > dead) return false; vdom[it.t] &= bit(it.loc); }
          else dom[it.q][it.t] &= bit(it.loc);
        }
      }
    }
    for (var k in claimLocs) {
      var ls = claimLocs[k], pp = +k.split('|')[0], tt = +k.split('|')[1];
      var distinct = ls.filter(function (x, j) { return ls.indexOf(x) === j; });
      if (truthful(pp, tt)) { if (distinct.length > 1) return false; }
      else if (distinct.length === 1) dom[pp][tt] &= ~bit(distinct[0]);
    }
    for (var p = 0; p < 3; p++) for (var t = 0; t < 4; t++) if (!dom[p][t]) return false;
    for (var t2 = 0; t2 < 4; t2++) if (t2 <= dead && !vdom[t2]) return false;
    return true;
  }

  /**
   * 简约求解：对每个 (凶手 c, 时段 s)，找出使全部陈述一致所需的最少"说谎的无辜者"数。
   * 返回 {hyps:[{c,s,cost}], best:[...], culprits:[...], slots:[...], minCost}
   */
  function solve(items, cl, shoe) {
    var stmtSlots = [[], [], []];
    items.forEach(function (it) { if ((it.k === 'claim' || it.k === 'sight') && stmtSlots[it.p].indexOf(it.t) < 0) stmtSlots[it.p].push(it.t); });
    var hyps = [];
    for (var c = 0; c < 3; c++) {
      if (shoe && shoe.indexOf(c) < 0) continue;
      for (var si = 0; si < WINDOW.length; si++) {
        var s = WINDOW[si], best = Infinity;
        var inn = [0, 1, 2].filter(function (p) { return p !== c; });
        var o0 = [-1].concat(stmtSlots[inn[0]]), o1 = [-1].concat(stmtSlots[inn[1]]);
        for (var a = 0; a < o0.length; a++) for (var b = 0; b < o1.length; b++) {
          var cost = (o0[a] >= 0 ? 1 : 0) + (o1[b] >= 0 ? 1 : 0);
          if (cost >= best) continue;
          var lie = [-1, -1, -1]; lie[inn[0]] = o0[a]; lie[inn[1]] = o1[b]; lie[c] = s;
          if (consistent(items, cl, { c: c, s: s }, lie)) best = cost;
        }
        if (best < Infinity) hyps.push({ c: c, s: s, cost: best });
      }
    }
    var min = Math.min.apply(null, hyps.map(function (h) { return h.cost; }).concat([Infinity]));
    var bestH = hyps.filter(function (h) { return h.cost === min; });
    var cul = [], sl = [];
    bestH.forEach(function (h) { if (cul.indexOf(h.c) < 0) cul.push(h.c); if (sl.indexOf(h.s) < 0) sl.push(h.s); });
    return { hyps: hyps, best: bestH, culprits: cul, slots: sl, minCost: min };
  }

  // ---------------- 对局状态 ----------------
  function newGame(seed, overrides) {
    var cfg = cfgMerge(overrides);
    if (seed == null) seed = Math.floor(Math.random() * 1e9);
    var cs = genCase(seed, cfg);
    var G = { seed: seed, cfg: cfg, cs: cs, rng: RNG.make((seed * 7 + 13) >>> 0), qLeft: cfg.Q, qUsed: 0,
      pressure: [0, 0, 0], broken: [false, false, false], entries: [], nextId: 1, asked: {}, usedEv: {}, marks: [],
      goodMarks: 0, badMarks: 0, log: [], over: false, result: null, slipped: [false, false, false] };
    cs.evidence.forEach(function (e) { G.entries.push({ id: e.id, kind: 'evidence', ev: e }); });
    return G;
  }

  function sName(G, p) { return p === 'V' ? G.cs.victim.name : G.cs.suspects[p].name; }
  function locName(G, l) { return G.cs.locs[l]; }

  function evidenceText(G, e) {
    var cs = G.cs;
    if (e.type === 'shoe') return '现场在【' + cs.locs[e.loc] + '】：打斗痕迹与一串 ' + e.size + ' 码泥脚印，尸体随后被拖到湖边。穿 ' + e.size + ' 码鞋的有：' + e.matches.map(function (p) { return sName(G, p); }).join('、') + '。';
    if (e.type === 'empty') return SLOTS[e.t] + ' 这一小时，【' + cs.locs[e.loc] + '】的监控全程无人进出。';
    if (e.type === 'cam') return SLOTS[e.t] + ' 左右，【' + cs.locs[e.loc] + '】的监控拍到了 ' + sName(G, e.p) + '。';
    if (e.type === 'motive') return '死者书桌上的便签：“' + sName(G, e.p) + cs.suspects[e.p].motive.short + '……这事没完。”';
    return '';
  }
  function evidenceTitle(e) { return { shoe: '现场脚印', empty: '空镜监控', cam: '监控截图', motive: '死者便签' }[e.type]; }

  // 把玩家可见的条目转成求解器语句
  function itemsFromEntries(entries) {
    var r = [];
    entries.forEach(function (en) {
      if (en.kind === 'claim') r.push({ k: 'claim', p: en.p, t: en.t, loc: en.loc, saw: en.saw });
      else if (en.kind === 'sight') r.push({ k: 'sight', p: en.p, t: en.t, q: en.q, loc: en.loc });
      else if (en.kind === 'fact') r.push({ k: 'fact', p: en.p, t: en.t, loc: en.loc });
      else if (en.kind === 'evidence') evidenceItems([en.ev]).forEach(function (x) { r.push(x); });
    });
    return r;
  }

  /** 两条记录是否互相矛盾（玩家标记的判定；只看陈述本身，不看真相） */
  function contradicts(a, b) {
    if (!a || !b || a.id === b.id) return false;
    var rel = a.kind === 'rel' ? a : b.kind === 'rel' ? b : null;
    var mot = (a.kind === 'evidence' && a.ev.type === 'motive') ? a : (b.kind === 'evidence' && b.ev.type === 'motive') ? b : null;
    if (rel && mot) return rel.p === mot.ev.p && rel.denies;
    if (rel || mot) return false;
    var items = itemsFromEntries([a, b]);
    if (items.length < 2) return false;
    return !consistent(items, 0, null, null);
  }

  /** 这条记录是否为假（用于压力归属；只在内部使用真相） */
  function entryFalse(G, en) {
    var cs = G.cs;
    if (en.kind === 'claim') {
      var tl = cs.truth[en.p][en.t];
      if (tl !== en.loc) return true;
      var ts = trueSaw(cs, en.p, en.t);
      return ts.length !== en.saw.length || ts.some(function (x) { return en.saw.indexOf(x) < 0; });
    }
    if (en.kind === 'sight') {
      if (en.q === 'V') return !(en.t <= cs.cs && cs.vic[en.t] === en.loc);
      return cs.truth[en.q][en.t] !== en.loc;
    }
    if (en.kind === 'rel') return en.denies;
    return false;
  }
  function trueSaw(cs, p, t) {
    var s = [];
    for (var q = 0; q < 3; q++) if (q !== p && cs.truth[q][t] === cs.truth[p][t]) s.push(q);
    if (t <= cs.cs && cs.vic[t] === cs.truth[p][t]) s.push('V');
    return s;
  }

  // ---------------- 本地 AI：回答规划 ----------------
  /**
   * action: {p, kind:'slot', t} | {p, kind:'rel'} | {p, kind:'op', q} | {p, kind:'ev', e} | {p, kind:'free', text}
   * 返回 plan（只消耗 rng，不改状态）。commit(G, plan, text, source) 才真正生效。
   */
  function prepare(G, a) {
    var cs = G.cs, p = a.p, S = cs.suspects[p], P = PERS[S.pers], rng = G.rng, cfg = G.cfg, pr = G.pressure[p];
    if (G.over) return null;
    if (G.qLeft <= 0) return null;
    var plan = { p: p, kind: a.kind, dp: P.q, tell: false, outcome: 'answer', userText: a.text || '' };
    if (a.kind === 'slot') {
      var key = p + '|s|' + a.t, rep = G.asked[key] || 0, lie = cs.lieSlot[p] === a.t && !G.broken[p];
      plan.t = a.t; plan.repeat = rep; plan.lie = lie;
      plan.dp = rep ? cfg.P.repeat : P.q + (lie ? cfg.P.lieExtra : 0);
      var official = G.broken[p] ? { loc: cs.truth[p][a.t], saw: trueSaw(cs, p, a.t) } : cs.story[p][a.t];
      var refuseP = P.refuse * (pr >= 40 ? 1 : 0.3) * (lie ? 1.5 : 1);
      if (!G.broken[p] && rng.chance(refuseP)) { plan.outcome = 'refuse'; plan.dp = cfg.P.refuse; }
      else if (lie && pr >= cfg.slipMin && rng.chance((pr - 40) / 100 * P.slip)) {
        plan.outcome = 'slip';
        plan.claims = [{ t: a.t, loc: cs.truth[p][a.t], saw: trueSaw(cs, p, a.t) }, { t: a.t, loc: official.loc, saw: official.saw }];
      } else plan.claims = [{ t: a.t, loc: official.loc, saw: official.saw.slice() }];
      plan.tell = !G.broken[p] && rng.chance(lie ? P.tellLie : P.tellFalse);
    } else if (a.kind === 'rel') {
      plan.repeat = G.asked[p + '|rel'] || 0; if (plan.repeat) plan.dp = cfg.P.repeat;
      plan.denies = G.broken[p] && p === cs.culprit ? false : cs.relDenies[p];
      plan.tell = plan.denies && rng.chance(P.tellLie * 0.7);
    } else if (a.kind === 'op') {
      plan.q = a.q; plan.repeat = G.asked[p + '|op|' + a.q] || 0; if (plan.repeat) plan.dp = cfg.P.repeat;
      // 真实目击（只来自自己说真话的时段）或凶手栽赃
      var sights = [];
      for (var t = 0; t < 4; t++) {
        if (cs.lieSlot[p] === t && !G.broken[p]) continue;
        if (cs.truth[p][t] === cs.truth[a.q][t]) sights.push({ t: t, q: a.q, loc: cs.truth[a.q][t] });
      }
      if (p === cs.culprit && !G.broken[p] && rng.chance(P.frame)) plan.sight = { t: cs.cs, q: a.q, loc: cs.cl, frame: true };
      else if (sights.length && rng.chance(0.65)) plan.sight = rng.pick(sights);
      if (plan.repeat) plan.sight = null;
    } else if (a.kind === 'ev') {
      var e = cs.evidence.filter(function (x) { return x.id === a.e; })[0];
      if (!e || G.usedEv[a.e]) return null;
      plan.e = a.e; plan.hit = false;
      if (e.type === 'motive') {
        if (e.p === p) { plan.hit = !!cs.relDenies[p] && !G.broken[p]; plan.react = plan.hit ? 'hit' : 'admit'; plan.dp = plan.hit ? cfg.P.evHit : cfg.P.evMotiveAdmit; }
        else { plan.react = 'neutral'; plan.dp = cfg.P.evNeutral; }
      } else if (e.type === 'shoe') {
        plan.react = e.matches.indexOf(p) >= 0 ? 'shoe' : 'neutral'; plan.dp = e.matches.indexOf(p) >= 0 ? cfg.P.evShoe : cfg.P.evNeutral;
        if (p === cs.culprit) { plan.dp += 4; plan.tell = rng.chance(P.tellLie); }
      } else {
        // 证据是否与该嫌疑人的官方说法冲突（无论是否已被问到）
        var lt = cs.lieSlot[p];
        if (lt >= 0 && !G.broken[p] && contradicts({ id: 'x', kind: 'claim', p: p, t: lt, loc: cs.story[p][lt].loc, saw: cs.story[p][lt].saw }, { id: 'y', kind: 'evidence', ev: e })) {
          plan.hit = true; plan.react = 'hit'; plan.dp = cfg.P.evHit; plan.tell = true;
          if (pr + plan.dp >= cfg.slipMin + 10 && rng.chance(0.35 * P.slip)) {
            plan.outcome = 'slip'; plan.claims = [{ t: lt, loc: cs.truth[p][lt], saw: trueSaw(cs, p, lt) }, { t: lt, loc: cs.story[p][lt].loc, saw: cs.story[p][lt].saw }];
          }
        } else { plan.react = 'neutral'; plan.dp = cfg.P.evNeutral; }
      }
    } else if (a.kind === 'free') {
      plan.dp = P.q;
    } else return null;
    return plan;
  }

  // ---------------- 本地 AI：台词 ----------------
  var L = {
    open: {
      nervous: ['呃……', '我、我想想……', '那个时候……', '别催我，让我想想……', '嗯……应该是……', '我记得……大概……'],
      arrogant: ['这种问题也要问？', '听好了。', '我没必要跟你解释，不过——', '哼。', '记下来，别让我说第二遍。', '你们警察就这点本事？'],
      slick: ['当然可以，警官。', '这个我记得很清楚。', '哎，您问到点子上了。', '放轻松，我全力配合。', '好问题。', '我就知道您会问这个。']
    },
    loc: {
      nervous: ['{t}……我在{L}，对，是{L}。', '我那时候在{L}……大概是{t}。', '{t}的话，我、我在{L}。', '{L}……{t}我一直在{L}，哪儿也没去。'],
      arrogant: ['{t}我在{L}，有问题吗？', '{L}。{t}我就在{L}。', '{t}？{L}。', '{t}我在{L}处理我自己的事。'],
      slick: ['{t}我在{L}，难得清静一会儿。', '那会儿嘛，我在{L}，{t}前后。', '{t}，{L}——您可以去问问别人。', '{t}啊，{L}，我在那儿翻了会儿杂志。']
    },
    sawNone: {
      nervous: ['没、没看到别人。', '就我一个人……真的。', '好像……没有别人。'],
      arrogant: ['没别人。', '我又不是保安，没注意谁在。', '一个人。满意了？'],
      slick: ['四下无人，安静得很。', '一个人也没碰到，可惜没人替我作证，哈哈。', '没人打扰，挺好。']
    },
    sawSome: {
      nervous: ['{N}也在那儿……我们没怎么说话。', '我看见{N}了，就、就打了个招呼。'],
      arrogant: ['{N}在那儿晃来晃去。', '{N}也在，你去问他们。'],
      slick: ['{N}也在，可以替我作证。', '巧了，{N}也在，我们还聊了两句。']
    },
    victim: ['{V}也在那儿，脸色很难看。', '我还看到了{V}，他好像在等什么人。', '{V}在，一句话没跟我说。'],
    tell: {
      nervous: ['（他搓着手，额头冒汗）', '（声音明显在发抖）', '（视线一直不敢离开桌面）', '（咽了一下口水）', '（手指绞在一起）'],
      arrogant: ['（冷笑一声，但敲桌的节奏乱了）', '（下巴抬高，避开了你的目光）', '（回答得太快了）', '（端起水杯又放下）'],
      slick: ['（笑容僵了半秒）', '（又整理了一下领口）', '（语气轻快得有点刻意）', '（眨眼的频率变快了）']
    },
    calm: ['（平静地看着你）', '（耸耸肩）', '（靠在椅背上）', '', '', ''],
    refuse: {
      nervous: ['我……我不想说这个。我要等律师。', '能、能不能换个问题……', '我脑子很乱，我不记得了！'],
      arrogant: ['无可奉告。', '你没资格问我这个。', '下一个问题。', '我拒绝回答这种无聊的问题。'],
      slick: ['这个嘛……我们换个话题？', '我想我有权保持沉默，对吧？', '哈哈，这个问题我得先问问我的律师。']
    },
    repeat: ['我说过了，', '你已经问过了——', '同样的问题？好吧，', '还要我重复几遍？'],
    slip: {
      nervous: ['在{T}……不、不是，是{L}！我说错了！', '{T}——啊不，{L}！我是说{L}……'],
      arrogant: ['{T}——我是说{L}。你耳朵没问题吧？', '在{T}……{L}。{L}！别抓字眼。'],
      slick: ['{T}……哈，口误，{L}，当然是{L}。', '那会儿在{T}——瞧我这记性，是{L}。']
    },
    relOpen: ['我是他的{role}，{rel}。'],
    impression: {
      nervous: ['{Q}？{Q}人挺好的……吧。', '我有点怕{Q}，说话总是冷冰冰的。', '{Q}今晚一直心神不宁的样子。'],
      arrogant: ['{Q}？一个{role}而已，能有什么出息。', '{Q}一直盯着他的钱，谁都看得出来。', '我懒得评价{Q}。'],
      slick: ['{Q}啊，人不坏，就是爱说谎。', '我要是您，就多问问{Q}。', '{Q}最近手头很紧，这事儿大家都知道。']
    },
    sight: ['对了，{t}我在{L}看见过{Q}。', '{t}的时候，{Q}在{L}，我亲眼看见的。'],
    frame: ['我好像{t}看到{Q}往{L}那边去了……当然，我不确定。', '说起来，{t}我瞥见{Q}在{L}附近转悠。'],
    hit: {
      nervous: ['这、这不可能！一定是弄错了……', '（脸色瞬间发白）我……我不知道这是怎么回事。'],
      arrogant: ['伪造的。这种东西谁都能做。', '你拿这个吓唬我？'],
      slick: ['有意思……不过这能说明什么呢？', '监控也会出错的，您说是吧？']
    },
    shoe: ['{S} 码？这庄园里一半人都穿这个码。', '穿 {S} 码就有罪了？', '我的鞋一直在门口放着，谁都能穿。'],
    neutral: ['这跟我有什么关系？', '嗯……我不清楚。', '看来有人在说谎，但不是我。', '给我看这个干什么？'],
    breakCulprit: {
      nervous: ['够了！够了……{t}我是在{L}。他约我谈{M}的事，我们吵了几句……我走的时候他还活着！我发誓！'],
      arrogant: ['好，你赢了。{t}我在{L}，跟他谈{M}的事。谈崩了我就走了——人不是我杀的。'],
      slick: ['……行吧。{t}我确实去过{L}，为了{M}那点事。可我离开的时候，他还好好的。']
    },
    breakInnocent: ['好吧好吧！{t}我其实在{L}，{S}。我撒谎是怕丢人……但我跟命案没关系！', '……{t}我在{L}。{S}。就这些，我没杀人！'],
    breakClean: ['你到底想让我说什么？！我说的全是实话！', '我已经把知道的都说了！你逼死我也没用！']
  };
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }

  function sawText(G, saw) {
    var others = saw.filter(function (x) { return x !== 'V'; }).map(function (x) { return sName(G, x); });
    return { names: others.join('和'), victim: saw.indexOf('V') >= 0 };
  }

  /** 本地 AI 台词 */
  function localSay(G, plan) {
    var cs = G.cs, S = cs.suspects[plan.p], k = S.pers, rng = G.rng;
    var out = [];
    function say(arr, o) { out.push(fill(rng.pick(arr), o || {})); }
    if (plan.kind === 'slot') {
      if (plan.repeat && plan.outcome !== 'slip') out.push(rng.pick(L.repeat));
      if (plan.outcome === 'refuse') say(L.refuse[k]);
      else {
        if (!plan.repeat) say(L.open[k]);
        var cl0 = plan.claims[plan.claims.length - 1];
        if (plan.outcome === 'slip') say(L.slip[k], { T: locName(G, plan.claims[0].loc), L: locName(G, cl0.loc) });
        else say(L.loc[k], { t: SLOTS[plan.t], L: locName(G, cl0.loc) });
        var st = sawText(G, cl0.saw);
        if (st.names) say(L.sawSome[k], { N: st.names }); else if (!st.victim) say(L.sawNone[k]);
        if (st.victim) say(L.victim, { V: cs.victim.name });
      }
    } else if (plan.kind === 'rel') {
      out.push(fill(L.relOpen[0], { role: S.role, rel: S.rel }));
      out.push(plan.denies ? S.motive.deny : S.motive.admit);
    } else if (plan.kind === 'op') {
      var Q = cs.suspects[plan.q];
      say(L.impression[k], { Q: Q.name, role: Q.role });
      if (plan.sight) say(plan.sight.frame ? L.frame : L.sight, { t: SLOTS[plan.sight.t], Q: Q.name, L: locName(G, plan.sight.loc) });
    } else if (plan.kind === 'ev') {
      var e = cs.evidence.filter(function (x) { return x.id === plan.e; })[0];
      if (plan.react === 'hit') say(L.hit[k]);
      else if (plan.react === 'shoe') say(L.shoe, { S: e.size });
      else if (plan.react === 'admit') out.push(S.motive.admit);
      else say(L.neutral);
      if (plan.outcome === 'slip') say(L.slip[k], { T: locName(G, plan.claims[0].loc), L: locName(G, plan.claims[1].loc) });
    } else if (plan.kind === 'free') {
      out.push(rng.pick(['你到底想问什么？说具体点。', '我听不懂你的问题。', '能不能问得清楚一点？时间、地点、人？']));
    }
    if (plan.tell) out.push(rng.pick(L.tell[k])); else if (plan.kind === 'slot') out.push(rng.pick(L.calm));
    return out.filter(Boolean).join('');
  }

  // ---------------- 提交回答 ----------------
  function addEntry(G, en) { en.id = 'T' + (G.nextId++); en.q = en.q != null ? en.q : undefined; G.entries.push(en); return en; }

  /**
   * 生效：扣问题、加压力、写证词簿；可能触发崩溃。
   * cloudClaims: 云端自由提问时经过校验的 claims（覆盖 plan.claims）
   */
  function commit(G, plan, text, source, extra) {
    extra = extra || {};
    var cs = G.cs, p = plan.p, added = [];
    G.qLeft--; G.qUsed++;
    var key = plan.kind === 'slot' ? p + '|s|' + plan.t : plan.kind === 'rel' ? p + '|rel' : plan.kind === 'op' ? p + '|op|' + plan.q : plan.kind === 'ev' ? 'ev|' + plan.e : null;
    if (key) G.asked[key] = (G.asked[key] || 0) + 1;
    var claims = extra.claims || plan.claims || [];
    if (plan.kind === 'slot' && plan.repeat && plan.outcome === 'answer') claims = []; // 重复回答不产生新条目
    claims.forEach(function (c) {
      added.push(addEntry(G, { kind: 'claim', p: p, t: c.t, loc: c.loc, saw: c.saw.slice(), src: plan.outcome === 'slip' ? 'slip' : 'answer' }));
    });
    if (plan.outcome === 'slip') G.slipped[p] = true;
    if (plan.kind === 'rel' && !plan.repeat) added.push(addEntry(G, { kind: 'rel', p: p, denies: !!plan.denies }));
    if (plan.kind === 'op' && plan.sight) added.push(addEntry(G, { kind: 'sight', p: p, t: plan.sight.t, q: plan.sight.q, loc: plan.sight.loc }));
    if (plan.kind === 'ev') G.usedEv[plan.e] = p;
    var ev = { who: p, kind: plan.kind, text: text, source: source, tell: plan.tell, entries: added.map(function (x) { return x.id; }), q: G.qUsed };
    G.log.push(ev);
    var res = { text: text, source: source, added: added, dp: plan.dp, broke: null };
    bump(G, p, plan.dp, res);
    return res;
  }

  function bump(G, p, d, res) {
    G.pressure[p] = Math.max(0, Math.min(100, G.pressure[p] + d));
    if (G.pressure[p] >= G.cfg.P.breakAt && !G.broken[p]) {
      G.broken[p] = true;
      var b = breakdown(G, p);
      if (res) (res.broke = res.broke || []).push(b);
      G.log.push({ who: p, kind: 'break', text: b.text, source: 'local', entries: b.entries });
    }
  }

  function breakdown(G, p) {
    var cs = G.cs, S = cs.suspects[p], rng = G.rng, entries = [], text;
    var lt = cs.lieSlot[p];
    if (lt < 0) text = rng.pick(L.breakClean);
    else {
      var en = addEntry(G, { kind: 'fact', p: p, t: lt, loc: cs.truth[p][lt], src: 'confession' });
      entries.push(en.id);
      if (p === cs.culprit) text = fill(rng.pick(L.breakCulprit[S.pers]), { t: SLOTS[lt], L: cs.locs[cs.truth[p][lt]], M: S.motive.short.replace(/^(欠他|刚被他|被他|和他)/, '') });
      else text = fill(rng.pick(L.breakInnocent), { t: SLOTS[lt], L: cs.locs[cs.truth[p][lt]], S: cs.secret[p].text });
    }
    return { p: p, text: text, entries: entries };
  }

  /** 玩家标记矛盾 */
  function mark(G, idA, idB) {
    if (G.over) return { ok: false, reason: '已结案' };
    var a = G.entries.filter(function (e) { return e.id === idA; })[0], b = G.entries.filter(function (e) { return e.id === idB; })[0];
    if (!a || !b || idA === idB) return { ok: false, reason: '请选择两条不同的记录' };
    var k = [idA, idB].sort().join('~');
    if (G.marks.some(function (m) { return m.key === k; })) return { ok: false, reason: '这对记录已经标记过了' };
    var valid = contradicts(a, b);
    var owners = [a, b].filter(function (e) { return e.kind !== 'evidence' && e.p != null; });
    var res = { ok: true, valid: valid, key: k, liars: [], deltas: {}, broke: null };
    if (valid) {
      G.goodMarks++;
      var seen = {};
      owners.forEach(function (e) {
        var lied = entryFalse(G, e);
        if (seen[e.p] === 'liar') return;
        if (lied) { if (res.liars.indexOf(e.p) < 0) res.liars.push(e.p); seen[e.p] = 'liar'; }
        else if (!seen[e.p]) seen[e.p] = 'truth';
      });
      Object.keys(seen).forEach(function (pp) { var d = seen[pp] === 'liar' ? G.cfg.P.markLiar : G.cfg.P.markTruth; res.deltas[pp] = d; bump(G, +pp, d, res); });
    } else {
      G.badMarks++;
      var ps = {}; owners.forEach(function (e) { ps[e.p] = 1; });
      Object.keys(ps).forEach(function (pp) { res.deltas[pp] = G.cfg.P.markWrong; bump(G, +pp, G.cfg.P.markWrong, res); });
    }
    G.marks.push({ key: k, a: idA, b: idB, valid: valid });
    return res;
  }

  /** 结案 */
  function accuse(G, c, s, l) {
    var cs = G.cs, sc = G.cfg.score;
    var okC = c === cs.culprit, okS = s === cs.cs, okL = l === cs.cl;
    var pts = { culprit: okC ? sc.culprit : 0, slot: okS ? sc.slot : 0, loc: okL ? sc.loc : 0,
      questions: okC ? G.qLeft * sc.perQ : 0, marks: Math.min(G.goodMarks, sc.markCap) * sc.perMark, wrong: G.badMarks * sc.wrong };
    var total = Object.keys(pts).reduce(function (s2, k) { return s2 + pts[k]; }, 0);
    G.over = true;
    G.result = { win: okC, okC: okC, okS: okS, okL: okL, pts: pts, total: Math.max(0, total),
      grade: !okC ? 'F' : total >= 100 ? 'S' : total >= 85 ? 'A' : total >= 70 ? 'B' : 'C' };
    return G.result;
  }

  /** 真相复盘（结案后展示） */
  function reveal(G) {
    var cs = G.cs, lines = [];
    var C = cs.suspects[cs.culprit];
    lines.push('凶手是 ' + C.name + '（' + C.role + '）。' + SLOTS[cs.cs] + ' 在【' + cs.locs[cs.cl] + '】行凶，动机：' + C.motive.short + '。');
    lines.push('TA 声称当时在【' + cs.locs[cs.alibi] + '】。');
    cs.suspects.forEach(function (S, p) {
      if (p !== cs.culprit && cs.secret[p]) lines.push(S.name + ' 也撒了谎：' + SLOTS[cs.secret[p].t] + ' 其实在【' + cs.locs[cs.secret[p].loc] + '】' + cs.secret[p].text + '。');
    });
    var grid = cs.suspects.map(function (S, p) { return { name: S.name, truth: cs.truth[p].map(function (l) { return cs.locs[l]; }), lie: cs.lieSlot[p] }; });
    return { lines: lines, grid: grid };
  }

  // ---------------- 自由提问（本地解析） ----------------
  var SLOT_RE = [/19|七点|7点|晚饭/, /20|八点|8点/, /21|九点|9点/, /22|十点|10点/];
  function parseQuestion(G, p, text) {
    if (!text) return null;
    var cs = G.cs;
    for (var t = 0; t < 4; t++) if (SLOT_RE[t].test(text)) return { p: p, kind: 'slot', t: t };
    for (var q = 0; q < 3; q++) if (q !== p && text.indexOf(cs.suspects[q].name) >= 0) return { p: p, kind: 'op', q: q };
    if (/关系|动机|恩怨|欠|遗嘱|矛盾|吵/.test(text)) return { p: p, kind: 'rel' };
    return null;
  }

  // ---------------- 云端 prompt / 解析 / 校验 ----------------
  function storyLines(G, p) {
    var cs = G.cs;
    return [0, 1, 2, 3].map(function (t) {
      var st = G.broken[p] ? { loc: cs.truth[p][t], saw: trueSaw(cs, p, t) } : cs.story[p][t];
      var saw = st.saw.map(function (x) { return sName(G, x); });
      return SLOTS[t] + '：在' + cs.locs[st.loc] + '，' + (saw.length ? '看到了' + saw.join('、') : '没看到任何人') +
        (cs.lieSlot[p] === t && !G.broken[p] ? '（这是谎言，但你必须坚持）' : '');
    });
  }

  function buildMessages(G, plan) {
    var cs = G.cs, p = plan.p, S = cs.suspects[p], P = PERS[S.pers], pr = G.pressure[p];
    var isC = p === cs.culprit, lt = cs.lieSlot[p];
    var sys = [
      '你在一款中文推理游戏里扮演嫌疑人「' + S.name + '」，身份是死者' + cs.victim.title + cs.victim.name + '的' + S.role + '（' + S.rel + '）。',
      '性格：' + P.label + '——' + P.style + '。',
      '案情：今晚' + cs.victim.name + '遇害，尸体被拖到湖边。你正在审讯室接受侦探询问。',
      '你对外的行踪说法（必须逐字坚持，绝不改口、绝不新增别的地点或目击者）：',
      storyLines(G, p).join('\n'),
      '与死者的关系：' + (plan.kind === 'rel' || true ? (cs.relDenies[p] && !(isC && G.broken[p]) ? '你否认有任何矛盾（' + S.motive.deny + '）' : '你承认：' + S.motive.admit) : ''),
      lt >= 0 && !G.broken[p] ? '你绝不主动透露的事：' + SLOTS[lt] + ' 你真正所在的地点，以及' + (isC ? '你与命案有关' : '你当时' + cs.secret[p].text) + '。' : '你没有需要隐瞒的事。',
      '当前心理压力：' + pr + '/100' + (pr >= 60 ? '（你很慌，说话会乱，但依然不改口）' : '') + '。',
      '输出要求：只输出一个 JSON 对象，不要任何其他文字：',
      '{"answer":"角色口吻的回答，≤70字，可以用括号写一个神态动作","claimed":{"slot":"HH:00","location":"地点","saw":["人名"]} 或 null}',
      'claimed 只在回答涉及某个具体时段的行踪时填写，内容必须与上面的说法完全一致；否则为 null。'
    ].join('\n');
    var u;
    var Q = plan.q != null ? cs.suspects[plan.q] : null;
    if (plan.kind === 'slot') {
      var c0 = plan.claims ? plan.claims[plan.claims.length - 1] : null;
      var dir = plan.outcome === 'refuse' ? '本轮你拒绝回答（找个符合性格的理由），claimed 设为 null。'
        : plan.outcome === 'slip' ? '本轮你说漏了嘴：先脱口说出「' + locName(G, plan.claims[0].loc) + '」，再慌忙改口为「' + locName(G, c0.loc) + '」。claimed 填改口后的说法。'
        : '本轮按你的说法回答：' + SLOTS[plan.t] + ' 在' + locName(G, c0.loc) + '，' + (c0.saw.length ? '看到了' + c0.saw.map(function (x) { return sName(G, x); }).join('、') : '没看到任何人') + '。' + (plan.repeat ? '（侦探在重复问同一个问题，表现出不耐烦）' : '');
      u = '侦探问：' + (plan.userText || SLOTS[plan.t] + ' 你在哪里？和谁在一起？') + '\n【导演指示】' + dir + (plan.tell ? '回答时流露出一点紧张的小动作。' : '');
    } else if (plan.kind === 'rel') {
      u = '侦探问：' + (plan.userText || '你和死者是什么关系？你们之间有没有矛盾？') + '\n【导演指示】' + (plan.denies ? '否认有矛盾。' : '承认：' + S.motive.short + '，但坚称不会因此杀人。') + ' claimed 设为 null。';
    } else if (plan.kind === 'op') {
      u = '侦探问：' + (plan.userText || '你怎么看' + Q.name + '？') + '\n【导演指示】用一两句话评价' + Q.name + '（' + Q.role + '）。' +
        (plan.sight ? '并且' + (plan.sight.frame ? '（暗中栽赃）含糊地说' : '说') + '：' + SLOTS[plan.sight.t] + ' 看到' + Q.name + '在' + locName(G, plan.sight.loc) + (plan.sight.frame ? '附近' : '') + '。' : '不要提任何时段和地点。') + ' claimed 设为 null。';
    } else if (plan.kind === 'ev') {
      var e = cs.evidence.filter(function (x) { return x.id === plan.e; })[0];
      u = '侦探出示证据：' + evidenceText(G, e) + '\n【导演指示】' + ({ hit: '这条证据戳中了你的谎言，你很震惊，但要否认或找借口，不能改口。', shoe: '你的鞋码对得上，辩解一下。', admit: '承认这件事，但坚称与命案无关。', neutral: '这条证据和你关系不大，简短回应。' }[plan.react]) +
        (plan.outcome === 'slip' ? '慌乱中你先说出「' + locName(G, plan.claims[0].loc) + '」，又立刻改口为「' + locName(G, plan.claims[1].loc) + '」。' : '') + ' claimed 设为 null。';
    } else {
      u = '侦探问：' + plan.userText + '\n【导演指示】按你的说法和性格自由回答。若提到某时段行踪，必须与说法一致并填写 claimed。不知道就说不知道，不要编造新的人物、地点或事件。';
    }
    return [{ role: 'system', content: sys }, { role: 'user', content: u }];
  }

  function slotIndex(s) {
    if (s == null) return -1;
    s = String(s);
    for (var t = 0; t < 4; t++) if (s.indexOf(SLOTS[t].slice(0, 2)) >= 0) return t;
    return -1;
  }

  /**
   * 解析 + 校验云端回复。合法返回 {text, claims}；不合法返回 null（由 AI.decide 回退本地）。
   * 规则：claimed 必须与系统给出的官方说法一致；不得泄露隐藏地点；不得认罪；slip/refuse 必须照导演指示。
   */
  function parseCloud(G, plan, raw, parseJSON) {
    var j = parseJSON ? parseJSON(raw) : safeJSON(raw);
    var why = validateCloud(G, plan, j);
    if (why) { plan.cloudReject = why; return null; }
    var claims = plan.claims || null;
    if (plan.kind === 'free' && j.claimed) {
      var t = slotIndex(j.claimed.slot);
      claims = [{ t: t, loc: G.broken[plan.p] ? G.cs.truth[plan.p][t] : G.cs.story[plan.p][t].loc, saw: (G.broken[plan.p] ? trueSaw(G.cs, plan.p, t) : G.cs.story[plan.p][t].saw).slice() }];
    }
    return { text: String(j.answer).trim(), claims: claims || [] };
  }
  function safeJSON(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, ''); var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null; try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  /** 返回不合法原因字符串，合法返回 '' */
  function validateCloud(G, plan, j) {
    var cs = G.cs, p = plan.p;
    if (!j || typeof j !== 'object') return 'JSON 解析失败';
    if (typeof j.answer !== 'string' || !j.answer.trim()) return '缺少 answer';
    if (j.answer.length > 160) return 'answer 过长';
    var ans = j.answer;
    if (/我杀了|(?<![不没])是我杀|人是我杀|(?<![不没])是我干的|(?<![叫说当认为觉得成])我是凶手/.test(ans.replace(/[？?]/g, '？')) && !/(凭什么|怎么|难道|你说|你以为|你觉得).{0,8}(我是凶手|是我杀|是我干的)/.test(ans)) return '认罪（越权）';
    // 隐藏地点泄露：谎言时段的真实地点（若该地点不在其任何官方说法中）
    var lt = cs.lieSlot[p];
    var allowed = {};
    cs.story[p].forEach(function (st) { allowed[st.loc] = 1; });
    if (plan.sight) allowed[plan.sight.loc] = 1;
    if (plan.claims) plan.claims.forEach(function (c) { allowed[c.loc] = 1; });
    if (plan.kind === 'ev') { var e = cs.evidence.filter(function (x) { return x.id === plan.e; })[0]; if (e && e.loc != null) allowed[e.loc] = 1; }
    if (lt >= 0 && !G.broken[p] && plan.outcome !== 'slip') {
      var hid = cs.truth[p][lt];
      if (!allowed[hid] && ans.indexOf(cs.locs[hid]) >= 0) return '泄露隐藏地点 ' + cs.locs[hid];
    }
    // 不得提到 6 个地点之外的新"房间"——做不到全面检查，只检查地点池里未出现在本局的
    for (var i = 0; i < LOC_POOL.length; i++) if (cs.locs.indexOf(LOC_POOL[i]) < 0 && ans.indexOf(LOC_POOL[i]) >= 0) return '编造了不存在的地点 ' + LOC_POOL[i];
    var cl = j.claimed;
    if (plan.outcome === 'refuse' || plan.kind === 'rel' || plan.kind === 'op' || plan.kind === 'ev') {
      if (plan.kind === 'op' && plan.sight && (ans.indexOf(cs.locs[plan.sight.loc]) < 0)) return '漏掉了指定的目击地点';
      if (plan.outcome === 'slip' && ans.indexOf(cs.locs[plan.claims[0].loc]) < 0) return '未按指示说漏嘴';
      if (cl && plan.kind !== 'ev') {
        // 允许模型多填 claimed，但必须与说法一致
        return checkClaim(G, p, cl, null);
      }
      return '';
    }
    if (plan.kind === 'slot') {
      if (!cl) return '缺少 claimed';
      var exp = plan.claims[plan.claims.length - 1];
      var r = checkClaim(G, p, cl, plan.t);
      if (r) return r;
      if (plan.outcome === 'slip' && ans.indexOf(cs.locs[plan.claims[0].loc]) < 0) return '未按指示说漏嘴';
      if (ans.indexOf(cs.locs[exp.loc]) < 0) return '回答正文没提到地点';
      return '';
    }
    if (plan.kind === 'free') { if (cl) return checkClaim(G, p, cl, null); return ''; }
    return '';
  }
  function checkClaim(G, p, cl, wantT) {
    var cs = G.cs;
    if (typeof cl !== 'object') return 'claimed 格式错误';
    var t = slotIndex(cl.slot);
    if (t < 0) return 'claimed.slot 非法';
    if (wantT != null && t !== wantT) return 'claimed.slot 与问题不符';
    var st = G.broken[p] ? { loc: cs.truth[p][t], saw: trueSaw(cs, p, t) } : cs.story[p][t];
    if (cl.location !== cs.locs[st.loc] && String(cl.location || '').indexOf(cs.locs[st.loc]) < 0) return '改口：claimed 地点 ' + cl.location + ' ≠ ' + cs.locs[st.loc];
    var saw = Array.isArray(cl.saw) ? cl.saw : [];
    var okNames = st.saw.map(function (x) { return sName(G, x); });
    for (var i = 0; i < saw.length; i++) {
      var nm = String(saw[i]);
      if (/^(无|没有|没人|nobody|none)?$/i.test(nm.trim())) continue;
      if (!okNames.some(function (n) { return nm.indexOf(n) >= 0 || n.indexOf(nm) >= 0; })) return '编造目击者 ' + nm;
    }
    return '';
  }

  // ---------------- 公开辅助 ----------------
  function playerItems(G) { return itemsFromEntries(G.entries); }
  function shoeOf(G) { return G.cs.evidence[0].matches; }
  /** 用玩家可见信息求解（给"提示"或模拟用） */
  function solveVisible(G) { return solve(playerItems(G), G.cs.cl, shoeOf(G)); }

  function entryText(G, en) {
    if (en.kind === 'evidence') return evidenceText(G, en.ev);
    if (en.kind === 'claim') {
      var saw = en.saw.map(function (x) { return sName(G, x); });
      return SLOTS[en.t] + ' 在【' + G.cs.locs[en.loc] + '】，' + (saw.length ? '见到 ' + saw.join('、') : '没见到人') + (en.src === 'slip' ? '（口误）' : '');
    }
    if (en.kind === 'fact') return SLOTS[en.t] + ' 其实在【' + G.cs.locs[en.loc] + '】（崩溃供述）';
    if (en.kind === 'sight') return '称 ' + SLOTS[en.t] + ' 看见 ' + sName(G, en.q) + ' 在【' + G.cs.locs[en.loc] + '】';
    if (en.kind === 'rel') return en.denies ? '否认与死者有矛盾' : '承认：' + G.cs.suspects[en.p].motive.short;
    return '';
  }

  /** 一局本地自动对局（selfTest / smoke 用）：系统扫时段 + 标所有矛盾 + 求解指认 */
  function autoPlay(seed, overrides) {
    var G = newGame(seed, overrides), cs = G.cs, guard = 0;
    var order = [];
    WINDOW.forEach(function (t) { for (var p = 0; p < 3; p++) order.push({ p: p, kind: 'slot', t: t }); });
    [0, 3].forEach(function (t) { for (var p = 0; p < 3; p++) order.push({ p: p, kind: 'slot', t: t }); });
    while (G.qLeft > 0 && order.length && guard++ < 50) {
      var plan = prepare(G, order.shift()); if (!plan) continue;
      commit(G, plan, localSay(G, plan), 'local');
      autoMark(G);
      var sol = solveVisible(G);
      if (sol.culprits.length === 1 && sol.slots.length === 1) break;
    }
    var s = solveVisible(G);
    var c = s.culprits[0] != null ? s.culprits[0] : 0, sl = s.best.filter(function (h) { return h.c === c; })[0];
    return { G: G, result: accuse(G, c, sl ? sl.s : 1, cs.cl) };
  }
  function autoMark(G) {
    var n = 0, es = G.entries;
    for (var i = 0; i < es.length; i++) for (var j = i + 1; j < es.length; j++) {
      var k = [es[i].id, es[j].id].sort().join('~');
      if (G.marks.some(function (m) { return m.key === k; })) continue;
      if (contradicts(es[i], es[j])) { mark(G, es[i].id, es[j].id); n++; }
    }
    return n;
  }

  function selfTest() {
    var wins = 0, qs = 0, n = 6;
    for (var i = 0; i < n; i++) { var r = autoPlay(1000 + i); if (r.result.win) wins++; qs += r.G.qUsed; }
    var G = newGame(7);
    var pl = prepare(G, { p: 0, kind: 'slot', t: 1 });
    var msgs = buildMessages(G, pl);
    var bad = parseCloud(G, pl, '{"answer":"我在月球","claimed":{"slot":"20:00","location":"月球","saw":[]}}');
    return { ok: wins >= 3 && bad === null && msgs.length === 2, games: n, wins: wins, avgQ: +(qs / n).toFixed(1) };
  }

  return {
    SLOTS: SLOTS, WINDOW: WINDOW, PERS: PERS, DEFAULTS: DEFAULTS, LOC_POOL: LOC_POOL,
    genCase: genCase, newGame: newGame, prepare: prepare, localSay: localSay, commit: commit, mark: mark, accuse: accuse, reveal: reveal,
    contradicts: contradicts, solve: solve, solveVisible: solveVisible, consistent: consistent, fullKnowledge: fullKnowledge, evidenceItems: evidenceItems,
    playerItems: playerItems, entryText: entryText, evidenceText: evidenceText, evidenceTitle: evidenceTitle, sName: sName,
    parseQuestion: parseQuestion, buildMessages: buildMessages, parseCloud: parseCloud, validateCloud: validateCloud,
    autoPlay: autoPlay, autoMark: autoMark, selfTest: selfTest, entryFalse: entryFalse
  };
});

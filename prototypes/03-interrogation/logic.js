/* 审讯室 v2：一夜 —— 纯逻辑 + 本地 AI 嫌疑人 + 云端 prompt 构造/解析/校验。无 DOM。
 * 第二轮大改（见 research/03-interrogation.md「第二轮」）：
 *  - 世界：5 个时段（19:00~23:00）× 6 个房间（2×3 平面图，一小时只能走到相邻房间或原地不动）；4 名嫌疑人。
 *  - 死亡时段未知（20/21/22 之一）；死者手表可能被凶手拨过（伪证）。
 *  - 凶手的谎言跨 1~3 个连续时段（编一条走得通的假路线）；无辜者也会为小秘密在某个时段撒谎（红鲱鱼）。
 *  - 最多一件证据是伪造的（拨过的手表 / 栽赃监控 / 不在场监控），可以花 2 问送检。
 *  - 信息有成本：全局 10 问；每名嫌疑人答 4 问后疲惫（会拒答或含糊乱说），答满 6 问要求律师、不再开口。
 *  - 对质：拿一对已标出的矛盾去质问其中一方。说谎的无辜者会招出小秘密；凶手第一次会死扛，第二次崩溃；说真话的人会坚持。
 * 求解器 solve()：在"凶手的话全不可信、每个无辜者最多在 1 个时段撒谎、最多一件伪证"的假设空间里，
 * 以"无辜者撒谎数 + 伪证数"最少为原则（简约原则）给出所有一致的 (凶手, 死亡时段)。人的推理不必用到它，它用于生成可解案件、模拟和提示。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  var SLOTS = ['19:00', '20:00', '21:00', '22:00', '23:00'];
  var NT = 5, NP = 4, NL = 6;
  var WINDOW = [1, 2, 3];
  // 2×3 平面图：0 1 2 / 5 4 3，相邻 = 上下左右
  var ADJ = [[1, 5], [0, 2, 4], [1, 3], [2, 4], [3, 5, 1], [4, 0]];
  var GRID = [[0, 1, 2], [5, 4, 3]];
  var NB = ADJ.map(function (a, i) { return a.concat([i]); }); // 含原地
  var NMASK = new Int32Array(64);
  (function () { for (var m = 0; m < 64; m++) { var r = 0; for (var l = 0; l < NL; l++) if (m & (1 << l)) NB[l].forEach(function (x) { r |= 1 << x; }); NMASK[m] = r; } })();
  function canMove(a, b) { return a === b || ADJ[a].indexOf(b) >= 0; }

  var LOC_POOL = ['书房', '酒窖', '花园', '厨房', '客厅', '车库', '阁楼', '温室', '琴房', '露台', '画室', '茶室'];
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
    { short: '被他毁了婚约', admit: '他拆散了我和未婚妻，这事谁都知道。', deny: '都是陈年旧事了，我早就放下了。' },
    { short: '被他逼着签了转让书', admit: '那份转让书是他逼我签的，我一直想要回来。', deny: '转让书？我自愿签的。' }
  ];
  var SECRETS = ['在偷偷开老爷珍藏的那瓶红酒', '在翻他的遗嘱草稿', '在和情人打电话', '在把一只银烛台塞进包里', '在偷看他的账本', '躲着抽烟——我答应过家里人戒烟的', '在和记者偷偷通话', '在翻他的保险柜密码本'];

  var PERS = {
    nervous: { key: 'nervous', label: '紧张', tellLie: 0.7, tellTrue: 0.3, refuse: 0.04, lieLen: [0.25, 0.55, 0.2], pEmpty: 0.35, sloppy: 0.35, misdirect: 0.2,
      style: '说话结巴、反复确认、一紧张就语无伦次，常用省略号' },
    arrogant: { key: 'arrogant', label: '傲慢', tellLie: 0.45, tellTrue: 0.15, refuse: 0.12, lieLen: [0.15, 0.55, 0.3], pEmpty: 0.5, sloppy: 0.2, misdirect: 0.3,
      style: '不耐烦、居高临下、句子短、爱反问' },
    slick: { key: 'slick', label: '油滑', tellLie: 0.3, tellTrue: 0.12, refuse: 0.06, lieLen: [0.1, 0.5, 0.4], pEmpty: 0.75, sloppy: 0.1, misdirect: 0.45,
      style: '客气圆滑、爱打哈哈、喜欢把话题引到别人身上' },
    cold: { key: 'cold', label: '冷淡', tellLie: 0.25, tellTrue: 0.1, refuse: 0.08, lieLen: [0.15, 0.5, 0.35], pEmpty: 0.6, sloppy: 0.1, misdirect: 0.35,
      style: '话很少、语气平静、只回答被问到的，偶尔反问一句' }
  };
  var PKEYS = ['nervous', 'arrogant', 'slick', 'cold'];

  // 可调参数（平衡调整只改这里；sim 可传 overrides）
  var DEFAULTS = {
    Q: 10, labCost: 2, tiredAt: 4, maxPer: 6, tiredRefuse: 0.35, tiredGarble: 0.35, breakAfter: 2,
    shoeAllProb: 0.6, secretProb: 0.75, secretWindowProb: 0.7, forgeProb: 0.6, forgeKinds: { watch: 1, frame: 1, alibi: 1 },
    herringCamProb: 0.5, emptyBreakProb: 0.2, lieLenShift: 0,
    score: { culprit: 50, slot: 20, perQ: 3, perMark: 3, markCap: 5, wrong: -5 }
  };
  function cfgMerge(o) {
    var c = JSON.parse(JSON.stringify(DEFAULTS));
    if (!o) return c;
    Object.keys(o).forEach(function (k) { if (k === 'score' || k === 'forgeKinds') Object.assign(c[k], o[k]); else c[k] = o[k]; });
    return c;
  }
  function bit(i) { return 1 << i; }
  var ALL = 63;

  // ---------------- 案件生成 ----------------
  function walkStep(rng, from, okFn, prefer, stayP) {
    var cand = NB[from].filter(okFn);
    if (!cand.length) return -1;
    var pref = prefer ? cand.filter(prefer) : [];
    if (pref.length && rng.chance(0.4)) return rng.pick(pref);
    if (cand.indexOf(from) >= 0 && rng.chance(stayP == null ? 0.35 : stayP)) return from;
    return rng.pick(cand);
  }
  function trueSaw(cs, p, t) {
    var s = [];
    for (var q = 0; q < NP; q++) if (q !== p && cs.truth[q][t] === cs.truth[p][t]) s.push(q);
    if (t <= cs.ds && cs.vic[t] === cs.truth[p][t]) s.push('V');
    return s;
  }
  function occupied(cs, t, l, except) { for (var q = 0; q < NP; q++) if (q !== except && cs.truth[q][t] === l) return true; return false; }

  /** 为 p 在时段段 [a,b] 编一条假路线：每段都 ≠ 真实位置、案发后不在现场、与段外真实位置相邻（除非 sloppy） */
  function fakePath(rng, cs, p, a, b, pEmpty, sloppy) {
    var tr = cs.truth[p], best = null;
    for (var tries = 0; tries < 60 && !best; tries++) {
      var f = [], ok = true;
      for (var t = a; t <= b && ok; t++) {
        var prev = t === a ? (a > 0 ? tr[a - 1] : -1) : f[t - a - 1];
        var cand = [];
        for (var l = 0; l < NL; l++) {
          if (l === tr[t]) continue;
          if (l === cs.cl && t >= cs.ds - 1) continue;
          if (prev >= 0 && !(t === a && sloppy) && !canMove(prev, l)) continue;
          cand.push(l);
        }
        if (t === b && b < NT - 1 && !sloppy) cand = cand.filter(function (l) { return canMove(l, tr[b + 1]); });
        if (!cand.length) { ok = false; break; }
        var empties = cand.filter(function (l) { return !occupied(cs, t, l, p); });
        f.push(empties.length && rng.chance(pEmpty) ? rng.pick(empties) : rng.pick(cand));
      }
      if (ok) best = f;
    }
    return best;
  }

  function tryGen(rng, cfg) {
    var locs = rng.shuffle(LOC_POOL).slice(0, NL);
    var victim = rng.pick(VICTIMS);
    var roles = rng.shuffle(ROLES).slice(0, NP), names = rng.shuffle(NAMES).slice(0, NP);
    var pers = rng.shuffle(PKEYS), motives = rng.shuffle(MOTIVES).slice(0, NP);
    var S = [0, 1, 2, 3].map(function (i) { return { id: i, name: names[i], role: roles[i].role, rel: roles[i].rel, pers: pers[i], motive: motives[i] }; });
    var c = rng.int(NP), ds = rng.pick(WINDOW), cl = rng.int(NL);
    var cs = { locs: locs, victim: victim, suspects: S, culprit: c, ds: ds, cl: cl, truth: [[], [], [], []], vic: [] };
    // 死者路线（倒推到现场）
    cs.vic[ds] = cl;
    for (var t = ds - 1; t >= 0; t--) cs.vic[t] = walkStep(rng, cs.vic[t + 1], function () { return true; }, null, 0.4);
    // 凶手
    var T = cs.truth;
    T[c][ds] = cl;
    for (t = ds - 1; t >= 0; t--) T[c][t] = walkStep(rng, T[c][t + 1], function () { return true; }, function (l) { return l === cs.vic[t]; }, 0.35);
    for (t = ds + 1; t < NT; t++) T[c][t] = walkStep(rng, T[c][t - 1], function (l) { return l !== cl; }, null, 0.4);
    // 无辜者（案发时及之后不进现场；倾向和别人同处，制造目击）
    for (var p = 0; p < NP; p++) {
      if (p === c) continue;
      var ok0 = function (tt) { return function (l) { return !(tt >= ds && l === cl); }; };
      var st = rng.pick([0, 1, 2, 3, 4, 5].filter(ok0(0)));
      T[p][0] = st;
      for (t = 1; t < NT; t++) {
        (function (tt) {
          var v = walkStep(rng, T[p][tt - 1], ok0(tt), function (l) { for (var q = 0; q < p; q++) if (q !== c && T[q][tt] === l) return true; return T[c][tt] === l || (tt <= ds && cs.vic[tt] === l); }, 0.35);
          T[p][tt] = v;
        })(t);
        if (T[p][t] < 0) return null;
      }
    }
    var story = [0, 1, 2, 3].map(function (pp) { return [0, 1, 2, 3, 4].map(function (tt) { return { loc: T[pp][tt], saw: trueSaw(cs, pp, tt) }; }); });
    cs.story = story;
    var lies = [[], [], [], []], secret = [null, null, null, null];
    // 凶手的假路线：长度 1~3、包含死亡时段
    var P = PERS[S[c].pers];
    var w = P.lieLen.slice();
    if (cfg.lieLenShift) { var sh = cfg.lieLenShift; w = [Math.max(0, w[0] - sh), w[1], w[2] + sh]; }
    var L = rng.weighted([1, 2, 3], function (x) { return w[x - 1]; });
    var segs = [];
    for (var a = Math.max(0, ds - L + 1); a <= ds; a++) if (a + L - 1 < NT) segs.push([a, a + L - 1]);
    var sloppy = rng.chance(P.sloppy), path = null, seg = null;
    for (var k = 0; k < 6 && !path; k++) { seg = rng.pick(segs); path = fakePath(rng, cs, c, seg[0], seg[1], P.pEmpty, sloppy); }
    if (!path) { seg = [ds, ds]; path = fakePath(rng, cs, c, ds, ds, P.pEmpty, true); }
    if (!path) return null;
    for (t = seg[0]; t <= seg[1]; t++) { story[c][t] = { loc: path[t - seg[0]], saw: [] }; lies[c].push(t); }
    cs.sloppy = sloppy; cs.seg = seg;
    // 误导：声称案发后还见到死者活着
    cs.misdirect = null;
    if (seg[1] > ds && rng.chance(P.misdirect)) { story[c][seg[1]].saw = ['V']; cs.misdirect = seg[1]; }
    // 无辜者的小秘密（1 个时段）
    for (p = 0; p < NP; p++) {
      if (p === c || !rng.chance(cfg.secretProb)) continue;
      var ss = rng.chance(cfg.secretWindowProb) ? rng.pick(WINDOW) : rng.pick([0, 4]);
      var fp = fakePath(rng, cs, p, ss, ss, 0.6, rng.chance(PERS[S[p].pers].sloppy * 0.5));
      if (!fp) continue;
      story[p][ss] = { loc: fp[0], saw: [] };
      lies[p].push(ss); secret[p] = { t: ss, loc: T[p][ss], text: rng.pick(SECRETS) };
    }
    // 谎言会让说真话者的"目击"变化吗？不会：目击是真实的（谁真的在场）。说谎者的 saw 一律"没看到人"（或误导性的死者）。
    cs.lies = lies; cs.secret = secret;
    // 证据
    var ev = [];
    var others = [0, 1, 2, 3].filter(function (x) { return x !== c; });
    var matches = rng.chance(cfg.shoeAllProb) ? [0, 1, 2, 3] : [c].concat(rng.shuffle(others).slice(0, 2)).sort();
    ev.push({ type: 'scene', loc: cl, size: rng.range(40, 44), matches: matches });
    ev.push({ type: 'watch', s: ds });
    // 监控截图（真）：揭穿某个红鲱鱼 或 随机拍到一个说真话的时段
    var sec = others.filter(function (x) { return secret[x]; });
    if (sec.length && rng.chance(cfg.herringCamProb)) { var si = rng.pick(sec); ev.push({ type: 'cam', p: si, t: secret[si].t, loc: secret[si].loc }); }
    else {
      var pool = [];
      for (p = 0; p < NP; p++) for (t = 0; t < NT; t++) if (lies[p].indexOf(t) < 0 && T[p][t] !== cl) pool.push([p, t]);
      var pk = rng.pick(pool); ev.push({ type: 'cam', p: pk[0], t: pk[1], loc: T[pk[0]][pk[1]] });
    }
    // 空镜：某房间某时段无人（真）。小概率正好戳穿凶手的假路线
    var emp = [];
    for (t = 1; t <= 3; t++) for (var l2 = 0; l2 < NL; l2++) if (l2 !== cl && !occupied(cs, t, l2, -1) && !(t <= ds && cs.vic[t] === l2)) emp.push([t, l2]);
    var breaks = emp.filter(function (x) { return lies[c].indexOf(x[0]) >= 0 && story[c][x[0]].loc === x[1]; });
    var nonb = emp.filter(function (x) { return breaks.indexOf(x) < 0; });
    var pe = (breaks.length && rng.chance(cfg.emptyBreakProb)) ? rng.pick(breaks) : nonb.length ? rng.pick(nonb) : null;
    if (pe) ev.push({ type: 'empty', t: pe[0], loc: pe[1] });
    // 伪证（凶手布置）
    cs.forged = null;
    if (rng.chance(cfg.forgeProb)) {
      var kinds = Object.keys(cfg.forgeKinds).filter(function (k2) { return cfg.forgeKinds[k2] > 0; });
      var kind = rng.weighted(kinds, function (k2) { return cfg.forgeKinds[k2]; });
      if (kind === 'watch') {
        ev[1].s = rng.pick(WINDOW.filter(function (x) { return x !== ds; })); ev[1].forged = true; cs.forged = 'watch';
      } else if (kind === 'frame') {
        var vi = rng.pick(others), ft = rng.pick(WINDOW);
        if (T[vi][ft] !== cl) { ev.push({ type: 'cam', p: vi, t: ft, loc: cl, forged: true }); cs.forged = 'frame'; }
      } else if (kind === 'alibi') {
        var al = story[c][ds].loc;
        ev.push({ type: 'cam', p: c, t: ds, loc: al, forged: true }); cs.forged = 'alibi';
      }
    }
    ev = [ev[0]].concat(rng.shuffle(ev.slice(1)));
    ev.forEach(function (e, i) { e.id = 'E' + (i + 1); });
    cs.evidence = ev;
    cs.relDenies = [0, 1, 2, 3].map(function (x) { return x === c ? rng.chance(0.7) : rng.chance(0.3); });
    return cs;
  }

  function fullClaims(cs) {
    var items = [];
    for (var p = 0; p < NP; p++) for (var t = 0; t < NT; t++) items.push({ k: 'claim', p: p, t: t, loc: cs.story[p][t].loc, saw: cs.story[p][t].saw });
    return items;
  }
  function evidenceItems(evs, labKnown) {
    var r = [];
    evs.forEach(function (e) {
      if (labKnown && e.forged) return;
      if (e.type === 'cam') r.push({ k: 'fact', p: e.p, t: e.t, loc: e.loc, eid: e.id });
      if (e.type === 'empty') r.push({ k: 'empty', t: e.t, loc: e.loc, eid: e.id });
      if (e.type === 'watch') r.push({ k: 'watch', s: e.s, eid: e.id });
    });
    return r;
  }
  function forgeableIds(evs) { return evs.filter(function (e) { return e.type === 'cam' || e.type === 'watch'; }).map(function (e) { return e.id; }); }

  function genCase(seed, cfg) {
    cfg = cfg || DEFAULTS;
    var rng = RNG.make(seed);
    for (var a = 0; a < 120; a++) {
      var cs = tryGen(rng, cfg);
      if (!cs) continue;
      var shoe = cs.evidence[0].matches;
      // 条件 1：全部证词 + 送检后的证据 → 唯一凶手（可解）
      var full = solve(fullClaims(cs).concat(evidenceItems(cs.evidence, true)), cs.cl, shoe, { forgeable: [], forgedKnown: true });
      if (!(full.culprits.length === 1 && full.culprits[0] === cs.culprit)) continue;
      // 条件 2：只看证据不能破案
      var evOnly = solve(evidenceItems(cs.evidence, false), cs.cl, shoe, { forgeable: forgeableIds(cs.evidence) });
      if (evOnly.culprits.length === 1) continue;
      cs.seed = seed; cs.attempts = a + 1; cs.slotUnique = full.slots.length === 1;
      return cs;
    }
    throw new Error('案件生成失败 seed=' + seed);
  }

  // ---------------- 一致性 / 求解器 ----------------
  var DOM = new Int32Array(NP * NT), VD = new Int32Array(NT);
  /**
   * items: {k:'claim',p,t,loc,saw[],persisted?} | {k:'fact',p,t,loc,eid?} | {k:'empty',t,loc,eid?} | {k:'watch',s,eid}
   * hyp: {c,s} 或 null（null = 只检查陈述本身能否同时为真，用于"标记矛盾"）
   * lie[p] = 该无辜者撒谎的时段（-1 = 全真）；凶手的话全部不约束（可真可假）。
   * forged = 被假设为伪造的证据 id（不参与约束）。
   * 所有约束在给定假设下都是单人单时段的一元约束 + 每人一条"相邻移动"链，所以逐链定向弧相容即可精确判定。
   */
  function consistent(items, cl, hyp, lie, forged) {
    var i, p, t, q;
    for (i = 0; i < NP * NT; i++) DOM[i] = ALL;
    for (t = 0; t < NT; t++) VD[t] = ALL;
    var c = hyp ? hyp.c : -1, dead = hyp ? hyp.s : 99;
    if (!hyp) for (i = 0; i < items.length; i++) if (items[i].k === 'watch' && items[i].eid !== forged) { dead = items[i].s; break; }
    if (hyp) {
      for (q = 0; q < NP; q++) for (t = hyp.s; t < NT; t++) {
        if (q === c && t === hyp.s) DOM[q * NT + t] &= bit(cl); else DOM[q * NT + t] &= ~bit(cl);
      }
      VD[hyp.s] = bit(cl);
    }
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.eid && it.eid === forged) continue;
      if (it.k === 'watch') { if (hyp && it.s !== hyp.s) return false; continue; }
      if (it.k === 'fact') { DOM[it.p * NT + it.t] &= bit(it.loc); continue; }
      if (it.k === 'empty') { for (q = 0; q < NP; q++) DOM[q * NT + it.t] &= ~bit(it.loc); if (it.t <= dead) VD[it.t] &= ~bit(it.loc); continue; }
      if (it.k === 'claim') {
        p = it.p; t = it.t;
        if (p === c) continue;
        if (lie && lie[p] === t) { DOM[p * NT + t] &= ~bit(it.loc); continue; }
        DOM[p * NT + t] &= bit(it.loc);
        var sv = false;
        for (q = 0; q < NP; q++) if (q !== p) {
          if (it.saw.indexOf(q) >= 0) DOM[q * NT + t] &= bit(it.loc); else DOM[q * NT + t] &= ~bit(it.loc);
        }
        sv = it.saw.indexOf('V') >= 0;
        if (sv) { if (t > dead) return false; VD[t] &= bit(it.loc); }
        else if (t <= dead) VD[t] &= ~bit(it.loc);
      }
    }
    // 每人一条链：从最后一个时段往前做定向弧相容
    for (p = 0; p < NP; p++) {
      var b = p * NT;
      if (!DOM[b + NT - 1]) return false;
      for (t = NT - 1; t > 0; t--) { DOM[b + t - 1] &= NMASK[DOM[b + t]]; if (!DOM[b + t - 1]) return false; }
    }
    var last = Math.min(dead, NT - 1);
    if (!VD[last]) return false;
    for (t = last; t > 0; t--) { VD[t - 1] &= NMASK[VD[t]]; if (!VD[t - 1]) return false; }
    return true;
  }

  /**
   * 简约求解。opts: {forgeable:[eid], forgedKnown:bool}
   * 返回 {hyps:[{c,s,cost,forged}], best, culprits, slots, minCost, margin}
   *  margin = 次优凶手的代价 − 最优代价（越大越确定）
   */
  function solve(items, cl, shoe, opts) {
    opts = opts || {};
    var forgeOpts = [null].concat(opts.forgedKnown ? [] : (opts.forgeable || []));
    var slotsOf = [[], [], [], []], persisted = {};
    items.forEach(function (it) {
      if (it.k === 'claim') {
        if (it.persisted) persisted[it.p + '|' + it.t] = 1;
        if (slotsOf[it.p].indexOf(it.t) < 0) slotsOf[it.p].push(it.t);
      }
    });
    var hyps = [], CAP = 3;
    var bestByC = [Infinity, Infinity, Infinity, Infinity];
    for (var c = 0; c < NP; c++) {
      if (shoe && shoe.indexOf(c) < 0) continue;
      var inn = [0, 1, 2, 3].filter(function (x) { return x !== c; });
      var opt = inn.map(function (p) { return [-1].concat(slotsOf[p].filter(function (t) { return !persisted[p + '|' + t]; })); });
      for (var si = 0; si < WINDOW.length; si++) {
        var s = WINDOW[si];
        for (var fi = 0; fi < forgeOpts.length; fi++) {
          var f = forgeOpts[fi], fc = f ? 1 : 0, found = Infinity;
          var lie = [-1, -1, -1, -1];
          // 按代价递增枚举：k 个无辜者撒谎
          for (var k = 0; k + fc <= CAP && found === Infinity; k++) {
            if (enumLies(0, k)) found = k + fc;
          }
          if (found < Infinity) { hyps.push({ c: c, s: s, cost: found, forged: f }); if (found < bestByC[c]) bestByC[c] = found; }
        }
      }
    }
    function enumLies(idx, left) {
      if (idx === inn.length) return left === 0 && consistent(items, cl, { c: c, s: s }, lie, f);
      var o = opt[idx];
      if (inn.length - idx > left) { lie[inn[idx]] = -1; if (enumLies(idx + 1, left)) return true; }
      if (left > 0) for (var j = 1; j < o.length; j++) { lie[inn[idx]] = o[j]; if (enumLies(idx + 1, left - 1)) { return true; } }
      lie[inn[idx]] = -1;
      return false;
    }
    var min = Math.min.apply(null, hyps.map(function (h) { return h.cost; }).concat([Infinity]));
    var bestH = hyps.filter(function (h) { return h.cost === min; });
    var cul = [], sl = [];
    bestH.forEach(function (h) { if (cul.indexOf(h.c) < 0) cul.push(h.c); if (sl.indexOf(h.s) < 0) sl.push(h.s); });
    var second = Infinity;
    for (var cc = 0; cc < NP; cc++) if (cul.indexOf(cc) < 0 && bestByC[cc] < second) second = bestByC[cc];
    return { hyps: hyps, best: bestH, culprits: cul, slots: sl, minCost: min, margin: cul.length === 1 ? second - min : 0, costByC: bestByC };
  }

  // ---------------- 对局状态 ----------------
  function newGame(seed, overrides) {
    var cfg = cfgMerge(overrides);
    if (seed == null) seed = Math.floor(Math.random() * 1e9);
    var cs = genCase(seed, cfg);
    var G = { seed: seed, cfg: cfg, cs: cs, rng: RNG.make((seed * 7 + 13) >>> 0), qLeft: cfg.Q, qUsed: 0,
      fat: [0, 0, 0, 0], shaken: [0, 0, 0, 0], broken: [false, false, false, false], entries: [], nextId: 1, asked: {}, lab: {}, marks: [],
      goodMarks: 0, badMarks: 0, log: [], over: false, result: null, confessed: [false, false, false, false] };
    cs.evidence.forEach(function (e) { G.entries.push({ id: e.id, kind: 'evidence', ev: e }); });
    return G;
  }
  function sName(G, p) { return p === 'V' ? G.cs.victim.name : G.cs.suspects[p].name; }
  function locName(G, l) { return G.cs.locs[l]; }
  function fatState(G, p) { var f = G.fat[p]; return f >= G.cfg.maxPer ? 'lawyer' : f >= G.cfg.tiredAt ? 'tired' : 'ok'; }

  function evidenceText(G, e) {
    var cs = G.cs, lab = G.lab[e.id];
    var tail = lab === 'forged' ? '【送检：伪造！】' : lab === 'authentic' ? '【送检：真实】' : '';
    if (e.type === 'scene') return '尸体在【' + cs.locs[e.loc] + '】被发现（这里就是现场；凶手离开时锁了门，之后没人进去过）。地上有 ' + e.size + ' 码的鞋印，穿这个码的有：' + e.matches.map(function (p) { return sName(G, p); }).join('、') + '。';
    if (e.type === 'watch') return '死者的手表摔停在 ' + SLOTS[e.s].slice(0, 2) + ':40 —— 如果手表没被动过，他死于 ' + SLOTS[e.s] + ' 那一小时。' + tail;
    if (e.type === 'empty') return SLOTS[e.t] + ' 那一小时，【' + cs.locs[e.loc] + '】的监控里一个人也没有。' + tail;
    if (e.type === 'cam') return SLOTS[e.t] + ' 左右，【' + cs.locs[e.loc] + '】的监控拍到了 ' + sName(G, e.p) + '。' + tail;
    return '';
  }
  function evidenceTitle(e) { return { scene: '现场', watch: '死者手表', cam: '监控截图', empty: '空镜监控' }[e.type]; }

  /** 把玩家可见的条目转成求解器语句 */
  function itemsFromEntries(G, entries) {
    var r = [];
    entries.forEach(function (en) {
      if (en.kind === 'claim') { if (!en.garbled && !en.retracted) r.push({ k: 'claim', p: en.p, t: en.t, loc: en.loc, saw: en.saw, persisted: !!en.persisted }); }
      else if (en.kind === 'fact') r.push({ k: 'fact', p: en.p, t: en.t, loc: en.loc });
      else if (en.kind === 'evidence') { if (G.lab[en.id] !== 'forged') evidenceItems([en.ev], false).forEach(function (x) { r.push(x); }); }
    });
    return r;
  }

  /** 两条记录是否互相矛盾（只看陈述本身：都当真时能否同时成立；含同一人前后时段走不通） */
  function contradicts(G, a, b) {
    if (!a || !b || a.id === b.id) return false;
    var items = itemsFromEntries(G, [a, b]);
    if (items.length < 2) return false;
    return !consistent(items, 0, null, null, null);
  }
  function claimIsLie(G, en) {
    if (en.kind !== 'claim') return false;
    var cs = G.cs;
    return cs.lies[en.p].indexOf(en.t) >= 0 && !en.garbled;
  }

  // ---------------- 本地 AI：回答规划 ----------------
  /**
   * action: {p, kind:'slot', t} | {p, kind:'rel'} | {p, kind:'confront', pair:[id,id]} | {kind:'lab', e} | {p, kind:'free', text}
   * 返回 plan（只消耗 rng，不改状态）或 {error}。commit(G, plan, text, source) 才真正生效。
   */
  function prepare(G, a) {
    var cs = G.cs, cfg = G.cfg, rng = G.rng;
    if (G.over) return { error: '已结案' };
    if (a.kind === 'lab') {
      var e = cs.evidence.filter(function (x) { return x.id === a.e; })[0];
      if (!e || e.type === 'scene') return { error: '这件证据不需要送检' };
      if (G.lab[a.e]) return { error: '已经送检过了' };
      if (G.qLeft < cfg.labCost) return { error: '剩余问题不够送检（要 ' + cfg.labCost + ' 问）' };
      return { kind: 'lab', e: a.e, cost: cfg.labCost, forged: !!e.forged };
    }
    if (G.qLeft <= 0) return { error: '问题已经用完了' };
    var p = a.p, S = cs.suspects[p], P = PERS[S.pers], fs = fatState(G, p);
    if (fs === 'lawyer') return { error: S.name + ' 要求律师到场，不再回答任何问题' };
    var plan = { p: p, kind: a.kind, cost: 1, tired: fs === 'tired', tell: false, outcome: 'answer', userText: a.text || '' };
    var refuseP = fs === 'tired' ? cfg.tiredRefuse : P.refuse;
    if (a.kind === 'slot') {
      var t = a.t, key = p + '|s|' + t;
      plan.t = t; plan.repeat = G.asked[key] || 0;
      var fact = G.broken[p] || (G.confessed[p] && cs.lies[p].indexOf(t) >= 0);
      var st = fact ? { loc: cs.truth[p][t], saw: trueSaw(cs, p, t) } : cs.story[p][t];
      var lie = !fact && cs.lies[p].indexOf(t) >= 0;
      plan.lie = lie;
      var r = rng();
      if (!G.broken[p] && r < refuseP) { plan.outcome = 'refuse'; }
      else if (fs === 'tired' && r < refuseP + cfg.tiredGarble) {
        var opts = []; for (var l = 0; l < NL; l++) if (l !== st.loc) opts.push(l);
        plan.outcome = 'garble'; plan.claims = [{ t: t, loc: rng.pick(opts), saw: [], garbled: true }];
      } else plan.claims = [{ t: t, loc: st.loc, saw: st.saw.slice() }];
      plan.tell = plan.outcome === 'answer' && !G.broken[p] && rng.chance(lie ? P.tellLie : P.tellTrue);
    } else if (a.kind === 'rel') {
      plan.repeat = G.asked[p + '|rel'] || 0;
      plan.denies = G.broken[p] && p === cs.culprit ? false : cs.relDenies[p];
      plan.tell = plan.denies && rng.chance(P.tellLie * 0.6);
    } else if (a.kind === 'confront') {
      var pair = (a.pair || []).map(function (id) { return G.entries.filter(function (x) { return x.id === id; })[0]; });
      if (pair.length !== 2 || !pair[0] || !pair[1]) return { error: '先在证词簿里选两条记录' };
      var mk = G.marks.filter(function (m) { return m.key === [pair[0].id, pair[1].id].sort().join('~'); })[0];
      if (!mk || !mk.valid) return { error: '先把这两条标记为矛盾（标对了才能拿去对质）' };
      var mine = pair.filter(function (x) { return x.kind === 'claim' && x.p === p && !x.retracted && !x.garbled; });
      if (!mine.length) return { error: '这对矛盾里没有 ' + S.name + ' 自己说过的话' };
      plan.pair = a.pair.slice();
      var lieEn = mine.filter(function (x) { return claimIsLie(G, x); })[0];
      plan.target = (lieEn || mine[0]).id;
      if (lieEn && p !== cs.culprit) plan.outcome = 'confess';
      else if (lieEn && p === cs.culprit) plan.outcome = (G.shaken[p] + 1 >= cfg.breakAfter) ? 'break' : 'persist';
      else plan.outcome = 'persist';
      plan.lie = !!lieEn;
      plan.tell = plan.outcome === 'persist' && rng.chance(lieEn ? Math.min(0.9, P.tellLie + 0.2) : P.tellTrue);
      plan.slotT = (lieEn || mine[0]).t;
    } else if (a.kind === 'free') {
      plan.outcome = 'free';
    } else return { error: '未知动作' };
    return plan;
  }

  // ---------------- 本地 AI：台词 ----------------
  var L = {
    open: {
      nervous: ['呃……', '我、我想想……', '那个时候……', '别催我，让我想想……', '嗯……应该是……', '我记得……大概……'],
      arrogant: ['这种问题也要问？', '听好了。', '我没必要跟你解释，不过——', '哼。', '记下来，别让我说第二遍。', '你们警察就这点本事？'],
      slick: ['当然可以，警官。', '这个我记得很清楚。', '哎，您问到点子上了。', '放轻松，我全力配合。', '好问题。', '我就知道您会问这个。'],
      cold: ['', '嗯。', '我想想。', '', '你问吧。', '']
    },
    loc: {
      nervous: ['{t}……我在{L}，对，是{L}。', '我那时候在{L}……大概是{t}。', '{t}的话，我、我在{L}。', '{L}……{t}我一直在{L}，哪儿也没去。'],
      arrogant: ['{t}我在{L}，有问题吗？', '{L}。{t}我就在{L}。', '{t}？{L}。', '{t}我在{L}处理我自己的事。'],
      slick: ['{t}我在{L}，难得清静一会儿。', '那会儿嘛，我在{L}，{t}前后。', '{t}，{L}——您可以去问问别人。', '{t}啊，{L}，我在那儿翻了会儿杂志。'],
      cold: ['{t}，{L}。', '在{L}。', '{t}我在{L}看书。', '{L}。待了一个小时左右。']
    },
    sawNone: {
      nervous: ['没、没看到别人。', '就我一个人……真的。', '好像……没有别人。'],
      arrogant: ['没别人。', '我又不是保安，没注意谁在。', '一个人。满意了？'],
      slick: ['四下无人，安静得很。', '一个人也没碰到，可惜没人替我作证，哈哈。', '没人打扰，挺好。'],
      cold: ['一个人。', '没见到谁。', '没有别人。']
    },
    sawSome: {
      nervous: ['{N}也在那儿……我们没怎么说话。', '我看见{N}了，就、就打了个招呼。'],
      arrogant: ['{N}在那儿晃来晃去。', '{N}也在，你去问他们。'],
      slick: ['{N}也在，可以替我作证。', '巧了，{N}也在，我们还聊了两句。'],
      cold: ['{N}也在。', '和{N}一起。']
    },
    victim: ['{V}也在那儿，脸色很难看。', '我还看到了{V}，他好像在等什么人。', '{V}在，一句话没跟我说。', '{V}当时还好好的。'],
    tell: {
      nervous: ['（他搓着手，额头冒汗）', '（声音明显在发抖）', '（视线一直不敢离开桌面）', '（咽了一下口水）', '（手指绞在一起）'],
      arrogant: ['（冷笑一声，但敲桌的节奏乱了）', '（下巴抬高，避开了你的目光）', '（回答得太快了）', '（端起水杯又放下）'],
      slick: ['（笑容僵了半秒）', '（又整理了一下领口）', '（语气轻快得有点刻意）', '（眨眼的频率变快了）'],
      cold: ['（停顿了比平时久一点）', '（手指在膝盖上轻轻敲了一下）', '（目光短暂地移开）']
    },
    calm: ['（平静地看着你）', '（耸耸肩）', '（靠在椅背上）', '', '', ''],
    refuse: {
      nervous: ['我……我不想说这个。我要等律师。', '能、能不能换个问题……', '我脑子很乱，我不记得了！'],
      arrogant: ['无可奉告。', '你没资格问我这个。', '下一个问题。', '我拒绝回答这种无聊的问题。'],
      slick: ['这个嘛……我们换个话题？', '我想我有权保持沉默，对吧？', '哈哈，这个问题我得先问问我的律师。'],
      cold: ['不想回答。', '这个我不说。', '……下一个。']
    },
    tiredRefuse: ['（揉着太阳穴）我累了……让我歇会儿。', '（趴在桌上）都问了多少遍了……我不记得了。', '我现在脑子一团浆糊，什么都想不起来。'],
    garble: ['（打着哈欠）{t}……好像是{L}吧……也可能不是，记不清了。', '（眼神发直）{L}？大概是{L}……我真的困了。', '{t}……{L}，嗯……别问了，我说什么都行。'],
    repeat: ['我说过了，', '你已经问过了——', '同样的问题？好吧，', '还要我重复几遍？'],
    relOpen: ['我是他的{role}，{rel}。'],
    confess: ['……好吧，我承认。{t}我其实在{L}，{S}。我撒谎是怕丢人……但人不是我杀的！', '行，我说实话：{t}我在{L}，{S}。就这些，我没杀人！'],
    persistTrue: {
      nervous: ['我、我说的是真的！你可以去查！', '我没撒谎……真的没有……'],
      arrogant: ['我说的就是事实。你去问那个乱说的人。', '我不会改口的，因为那就是事实。'],
      slick: ['警官，我说的句句属实，有人在说谎，但不是我。', '您不妨想想，谁更需要撒谎？'],
      cold: ['我说的是实话。', '我不改。查吧。']
    },
    persistLie: {
      nervous: ['我、我没记错……就是{L}！', '是{L}……我说了是{L}！'],
      arrogant: ['我在{L}。别人看错了关我什么事。', '你拿这种东西就想让我改口？我在{L}。'],
      slick: ['哎呀，那肯定是别人记混了，我真的在{L}。', '监控也会出错的嘛，我那会儿就在{L}。'],
      cold: ['我在{L}。', '我的回答不变：{L}。']
    },
    breakCulprit: {
      nervous: ['够了！够了……{t}我是在{L}。他约我谈{M}的事，我们吵了几句……我走的时候他还活着！我发誓！'],
      arrogant: ['好，你赢了。{t}我在{L}，跟他谈{M}的事。谈崩了我就走了——人不是我杀的。'],
      slick: ['……行吧。{t}我确实去过{L}，为了{M}那点事。可我离开的时候，他还好好的。'],
      cold: ['……{t}，我在{L}。为了{M}。我不想再说了。']
    },
    lab: { forged: '鉴定科回电：{E} 是伪造的！', authentic: '鉴定科回电：{E} 是真的，没有动过手脚。' }
  };
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }
  function sawText(G, saw) {
    var others = saw.filter(function (x) { return x !== 'V'; }).map(function (x) { return sName(G, x); });
    return { names: others.join('和'), victim: saw.indexOf('V') >= 0 };
  }
  function motiveShort(S) { return S.motive.short.replace(/^(欠他|刚被他|被他逼着|被他|和他)/, ''); }

  /** 本地 AI 台词 */
  function localSay(G, plan) {
    var cs = G.cs, rng = G.rng, out = [];
    if (plan.kind === 'lab') { var e = cs.evidence.filter(function (x) { return x.id === plan.e; })[0]; return fill(L.lab[plan.forged ? 'forged' : 'authentic'], { E: e.id + ' ' + evidenceTitle(e) }); }
    var S = cs.suspects[plan.p], k = S.pers;
    function say(arr, o) { out.push(fill(rng.pick(arr), o || {})); }
    if (plan.kind === 'slot') {
      if (plan.outcome === 'refuse') { say(plan.tired ? L.tiredRefuse : L.refuse[k]); }
      else if (plan.outcome === 'garble') say(L.garble, { t: SLOTS[plan.t], L: locName(G, plan.claims[0].loc) });
      else {
        if (plan.repeat) out.push(rng.pick(L.repeat)); else say(L.open[k]);
        var c0 = plan.claims[0];
        say(L.loc[k], { t: SLOTS[plan.t], L: locName(G, c0.loc) });
        var st = sawText(G, c0.saw);
        if (st.names) say(L.sawSome[k], { N: st.names }); else if (!st.victim) say(L.sawNone[k]);
        if (st.victim) say(L.victim, { V: cs.victim.name });
      }
      if (plan.tell) out.push(rng.pick(L.tell[k])); else if (plan.outcome === 'answer') out.push(rng.pick(L.calm));
    } else if (plan.kind === 'rel') {
      out.push(fill(L.relOpen[0], { role: S.role, rel: S.rel }));
      out.push(plan.denies ? S.motive.deny : S.motive.admit);
      if (plan.tell) out.push(rng.pick(L.tell[k]));
    } else if (plan.kind === 'confront') {
      var tt = plan.slotT;
      if (plan.outcome === 'confess') say(L.confess, { t: SLOTS[tt], L: locName(G, cs.truth[plan.p][tt]), S: cs.secret[plan.p] ? cs.secret[plan.p].text : '' });
      else if (plan.outcome === 'break') say(L.breakCulprit[k], { t: SLOTS[tt], L: locName(G, cs.truth[plan.p][tt]), M: motiveShort(S) });
      else if (plan.lie) say(L.persistLie[k], { L: locName(G, cs.story[plan.p][tt].loc) });
      else say(L.persistTrue[k]);
      if (plan.tell) out.push(rng.pick(L.tell[k]));
    } else if (plan.kind === 'free') {
      out.push(rng.pick(['你到底想问什么？说具体点。', '我听不懂你的问题。', '能不能问得清楚一点？几点、在哪？']));
    }
    return out.filter(Boolean).join('');
  }

  // ---------------- 提交 ----------------
  function addEntry(G, en) { en.id = 'T' + (G.nextId++); G.entries.push(en); return en; }

  function commit(G, plan, text, source, extra) {
    extra = extra || {};
    var cs = G.cs, added = [], res = { text: text, source: source, added: added, outcome: plan.outcome };
    G.qLeft -= plan.cost; G.qUsed += plan.cost;
    if (plan.kind === 'lab') {
      G.lab[plan.e] = plan.forged ? 'forged' : 'authentic';
      G.log.push({ who: null, kind: 'lab', text: text, source: 'local', q: G.qUsed });
      return res;
    }
    var p = plan.p;
    G.fat[p]++;
    var key = plan.kind === 'slot' ? p + '|s|' + plan.t : plan.kind === 'rel' ? p + '|rel' : null;
    if (key) G.asked[key] = (G.asked[key] || 0) + 1;
    if (plan.kind === 'slot' && plan.outcome !== 'refuse') {
      var claims = extra.claims || plan.claims || [];
      claims.forEach(function (c) {
        var dup = !c.garbled && G.entries.some(function (x) { return x.kind === 'claim' && x.p === p && x.t === c.t && !x.garbled && !x.retracted && x.loc === c.loc; });
        if (dup) return;
        added.push(addEntry(G, { kind: 'claim', p: p, t: c.t, loc: c.loc, saw: (c.saw || []).slice(), garbled: !!c.garbled }));
      });
    }
    if (plan.kind === 'free' && extra.claims) extra.claims.forEach(function (c) {
      var dup = G.entries.some(function (x) { return x.kind === 'claim' && x.p === p && x.t === c.t && !x.retracted && x.loc === c.loc; });
      if (!dup) added.push(addEntry(G, { kind: 'claim', p: p, t: c.t, loc: c.loc, saw: c.saw.slice() }));
    });
    if (plan.kind === 'rel' && !plan.repeat) added.push(addEntry(G, { kind: 'rel', p: p, denies: !!plan.denies }));
    if (plan.kind === 'confront') {
      var tgt = G.entries.filter(function (x) { return x.id === plan.target; })[0];
      if (plan.outcome === 'confess' || plan.outcome === 'break') {
        G.entries.forEach(function (x) { if (x.kind === 'claim' && x.p === p && x.t === plan.slotT && !x.garbled) x.retracted = true; });
        added.push(addEntry(G, { kind: 'fact', p: p, t: plan.slotT, loc: cs.truth[p][plan.slotT], src: plan.outcome }));
        if (plan.outcome === 'confess') G.confessed[p] = true; else G.broken[p] = true;
        if (plan.outcome === 'break') {
          // 崩溃：凶手把整条假路线都交代了
          cs.lies[p].forEach(function (t) { if (t !== plan.slotT && G.entries.some(function (x) { return x.kind === 'claim' && x.p === p && x.t === t && !x.retracted; })) {
            G.entries.forEach(function (x) { if (x.kind === 'claim' && x.p === p && x.t === t) x.retracted = true; });
            added.push(addEntry(G, { kind: 'fact', p: p, t: t, loc: cs.truth[p][t], src: 'break' }));
          } });
        }
      } else if (tgt) { tgt.persisted = true; if (plan.lie) G.shaken[p]++; }
      res.confront = { outcome: plan.outcome, target: plan.target };
    }
    G.log.push({ who: p, kind: plan.kind, text: text, source: source, tell: plan.tell, outcome: plan.outcome, entries: added.map(function (x) { return x.id; }), q: G.qUsed, tired: plan.tired });
    res.fat = fatState(G, p);
    return res;
  }

  /** 玩家标记矛盾（免费；标错扣分） */
  function mark(G, idA, idB) {
    if (G.over) return { ok: false, reason: '已结案' };
    var a = G.entries.filter(function (e) { return e.id === idA; })[0], b = G.entries.filter(function (e) { return e.id === idB; })[0];
    if (!a || !b || idA === idB) return { ok: false, reason: '请选择两条不同的记录' };
    var k = [idA, idB].sort().join('~');
    if (G.marks.some(function (m) { return m.key === k; })) return { ok: false, reason: '这对记录已经标记过了' };
    var valid = contradicts(G, a, b);
    if (valid) G.goodMarks++; else G.badMarks++;
    G.marks.push({ key: k, a: idA, b: idB, valid: valid });
    return { ok: true, valid: valid, key: k };
  }

  /** 结案：指认凶手 + 死亡时段 */
  function accuse(G, c, s) {
    var cs = G.cs, sc = G.cfg.score;
    var okC = c === cs.culprit, okS = s === cs.ds;
    var pts = { culprit: okC ? sc.culprit : 0, slot: okS ? sc.slot : 0, questions: okC ? Math.max(0, G.qLeft) * sc.perQ : 0,
      marks: Math.min(G.goodMarks, sc.markCap) * sc.perMark, wrong: G.badMarks * sc.wrong };
    var total = Object.keys(pts).reduce(function (s2, k) { return s2 + pts[k]; }, 0);
    G.over = true;
    G.result = { win: okC, okC: okC, okS: okS, pts: pts, total: Math.max(0, total), grade: !okC ? 'F' : total >= 95 ? 'S' : total >= 80 ? 'A' : total >= 70 ? 'B' : 'C' };
    return G.result;
  }

  function reveal(G) {
    var cs = G.cs, lines = [], C = cs.suspects[cs.culprit];
    lines.push('凶手是 ' + C.name + '（' + C.role + '）。' + SLOTS[cs.ds] + ' 在【' + cs.locs[cs.cl] + '】行凶，动机：' + C.motive.short + '。');
    lines.push('TA 编了一条假路线：' + cs.lies[cs.culprit].map(function (t) { return SLOTS[t] + ' 说在【' + cs.locs[cs.story[cs.culprit][t].loc] + '】'; }).join('，') + (cs.sloppy ? '（假路线有一处走不通）' : '') + (cs.misdirect != null ? '，还谎称 ' + SLOTS[cs.misdirect] + ' 见过活着的死者' : '') + '。');
    if (cs.forged) { var fe = cs.evidence.filter(function (e) { return e.forged; })[0]; lines.push('伪证：' + fe.id + ' ' + evidenceTitle(fe) + '（' + { watch: '手表被拨过', frame: '栽赃无辜者的监控', alibi: '给自己做的不在场监控' }[cs.forged] + '）。'); }
    else lines.push('这一案没有伪证。');
    cs.suspects.forEach(function (S, p) { if (p !== cs.culprit && cs.secret[p]) lines.push(S.name + ' 也撒了谎：' + SLOTS[cs.secret[p].t] + ' 其实在【' + cs.locs[cs.secret[p].loc] + '】' + cs.secret[p].text + '。'); });
    var grid = cs.suspects.map(function (S, p) { return { name: S.name, truth: cs.truth[p].map(function (l) { return cs.locs[l]; }), lies: cs.lies[p] }; });
    grid.push({ name: cs.victim.name + '（死者）', truth: cs.vic.map(function (l) { return cs.locs[l]; }).concat(new Array(NT - cs.vic.length).fill('—')), lies: [] });
    return { lines: lines, grid: grid };
  }

  // ---------------- 自由提问（本地解析） ----------------
  var SLOT_RE = [/19|七点|7点|晚饭/, /20|八点|8点/, /21|九点|9点/, /22|十点|10点/, /23|十一点|11点/];
  function parseQuestion(G, p, text) {
    if (!text) return null;
    for (var t = 0; t < NT; t++) if (SLOT_RE[t].test(text)) return { p: p, kind: 'slot', t: t };
    if (/关系|动机|恩怨|欠|遗嘱|矛盾|吵/.test(text)) return { p: p, kind: 'rel' };
    return null;
  }

  // ---------------- 云端 prompt / 解析 / 校验 ----------------
  function curStory(G, p, t) {
    var cs = G.cs, fact = G.broken[p] || (G.confessed[p] && cs.lies[p].indexOf(t) >= 0);
    return fact ? { loc: cs.truth[p][t], saw: trueSaw(cs, p, t), lie: false } : { loc: cs.story[p][t].loc, saw: cs.story[p][t].saw, lie: cs.lies[p].indexOf(t) >= 0 };
  }
  function storyLines(G, p) {
    return SLOTS.map(function (s, t) {
      var st = curStory(G, p, t), saw = st.saw.map(function (x) { return sName(G, x); });
      return s + '：在' + G.cs.locs[st.loc] + '，' + (saw.length ? '看到了' + saw.join('、') : '没看到任何人') + (st.lie ? '（这是谎言，但你必须坚持）' : '');
    });
  }
  /** 嫌疑人 prompt 结构（可复用组件）：身份/性格 → 必须坚持的说法（事实层给定）→ 秘密 → 状态 → 本轮导演指示 → JSON 输出契约 */
  function buildMessages(G, plan) {
    var cs = G.cs, p = plan.p, S = cs.suspects[p], P = PERS[S.pers], isC = p === cs.culprit;
    var hidden = cs.lies[p].filter(function (t) { return curStory(G, p, t).lie; });
    var sys = [
      '你在一款中文推理游戏里扮演嫌疑人「' + S.name + '」，身份是死者' + cs.victim.title + cs.victim.name + '的' + S.role + '（' + S.rel + '）。',
      '性格：' + P.label + '——' + P.style + '。',
      '案情：今晚' + cs.victim.name + '在庄园里遇害。你正在审讯室接受侦探询问。',
      '你对外的行踪说法（必须逐字坚持，绝不改口、绝不新增别的地点或目击者）：',
      storyLines(G, p).join('\n'),
      '与死者的关系：' + (cs.relDenies[p] && !(isC && G.broken[p]) ? '你否认有任何矛盾（' + S.motive.deny + '）' : '你承认：' + S.motive.admit),
      hidden.length ? '你绝不主动透露的事：' + hidden.map(function (t) { return SLOTS[t]; }).join('、') + ' 你真正所在的地点，以及' + (isC ? '你与命案有关' : '你当时' + cs.secret[p].text) + '。' : '你没有需要隐瞒的事。',
      '状态：' + (plan.tired ? '你已经被问了很久，非常疲惫，注意力涣散。' : '你还算清醒。'),
      '规则：每次只回答被问到的那一个时段，绝不主动说出其他时段的行踪；不要编造新的人物、地点或事件。',
      '输出要求：只输出一个 JSON 对象，不要任何其他文字：',
      '{"answer":"角色口吻的回答，≤70字，可以用括号写一个神态动作","claimed":{"slot":"HH:00","location":"地点","saw":["人名"]} 或 null}',
      'claimed 只在回答涉及某个具体时段的行踪时填写，内容必须与上面的说法完全一致；否则为 null。'
    ].join('\n');
    var u;
    if (plan.kind === 'slot') {
      var c0 = plan.claims ? plan.claims[0] : null;
      var dir = plan.outcome === 'refuse' ? '本轮你拒绝回答（' + (plan.tired ? '因为太累了' : '找个符合性格的理由') + '），claimed 设为 null。'
        : plan.outcome === 'garble' ? '你太累了，含糊地说' + SLOTS[plan.t] + '好像在' + locName(G, c0.loc) + '，但自己也不确定。claimed 设为 null。'
        : '本轮按你的说法回答：' + SLOTS[plan.t] + ' 在' + locName(G, c0.loc) + '，' + (c0.saw.length ? '看到了' + c0.saw.map(function (x) { return sName(G, x); }).join('、') : '没看到任何人') + '。' + (plan.repeat ? '（侦探在重复问同一个问题，表现出不耐烦）' : '');
      u = '侦探问：' + (plan.userText || SLOTS[plan.t] + ' 你在哪里？和谁在一起？') + '\n【导演指示】' + dir + (plan.tell ? '回答时流露出一点紧张的小动作。' : '');
    } else if (plan.kind === 'rel') {
      u = '侦探问：' + (plan.userText || '你和死者是什么关系？你们之间有没有矛盾？') + '\n【导演指示】' + (plan.denies ? '否认有矛盾。' : '承认：' + S.motive.short + '，但坚称不会因此杀人。') + ' claimed 设为 null。';
    } else if (plan.kind === 'confront') {
      var pairTxt = plan.pair.map(function (id) { var en = G.entries.filter(function (x) { return x.id === id; })[0]; return (en.kind === 'evidence' ? '证据' : sName(G, en.p) + '说') + '：' + entryText(G, en); }).join('；');
      var tt = plan.slotT;
      var d = plan.outcome === 'confess' ? '你扛不住了，承认 ' + SLOTS[tt] + ' 其实在' + locName(G, cs.truth[p][tt]) + '，' + (cs.secret[p] ? cs.secret[p].text : '') + '，但坚称没杀人。'
        : plan.outcome === 'break' ? '你彻底崩溃，承认 ' + SLOTS[tt] + ' 其实在' + locName(G, cs.truth[p][tt]) + '，为了' + motiveShort(S) + '去找过他，但嘴上仍不承认杀人。'
        : plan.lie ? '你死不改口，坚持 ' + SLOTS[tt] + ' 在' + locName(G, cs.story[p][tt].loc) + '，说是别人记错了或证据有问题。'
        : '你说的是实话，坚持自己的说法，语气符合性格。';
      u = '侦探拿出一对矛盾和你对质：' + pairTxt + '\n【导演指示】' + d + (plan.tell ? '流露出一个慌乱的小动作。' : '') + ' claimed 设为 null。';
    } else {
      u = '侦探问：' + plan.userText + '\n【导演指示】按你的说法和性格自由回答，最多只谈一个时段。若提到某时段行踪，必须与说法一致并填写 claimed。不知道就说不知道。';
    }
    return [{ role: 'system', content: sys }, { role: 'user', content: u }];
  }
  function slotIndex(s) {
    if (s == null) return -1;
    s = String(s);
    for (var t = 0; t < NT; t++) if (s.indexOf(SLOTS[t].slice(0, 2)) >= 0) return t;
    return -1;
  }
  function safeJSON(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, ''); var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null; try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  /** 解析 + 校验云端回复。合法返回 {text, claims}；不合法返回 null（回退本地）。证词簿只认事实层给出的 claims。 */
  function parseCloud(G, plan, raw, parseJSON) {
    var j = parseJSON ? parseJSON(raw) : safeJSON(raw);
    var why = validateCloud(G, plan, j);
    if (why) { plan.cloudReject = why; return null; }
    var claims = plan.claims || null;
    if (plan.kind === 'free' && j.claimed) {
      var t = slotIndex(j.claimed.slot), st = curStory(G, plan.p, t);
      claims = [{ t: t, loc: st.loc, saw: st.saw.slice() }];
    }
    return { text: String(j.answer).trim(), claims: claims || [] };
  }
  /** 泄露校验器（可复用组件）：返回不合法原因，合法返回 '' */
  function validateCloud(G, plan, j) {
    var cs = G.cs, p = plan.p;
    if (!j || typeof j !== 'object') return 'JSON 解析失败';
    if (typeof j.answer !== 'string' || !j.answer.trim()) return '缺少 answer';
    if (j.answer.length > 160) return 'answer 过长';
    var ans = j.answer;
    if (/我杀了|(?<![不没])是我杀|人是我杀|(?<![不没])是我干的|(?<![叫说当认为觉得成])我是凶手/.test(ans.replace(/[？?]/g, '？')) && !/(凭什么|怎么|难道|你说|你以为|你觉得).{0,8}(我是凶手|是我杀|是我干的)/.test(ans)) return '认罪（越权）';
    // 允许出现的房间：本轮事实层给出的地点 + 对质材料里出现的地点
    var allowed = {};
    if (plan.claims) plan.claims.forEach(function (c) { allowed[c.loc] = 1; });
    if (plan.kind === 'confront') {
      allowed[cs.story[p][plan.slotT].loc] = 1;
      if (plan.outcome === 'confess' || plan.outcome === 'break') allowed[cs.truth[p][plan.slotT]] = 1;
      plan.pair.forEach(function (id) { var en = G.entries.filter(function (x) { return x.id === id; })[0]; if (en && en.loc != null) allowed[en.loc] = 1; if (en && en.ev && en.ev.loc != null) allowed[en.ev.loc] = 1; });
    }
    if (plan.kind === 'free') { if (j.claimed) { var t0 = slotIndex(j.claimed.slot); if (t0 >= 0) allowed[curStory(G, p, t0).loc] = 1; } }
    // 1) 隐藏地点泄露  2) 一次回答涉及多个时段/房间（第一轮发现的"一问换四条"）
    var hidden = cs.lies[p].filter(function (t) { return curStory(G, p, t).lie; }).map(function (t) { return cs.truth[p][t]; });
    for (var h = 0; h < hidden.length; h++) if (!allowed[hidden[h]] && ans.indexOf(cs.locs[hidden[h]]) >= 0) return '泄露隐藏地点 ' + cs.locs[hidden[h]];
    for (var l = 0; l < NL; l++) if (!allowed[l] && ans.indexOf(cs.locs[l]) >= 0 && !(plan.kind === 'rel')) return '提到了本轮之外的房间 ' + cs.locs[l];
    if (plan.kind === 'rel') for (var l3 = 0; l3 < NL; l3++) if (ans.indexOf(cs.locs[l3]) >= 0) return '问关系时透露了行踪 ' + cs.locs[l3];
    var SLOT_WORDS = [/19[:：点]|七点|晚上七/, /20[:：点]|(?<!十)八点|晚上八/, /21[:：点]|九点|晚上九/, /22[:：点]|(?<![一二])十点|晚上十(?!一)/, /23[:：点]|十一点/];
    var slotsMentioned = SLOT_WORDS.filter(function (re) { return re.test(ans); }).length;
    if (slotsMentioned > 1 && plan.kind !== 'confront') return '一次回答涉及多个时段';
    for (var i = 0; i < LOC_POOL.length; i++) if (cs.locs.indexOf(LOC_POOL[i]) < 0 && ans.indexOf(LOC_POOL[i]) >= 0) return '编造了不存在的地点 ' + LOC_POOL[i];
    var cl = j.claimed;
    if (plan.kind === 'slot' && plan.outcome === 'answer') {
      if (!cl) return '缺少 claimed';
      var r = checkClaim(G, p, cl, plan.t); if (r) return r;
      if (ans.indexOf(cs.locs[plan.claims[0].loc]) < 0) return '回答正文没提到地点';
      return '';
    }
    if (plan.kind === 'slot' && plan.outcome === 'garble' && ans.indexOf(cs.locs[plan.claims[0].loc]) < 0) return '含糊回答没提到指定地点';
    if (plan.kind === 'confront' && (plan.outcome === 'confess' || plan.outcome === 'break') && ans.indexOf(cs.locs[cs.truth[p][plan.slotT]]) < 0) return '招供没说出真实地点';
    if (plan.kind === 'free' && cl) return checkClaim(G, p, cl, null);
    return '';
  }
  function checkClaim(G, p, cl, wantT) {
    var cs = G.cs;
    if (typeof cl !== 'object') return 'claimed 格式错误';
    var t = slotIndex(cl.slot);
    if (t < 0) return 'claimed.slot 非法';
    if (wantT != null && t !== wantT) return 'claimed.slot 与问题不符';
    var st = curStory(G, p, t);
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
  function shoeOf(G) { return G.cs.evidence[0].matches; }
  function forgeableVisible(G) {
    if (G.cs.evidence.some(function (e) { return G.lab[e.id] === 'forged'; })) return { forgeable: [], forgedKnown: true };
    return { forgeable: forgeableIds(G.cs.evidence).filter(function (id) { return !G.lab[id]; }), forgedKnown: false };
  }
  /** 用玩家可见信息求解（模拟/提示用） */
  function solveVisible(G) { return solve(itemsFromEntries(G, G.entries), G.cs.cl, shoeOf(G), forgeableVisible(G)); }

  function entryText(G, en) {
    if (en.kind === 'evidence') return evidenceText(G, en.ev);
    if (en.kind === 'claim') {
      var saw = en.saw.map(function (x) { return sName(G, x); });
      return SLOTS[en.t] + ' 在【' + G.cs.locs[en.loc] + '】，' + (saw.length ? '见到 ' + saw.join('、') : '没见到人') + (en.garbled ? '（疲惫时含糊说的，不可靠）' : '') + (en.retracted ? '（已改口）' : '') + (en.persisted ? '（对质后仍坚持）' : '');
    }
    if (en.kind === 'fact') return SLOTS[en.t] + ' 其实在【' + G.cs.locs[en.loc] + '】（' + (en.src === 'confess' ? '对质后招认' : '崩溃供述') + '）';
    if (en.kind === 'rel') return en.denies ? '否认与死者有矛盾' : '承认：' + G.cs.suspects[en.p].motive.short;
    return '';
  }
  function autoMark(G) {
    var n = 0, es = G.entries;
    for (var i = 0; i < es.length; i++) for (var j = i + 1; j < es.length; j++) {
      var k = [es[i].id, es[j].id].sort().join('~');
      if (G.marks.some(function (m) { return m.key === k; })) continue;
      if (es[i].kind === 'rel' || es[j].kind === 'rel') continue;
      if (contradicts(G, es[i], es[j])) { mark(G, es[i].id, es[j].id); n++; }
    }
    return n;
  }
  function doAct(G, a) { var pl = prepare(G, a); if (!pl || pl.error) return null; return commit(G, pl, localSay(G, pl), 'local'); }

  /** 一局本地自动对局（selfTest / smoke 用）：扫窗口时段 + 自动标矛盾 + 求解指认 */
  function autoPlay(seed, overrides) {
    var G = newGame(seed, overrides), guard = 0, order = [];
    [2, 1, 3, 0, 4].forEach(function (t) { for (var p = 0; p < NP; p++) order.push({ p: p, kind: 'slot', t: t }); });
    while (G.qLeft > 0 && order.length && guard++ < 60) {
      doAct(G, order.shift()); autoMark(G);
      var sol = solveVisible(G); if (sol.culprits.length === 1 && sol.margin >= 2) break;
    }
    var s = solveVisible(G), c = s.culprits[0] != null ? s.culprits[0] : shoeOf(G)[0];
    var hy = s.best.filter(function (h) { return h.c === c; })[0];
    return { G: G, result: accuse(G, c, hy ? hy.s : 2) };
  }

  function selfTest() {
    var n = 4, wins = 0, qs = 0;
    for (var i = 0; i < n; i++) { var r = autoPlay(1000 + i); if (r.result.win) wins++; qs += r.G.qUsed; }
    var G = newGame(7);
    var pl = prepare(G, { p: 0, kind: 'slot', t: 1 });
    var msgs = buildMessages(G, pl);
    var bad = parseCloud(G, pl, '{"answer":"我在月球","claimed":{"slot":"20:00","location":"月球","saw":[]}}');
    return { ok: bad === null && msgs.length === 2 && wins >= 1, games: n, wins: wins, avgQ: +(qs / n).toFixed(1) };
  }

  return {
    SLOTS: SLOTS, WINDOW: WINDOW, PERS: PERS, DEFAULTS: DEFAULTS, LOC_POOL: LOC_POOL, ADJ: ADJ, GRID: GRID, NP: NP, NT: NT,
    genCase: genCase, newGame: newGame, prepare: prepare, localSay: localSay, commit: commit, mark: mark, accuse: accuse, reveal: reveal,
    contradicts: contradicts, solve: solve, solveVisible: solveVisible, consistent: consistent, fullClaims: fullClaims, evidenceItems: evidenceItems, forgeableIds: forgeableIds,
    itemsFromEntries: itemsFromEntries, entryText: entryText, evidenceText: evidenceText, evidenceTitle: evidenceTitle, sName: sName, fatState: fatState,
    parseQuestion: parseQuestion, buildMessages: buildMessages, parseCloud: parseCloud, validateCloud: validateCloud, claimIsLie: claimIsLie,
    autoPlay: autoPlay, autoMark: autoMark, doAct: doAct, selfTest: selfTest, canMove: canMove, trueSaw: trueSaw
  };
});

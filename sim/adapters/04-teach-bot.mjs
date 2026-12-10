// 04 教它分拣 · 文字化 UI 适配器（三种学生大脑：rule 最近邻 / model 揣摩型（网页默认）/ cloud 受约束云端 LLM 学生）
import { require, RNG } from '../lib.mjs';
const L = require('../prototypes/04-teach-bot/logic.js');

export const meta = {
  id: '04-teach-bot', title: '教它分拣',
  // 第三轮（A4）：一句话目标；示例/提示卡/补课/归因在第一次用到时出现在界面上。第二轮长说明见 git 历史。
  rules: '每一单你知道订单规则、机器人不知道：挑几个示例（✔要/✘不要）教它，它会去分 20 件新货，分得越对星越多。',
  conditions: {
    rule: '最近邻学生（照猫画虎）：不总结规律，新货最像哪个示例就跟它分',
    model: '揣摩型学生（网页默认）：贝叶斯归纳 + 推断"老师为什么挑这个示例"（教学性推理）',
    cloud: '受约束云端 LLM 学生：只看抽象代号、用规定语法给候选规则，代码校验与示例不矛盾并按性格挑选、执行分拣；不合法回退揣摩型（第三轮已放弃，仅存档）',
    fuzzy: '第三轮·学生能力「普通」：会举一反三但不太果断（后验 p^0.5）',
    fuzzy2: '第三轮·学生能力「迷糊」：会举一反三但很拿不定主意（后验 p^0.25）',
  },
  defaultCondition: 'model',
};

export async function createSession({ seed, condition = 'model', carry, cloud }) {
  // 第四轮（评审 C）：默认「推荐 4 个 + 标出能教什么」；条件带 @pool = 第三轮的全部候选池（对照）
  const [cond0, ver] = String(condition).split('@'); condition = cond0;
  const batchMode = ver !== 'pool' && ver !== 'pool2';
  // 第四轮 C 第二版（@b2 / @pool2，两组同样处理）：第一版跑测里 LLM 试玩者在"用提示卡/收回提示卡"上来回切（233 次）、格子满了仍看到 [aN] 编号，
  // 这两点是文字接口的问题而不是玩法本身：v2 起提示卡每单选定后不再列出"收回"，格子满时推荐只作展示、不带编号。
  const v2 = ver !== 'batch' && ver !== 'pool'; // 第五轮起所有新条件都沿用 v2 的文字接口修正
  // 第五轮（评审待办 A，同种子配对的三组都基于 v2）：@b2 = 第四轮推荐视图（无"教完"信号）· @cue = @b2 + 第四轮看数据后加的提示（4 个推荐都教不了新东西时）
  //   · @pv（= 默认，网页版）= @b2 + 实时预览「它现在会怎么分」6 件样例 + 6 件都有把握分对时「可以交了」
  const showCue = ver === 'cue', showPreview = ver === 'pv' || !ver;
  const G = L.newGame(seed);
  const brain = ['rule', 'model', 'cloud', 'literal', 'fuzzy', 'fuzzy2'].includes(condition) ? condition : 'model';
  const tierName = (L.TIERS.find(t => t.brain === brain) || {}).name || L.BRAINS[brain].name;
  let S = null, phase = 'teach', fb = '';
  const sources = [], log = [];
  function start() { S = { lv: G.levels[G.cur], sel: [], hint: -1, retaught: false, learned: null, ev: null, src: 'local', mode: batchMode ? 'batch' : 'all', shown: [], batch: null, batchViews: 0, adds: 0 }; phase = 'teach'; }
  const lb = brain === 'cloud' ? 'model' : brain;
  function hintActs(acts) {
    if (G.cur === 0) return;
    if (v2 && S.hint >= 0) return; // v2：这一单的提示卡已选定
    L.FEATURES.forEach((f, fi) => { if (S.hint === fi) acts.push({ id: 'h' + fi, label: `收回提示卡「注意${f.name}」` }); else if (G.hints > 0 || S.hint >= 0) acts.push({ id: 'h' + fi, label: `用提示卡「注意${f.name}」` }); });
  }
  function batch() { if (!S.batch) { S.batch = L.suggestBatch(S.lv, lb, S.sel, S.hint, { exclude: S.shown }); S.batch.forEach(c => { if (!S.shown.includes(c.id)) S.shown.push(c.id); }); S.batchViews++; } return S.batch; }
  start();
  const name = id => L.objText(L.obj(id));
  const pvLog = []; // 每次教学画面上预览的状态（第五轮分析用）
  function previewText() {
    const pv = L.previewSort(S.lv, lb === 'model' ? 'model' : lb, S.sel, S.hint);
    pvLog.push({ level: G.cur + 1, sel: S.sel.length, sure: pv.sure, ready: pv.ready });
    if (!S.sel.length) return '\n👀 它现在会怎么分（6 件样例货，不在考题里）：还没教，它只能瞎猜。';
    return '\n👀 它现在会怎么分（6 件样例货，不在考题里；对错按订单）：\n' + pv.items.map(x => `  ${x.text} → 它会：${x.verdictText} ${x.ok ? '✔对' : x.verdict < 0 ? '？' : '✘错'}`).join('\n') + '\n  ' + L.previewSummary(pv);
  }
  const hud = () => `第 ${G.cur + 1}/5 单 · 星 ${G.results.reduce((a, r) => a + (r ? r.stars : 0), 0)}/15 · 提示卡 ${G.hints}`;
  function robotLine(lv) { const r = lv.robot; return `机器人：${r.name}（${r.title}）—— ${r.kind === 'forgetful' ? '只记得最后选的 ' + r.memory + ' 个示例，顺序很重要' : r.desc} 天生偏爱看：${L.FEATURES[r.bias].name}`; }
  async function learn() {
    const lv = S.lv, ex = S.sel.slice(), hint = S.hint;
    let v = null, src = 'local';
    if (brain === 'cloud') {
      const r = await cloud(L.buildCloudStudentMessages(lv, ex, hint), { temperature: 0.7, max_tokens: 320 });
      v = r.ok ? L.parseCloudStudent(lv, ex, r.text) : null; src = v ? 'cloud' : 'fallback';
    }
    S.learned = v || L.studentLearn(brain === 'rule' ? 'rule' : 'model', lv, ex, hint, G.rng);
    S.src = src; sources.push(src);
  }
  return {
    async view() {
      const lv = S.lv;
      if (phase === 'teach' && S.mode === 'batch') {
        const mem = lv.robot.memory, B = batch();
        const chosen = S.sel.map((id, i) => `  ${i + 1}. ${name(id)} ${L.labelOf(lv, id) ? '✔要' : '✘不要'}${S.sel.length - i > mem ? '（它已经忘了）' : ''}`).join('\n');
        const acts = [];
        if (S.sel.length < lv.K) B.forEach((c, i) => acts.push({ id: 'a' + i, label: `加入示例：${c.text} ${c.yes ? '✔要' : '✘不要'} —— ${c.teach}${c.cmp ? '；' + c.cmp : ''}` }));
        acts.push({ id: 'more', label: '换一批推荐' });
        if (S.sel.length) acts.push({ id: 'undo', label: '撤掉最后加的一个示例' });
        acts.push({ id: 'all', label: `看全部 ${lv.pool.length} 个候选（一次选定一组）` });
        hintActs(acts);
        if (S.sel.length) acts.push({ id: 'go', label: `交给 ${lv.robot.name} 学习（已选 ${S.sel.length}/${lv.K}）` });
        const full = S.sel.length >= lv.K;
        const tip = G.cur === 0 && !S.retaught ? '\n💡 从推荐里挑一个加进去（✔ = 订单要的，✘ = 不要的），每个后面写着它能教什么。挑够了就交给它学习，它会去分 20 件没见过的货。少用格子还能加分。'
          : G.cur === 1 && !S.retaught ? '\n🔓 新解锁：提示卡（整局 2 张），让它更「注意」某个特征。' : '';
        return { text: `${hud()}\n${lv.title}（${lv.tierName}）· 学生能力：${tierName}\n🔒 订单（只有你看得见）：${lv.orderText}\n${robotLine(lv)}\n已选 ${S.sel.length}/${lv.K}：${S.sel.length ? '\n' + chosen : '（无）'}\n推荐的 4 个候选（每个都标了它能教什么）：\n` +
          (v2 && full ? '（格子满了：交给它学习，或撤掉一个再换）\n' : '') + B.map((c, i) => `  ${v2 && full ? '·' : `[a${i}]`} ${c.text} ${c.yes ? '✔要' : '✘不要'} —— ${c.teach}${c.cmp ? '；' + c.cmp : ''}`).join('\n') +
          (showCue && S.sel.length && B.every(c => !c.kills && c.gain <= 0.03) ? '\n✅ 这 4 个都教不了它新东西——它可能已经学会了，可以直接交给它学习。' : '') +
          (showPreview ? previewText() : '') +
          (S.hint >= 0 ? `\n提示卡：注意${L.FEATURES[S.hint].name}` : '') + (S.retaught ? '\n（补课中，本关 -15 分）' : '') + tip, actions: acts };
      }
      if (phase === 'teach') {
        const mem = lv.robot.memory;
        const poolTxt = lv.pool.map((id, i) => {
          const k = S.sel.indexOf(id), forgot = k >= 0 && S.sel.length - k > mem;
          return `  [${i}] ${name(id)} ${L.labelOf(lv, id) ? '✔要' : '✘不要'}${k >= 0 ? ` ← 已选第${k + 1}个${forgot ? '（它已经忘了）' : ''}` : ''}`;
        }).join('\n');
        // 第二轮跑测修正：逐个点选会让 LLM 试玩者陷入"选上又取消"的循环（短记忆造成，不代表真人），
        // 因此提供一次性"按顺序选定一组"（相当于真人扫一眼候选池后连点几下），也保留逐个点选。
        const acts = [{ id: 'set', label: `按顺序选定一组示例并直接交给它学习（在 free 里写编号，逗号分隔，最多 ${lv.K} 个，例如 0,4,7）` }];
        // 逐个点选（p<i>）在 act() 里仍可用，但不再列出：LLM 试玩者会在逐个点选上无限循环（见 research/playtest-interviews.md 说明）
        hintActs(acts);
        if (S.sel.length) acts.push({ id: 'go', label: `交给 ${lv.robot.name} 学习（已选 ${S.sel.length}/${lv.K}）` });
        const tip = G.cur === 0 && !S.retaught ? '\n💡 从候选池里挑几个示例交给它（✔ = 订单要的，✘ = 不要的）。它会自己总结规律，去分 20 件没见过的货。少用格子还能加分。'
          : G.cur === 1 && !S.retaught ? '\n🔓 新解锁：提示卡（整局 2 张），让它更「注意」某个特征。' : '';
        return { text: `${hud()}\n${lv.title}（${lv.tierName}）· 学生能力：${tierName}\n🔒 订单（只有你看得见）：${lv.orderText}\n${robotLine(lv)}\n候选池（最多选 ${lv.K} 个）：\n${poolTxt}` +
          (S.hint >= 0 ? `\n提示卡：注意${L.FEATURES[S.hint].name}` : '') + (S.retaught ? '\n（补课中，本关 -15 分）' : '') + tip, actions: acts };
      }
      if (phase === 'learned') {
        const R = S.learned;
        const acts = [{ id: 'run', label: '上岗分拣！' }];
        if (!S.retaught) acts.push({ id: 'redo', label: '补课：改示例（-15 分，仅一次）' });
        return { text: `${hud()}\n${lv.robot.name} 说：${R.speech}` + (R.note ? `\n💭 ${R.note}` : '') +
          (R.alts && R.alts.length ? `\n（也犹豫过：${R.alts.map(a => a.text + (a.p != null ? ' ' + a.p + '%' : '')).join('；')}）` : '') +
          `\n🔒 真正的订单：${lv.orderText}\n它学了 ${Math.min(S.sel.length, lv.robot.memory)} 个示例` + (S.hint >= 0 ? `，提示卡：注意${L.FEATURES[S.hint].name}` : ''), actions: acts };
      }
      if (phase === 'result') return { text: fb, actions: [{ id: 'next', label: G.cur < 4 ? '下一单 →' : '看总成绩' }], trivial: true };
      return { text: fb || '游戏结束', actions: [{ id: 'next', label: '结束' }], trivial: true };
    },
    async act({ id, free }) {
      const lv = S.lv;
      if (phase === 'teach' && S.mode === 'batch') {
        if (/^a\d$/.test(id)) {
          const c = batch()[+id.slice(1)]; if (!c || S.sel.length >= lv.K) return { text: '不能再加了' };
          S.sel.push(c.id); S.adds++; S.batch = null;
          return { text: `加入了 ${c.text}（${c.yes ? '✔要' : '✘不要'}），已选 ${S.sel.length}/${lv.K}` + (S.sel.length >= lv.K ? '。格子满了，可以交给它学习。' : '') };
        }
        if (id === 'more') { S.batch = null; return { text: '换了一批推荐' }; }
        if (id === 'undo') { const x = S.sel.pop(); S.batch = null; return { text: x == null ? '没有可撤的' : `撤掉了 ${name(x)}` }; }
        if (id === 'all') { S.mode = 'all'; S.switchedAll = true; return { text: '切到了全部候选' }; }
      }
      if (phase === 'teach') {
        if (/^h\d$/.test(id)) S.batch = null;
        if (id === 'set') {
          const idx = [...new Set(String(free || '').match(/\d+/g)?.map(Number) || [])].filter(i => lv.pool[i] != null).slice(0, lv.K);
          if (!idx.length) return { text: '没读到有效编号' };
          S.sel = idx.map(i => lv.pool[i]);
          // LLM 试玩者会反复"选定"而不提交（第二轮跑测观察），因此选定即提交
          const picked = `选定了 ${S.sel.length}/${lv.K} 个：` + idx.map(i => `[${i}]${L.labelOf(lv, lv.pool[i]) ? '✔' : '✘'}`).join(' ');
          await learn(); phase = 'learned';
          return { text: `${picked}。${lv.robot.name} 学完了。` };
        }
        if (/^p\d+$/.test(id)) {
          const pid = lv.pool[+id.slice(1)]; if (pid == null) return { text: '没有这个示例' };
          const k = S.sel.indexOf(pid);
          if (k >= 0) { S.sel.splice(k, 1); return { text: `取消了 ${name(pid)}` }; }
          if (S.sel.length >= lv.K) return { text: `最多只能选 ${lv.K} 个，先取消一个` };
          S.sel.push(pid); return { text: `选了 ${name(pid)}（${L.labelOf(lv, pid) ? '✔要' : '✘不要'}），已选 ${S.sel.length}/${lv.K}` };
        }
        if (/^h\d$/.test(id)) {
          const h = +id.slice(1);
          if (S.hint === h) { S.hint = -1; G.hints++; return { text: '收回了提示卡' }; }
          if (S.hint < 0) { if (G.hints <= 0) return { text: '提示卡用完了' }; G.hints--; }
          S.hint = h; return { text: `提示卡：注意${L.FEATURES[h].name}` };
        }
        if (id === 'go') {
          if (!S.sel.length) return { text: '至少选一个示例' };
          await learn(); phase = 'learned';
          return { text: `${lv.robot.name} 学完了。` };
        }
        return { text: '无效操作' };
      }
      if (phase === 'learned') {
        if (id === 'redo' && !S.retaught) { S.retaught = true; S.learned = null; phase = 'teach'; return { text: '补课：重新挑示例（本关 -15 分）' }; }
        if (id !== 'run') return { text: '无效操作' };
        const R = S.learned;
        S.ev = L.evaluate(lv, R.labels, S.sel.length, S.retaught);
        G.results[G.cur] = S.ev;
        const wrong = S.ev.res.filter(r => r.got !== r.truth);
        const why = L.explainText(lv, S.sel, R);
        const credit = brain === 'rule' ? '' : L.creditText(lv, S.sel, R);
        const pvNow = L.previewSort(lv, lb === 'model' ? 'model' : lb, S.sel, S.hint);
        log.push({ pvReady: pvNow.ready, pvSure: pvNow.sure, level: G.cur + 1, mode: S.mode, switchedAll: !!S.switchedAll, batchViews: S.batchViews, correct: S.ev.correct, errors: why.e.errors, attributable: why.e.attributable, kind: why.e.kind, used: S.sel.length, hint: S.hint, q: +L.teachQuality(lv, S.sel).toFixed(3) });
        fb = `传送带结果：${S.ev.correct}/20 分对，${'★'.repeat(S.ev.stars)}${'☆'.repeat(3 - S.ev.stars)}，本关 ${S.ev.score} 分。\n${lv.robot.name}：${R.ruleText} ${S.ev.react}\n真正的订单：${lv.orderText}` +
          (credit && S.ev.correct >= 14 ? `\n✨ 为什么对？${credit}` : '') +
          (why.text ? `\n🔍 为什么错？${why.text}` : '') +
          (wrong.length ? `\n分错的：${wrong.slice(0, 8).map(r => name(r.id) + (r.truth ? '（该要）' : '（不该要）')).join('、')}${wrong.length > 8 ? ' 等 ' + wrong.length + ' 件' : ''}` : '');
        phase = 'result';
        return { text: fb };
      }
      if (phase === 'result') {
        G.cur++;
        if (G.cur >= G.levels.length) { const f = L.finalScore(G); phase = 'over'; fb = `🏁 ${f.grade} · ${f.stars}/15 星 · 总分 ${f.total}`; return { text: fb }; }
        start(); return { text: '' };
      }
      return { text: '' };
    },
    get over() { return phase === 'over'; },
    result() {
      const f = L.finalScore(G);
      const errs = log.reduce((s, x) => s + x.errors, 0), att = log.reduce((s, x) => s + x.attributable, 0);
      return { win: f.stars >= 10, score: f.stars, text: `${f.grade} ${f.stars}/15 星（≥10 星算赢）总分 ${f.total}，学生：${tierName}`,
        metrics: { brain, sources, levels: log, preview: pvLog, attributableRate: errs ? +(att / errs).toFixed(2) : null, meanQuality: +(log.reduce((s, x) => s + x.q, 0) / Math.max(1, log.length)).toFixed(3) } };
    },
    carry() { return { prevStars: L.finalScore(G).stars }; },
  };
}

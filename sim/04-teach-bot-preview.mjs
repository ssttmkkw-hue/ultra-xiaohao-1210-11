// 04 教它分拣 · 第五轮（round-4 评审待办 A）：「它现在会怎么分」实时预览 + 「可以交了」信号——信号准不准、按信号停手会不会少拿星
// 画像（学生=机灵 model，不用提示卡，同种子配对：同一局、同一学生随机源）：
//   随手·推荐·挑满        = 第四轮界面下的新手：从推荐的 4 个里随手挑，挑 K-2~K 个后交
//   随手·推荐·看预览停    = 第五轮：随手挑，但预览一出现「可以交了」就交（否则挑到 K 个）
//   看标签·推荐·挑满 / 看标签·推荐·看预览停 = 优先挑标着「能排除…」的
//   随手·推荐·挑到K个 = 公平对照："看信号停"在没出现信号时会挑到 K 个，所以也和"总是挑到 K 个"比
//   随手·推荐·看 r4 提示停 = 第四轮看数据后加的提示（4 个推荐都"教不了新东西"）一出现就交
// 指标：平均星（/15）、每单示例数（= 教学步数的代理）、信号出现率、信号出现时交卷的单子拿 ≥2 星的比例（信号的"精度"）、
//       信号出现时学生的期望准确率；对照：从未出现信号就挑满的单子拿 ≥2 星的比例。
// 运行：node sim/04-teach-bot-preview.mjs → research/data/04-teach-bot-preview.json
import { RNG, saveData, table, mean } from './lib.mjs';
import { L } from './04-teach-bot-profiles.mjs';
const N = Number(process.env.N || 300);
const r4cue = (b, sel) => sel.length && b.every(c => !c.kills && c.gain <= 0.03);
function teach(lv, rng, { label = false, stop = null, full = false }) {
  const k0 = rng.range(Math.max(2, lv.K - 2), lv.K), k = full ? lv.K : k0, sel = [], shown = []; let cueAt = null;
  while (sel.length < (stop ? lv.K : k)) {
    const b = L.suggestBatch(lv, 'model', sel, -1, { exclude: shown }); b.forEach(c => shown.push(c.id));
    if (stop === 'preview' && L.previewSort(lv, 'model', sel, -1).ready) { cueAt = sel.length; break; }
    if (stop === 'r4' && r4cue(b, sel)) { cueAt = sel.length; break; }
    const kb = b.filter(c => c.kills);
    sel.push(rng.pick(label && kb.length ? kb : b).id);
  }
  if (stop === 'preview' && cueAt == null && L.previewSort(lv, 'model', sel, -1).ready) cueAt = sel.length;
  return { sel, cueAt };
}
const STRATS = {
  '随手·推荐·挑满': { label: false }, '随手·推荐·挑到K个（公平对照）': { label: false, full: true }, '随手·推荐·看预览停': { label: false, stop: 'preview' }, '随手·推荐·看 r4 提示停': { label: false, stop: 'r4' },
  '看标签·推荐·挑满': { label: true }, '看标签·推荐·看预览停': { label: true, stop: 'preview' },
};
const rows = [], data = {};
for (const [name, o] of Object.entries(STRATS)) {
  const stars = [], used = [], cue = [], noCue = [], cueAcc = [];
  for (let i = 0; i < N; i++) {
    const G = L.newGame(6000 + i * 17), rng = RNG.make(777 + i);
    let tot = 0;
    G.levels.forEach(lv => {
      const { sel, cueAt } = teach(lv, rng, o);
      const R = L.studentLearn('model', lv, sel, -1, G.rng), ev = L.evaluate(lv, R.labels, sel.length, false);
      tot += ev.stars; used.push(sel.length);
      if (cueAt != null) { cue.push(ev.stars >= 2 ? 1 : 0); cueAcc.push(L.expectedAccFor('model', lv, sel, -1)); } else noCue.push(ev.stars >= 2 ? 1 : 0);
    });
    stars.push(tot);
  }
  const d = { stars: +mean(stars).toFixed(2), used: +mean(used).toFixed(2), cueRate: o.stop ? +(cue.length / used.length).toFixed(2) : null,
    precision: cue.length ? +mean(cue).toFixed(2) : null, cueExpAcc: cueAcc.length ? +mean(cueAcc).toFixed(3) : null, noCueGood: noCue.length ? +mean(noCue).toFixed(2) : null };
  data[name] = d;
  rows.push({ 画像: name, '平均星/15': d.stars, 每单示例数: d.used, 信号出现率: d.cueRate ?? '–', '信号出现时交→≥2星': d.precision ?? '–', '信号出现时期望准确率': d.cueExpAcc ?? '–', '无信号的单→≥2星': d.noCueGood ?? '–' });
}
// 预览本身的效度：随机示例集下，"6 件样例有把握分对的件数"与学生在 20 件考题上期望准确率的相关
const xs = [], ys = [];
for (let i = 0; i < 400; i++) { const G = L.newGame(9000 + i * 13), rng = RNG.make(55 + i); G.levels.forEach(lv => { const n = rng.range(1, lv.K), sel = rng.shuffle(lv.pool).slice(0, n); xs.push(L.previewSort(lv, 'model', sel, -1).sure); ys.push(L.expectedAccFor('model', lv, sel, -1)); }); }
const mx = mean(xs), my = mean(ys), r = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0) * ys.reduce((s, y) => s + (y - my) ** 2, 0));
const byK = Array.from({ length: 7 }, (_, k) => { const v = ys.filter((_, i) => xs[i] === k); return { 有把握分对: k + '/6', n: v.length, '考题期望准确率': v.length ? +mean(v).toFixed(3) : '–' }; });
console.log(`\n### 新手挑示例 + 「可以交了」信号（学生=机灵，每画像 ${N} 局 × 5 单，同种子配对）\n` + table(rows));
console.log(`\n### 预览效度（随机示例集 ${xs.length} 单）：r(预览有把握分对件数, 考题期望准确率) = ${r.toFixed(2)}\n` + table(byK));
saveData('04-teach-bot-preview.json', { note: '[模拟] 学生=机灵(model)，不用提示卡；同种子配对', N, rows, data, validity: { r: +r.toFixed(3), byK } });

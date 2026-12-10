// research/02-why-no-replay.md 的复现脚本：aha / 胜负 / 局末情绪 / 下局计划 与"想再来"的同人设内相关，aha 发生在哪一步。
// 用法：node tools/analyze-replay.mjs   （读 research/data/playtest/*.json 与 r3/）
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const P = path.join(ROOT, 'research/data/playtest');
const TRIVIAL = ['next', 'reveal', 'run', 'down', 'end'];
const noPlan = sn => /^(不改|不玩|没有|无|不变)[了。！!.，,—\s]*$/.test(sn.trim()) || /不玩了|直接关|卸载|不想再/.test(sn) || sn.trim().length < 4 || (/^不改[——，,。]/.test(sn) && !/但|试|故意|下局|先|换/.test(sn));
function load(f) {
  const d = JSON.parse(fs.readFileSync(path.join(P, f), 'utf8'));
  return d.sessions.flatMap(s => s.games.map(g => {
    const m = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
    return { f: d.proto, p: s.persona, again: +g.interview.again, aha: g.steps.filter(x => x.aha).length,
      ahaDec: g.steps.filter(x => x.aha && !TRIVIAL.includes(x.action)).length, win: g.result.win ? 1 : 0,
      moodLast: m(g.steps.slice(-4).map(x => x.mood).filter(Boolean)), plan: noPlan(String(g.interview.strategyNext || '')) ? 0 : 1 };
  }));
}
const corr = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return +(s / Math.sqrt(sa * sb)).toFixed(2); };
function within(rows, k) { const by = {}; rows.forEach(r => (by[r.p + r.f] = by[r.p + r.f] || []).push(r[k])); return rows.map(r => { const a = by[r.p + r.f]; return r[k] - a.reduce((x, y) => x + y) / a.length; }); }
const R2 = ['02-bazaar', '03-interrogation', '04-teach-bot', '05-undercover', '06-wavelength-duo', '07-lantern-gm', '08-eavesdrop-duo'].map(f => f + '.json');
const all = R2.flatMap(load);
const out = { note: '[试玩者访谈(LLM)] 同人设×原型内去均值后的 Pearson r', r2: {} };
for (const [name, rows] of [['全部', all], ...['06-wavelength-duo', '07-lantern-gm', '04-teach-bot'].map(f => [f, all.filter(r => r.f === f)])]) {
  out.r2[name] = { n: rows.length };
  for (const k of ['aha', 'ahaDec', 'win', 'moodLast', 'plan']) out.r2[name][k] = corr(within(rows, k), within(rows, 'again'));
}
out.ahaWhere = {};
for (const f of ['06-wavelength-duo.json', 'r3/06-wavelength-duo.json', '07-lantern-gm.json', 'r3/07-lantern-gm.json', '04-teach-bot.json', 'r3/04-teach-bot.json', 'r3/06-wavelength-duo-h1.json']) {
  if (!fs.existsSync(path.join(P, f))) continue;
  const rows = load(f); const aha = rows.reduce((a, r) => a + r.aha, 0), dec = rows.reduce((a, r) => a + r.ahaDec, 0);
  out.ahaWhere[f] = { games: rows.length, aha, onDecision: dec, planRate: `${rows.filter(r => r.plan).length}/${rows.length}`, againPlan: +(rows.filter(r => r.plan).reduce((a, r) => a + r.again, 0) / Math.max(1, rows.filter(r => r.plan).length)).toFixed(2), againNoPlan: +(rows.filter(r => !r.plan).reduce((a, r) => a + r.again, 0) / Math.max(1, rows.filter(r => !r.plan).length)).toFixed(2) };
}
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(ROOT, 'research/data/why-no-replay.json'), JSON.stringify(out, null, 1));

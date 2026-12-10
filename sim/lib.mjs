// 模拟统计工具（零依赖）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
export const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const RNG = require(path.join(ROOT, 'prototypes/_shared/rng.js'));

export function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; }
export function sd(a) { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); }
export function pct(a, p) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
export function summary(a) { return { n: a.length, mean: +mean(a).toFixed(3), sd: +sd(a).toFixed(3), min: Math.min(...a), p25: pct(a, .25), p50: pct(a, .5), p75: pct(a, .75), max: Math.max(...a) }; }
export function hist(a, bins) { const h = {}; for (const x of a) { const k = bins ? Math.floor(x / bins) * bins : x; h[k] = (h[k] || 0) + 1; } return h; }
export function counts(a) { const h = {}; for (const x of a) h[x] = (h[x] || 0) + 1; return h; }
/** 香农熵（bit），衡量 AI 行为多样性 */
export function entropy(a) { const c = counts(a), n = a.length; return +Object.values(c).reduce((s, k) => s - (k / n) * Math.log2(k / n), 0).toFixed(3); }
/** 95% 置信区间（二项） */
export function winCI(w, n) { const p = w / n, e = 1.96 * Math.sqrt(p * (1 - p) / n); return [+(p - e).toFixed(3), +(p + e).toFixed(3)]; }
export function saveData(name, obj) {
  const f = path.join(ROOT, 'research/data', name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj, null, 2));
  console.log('saved', path.relative(ROOT, f));
}
/** 打印 markdown 表格 */
export function table(rows, cols) {
  cols = cols || Object.keys(rows[0]);
  const out = ['| ' + cols.join(' | ') + ' |', '|' + cols.map(() => '---').join('|') + '|'];
  for (const r of rows) out.push('| ' + cols.map(c => r[c]).join(' | ') + ' |');
  return out.join('\n');
}

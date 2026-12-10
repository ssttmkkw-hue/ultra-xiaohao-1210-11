#!/usr/bin/env node
// 冒烟测试：
// 1) 静态：每个 prototypes/*/index.html 引用的 script/link 文件存在；所有 .js/.mjs 通过 node --check；
//    禁止 CDN（http(s) 外链脚本/样式）、禁止 type=module（file:// 下会被 CORS 拦）、禁止疑似 API key。
// 2) 逻辑：每个原型的 logic.js 能在 node 中 require，并带 selfTest() 时执行之。
// 3) 浏览器（可选）：若能找到 playwright-core + Chrome，则以 file:// 打开每个页面，
//    检查无 pageerror / console error，并执行页面暴露的 window.__smoke()（如果有）。
//    设置 PW_CORE=/path/to/playwright-core 指定位置；SMOKE_BROWSER=0 跳过。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const P = path.join(ROOT, 'prototypes');
let fails = 0; const results = [];
const fail = (m) => { fails++; console.log('  ✗ ' + m); };
const ok = (m) => console.log('  ✓ ' + m);

function walk(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== 'node_modules') walk(p, out); } else out.push(p); } return out; }

const ONLY = process.env.SMOKE_ONLY ? process.env.SMOKE_ONLY.split(",") : null; // 例：SMOKE_ONLY=06,08 只测这几个
const dirs = fs.readdirSync(P).filter(d => /^\d\d-/.test(d) && (!ONLY || ONLY.some(o => d.startsWith(o)))).sort();
// 全局：语法 + key 扫描
console.log('== 语法检查 & 密钥扫描 ==');
const files = [...walk(P), ...walk(path.join(ROOT, 'sim')), ...walk(path.join(ROOT, 'tools'))];
for (const f of files) {
  if (/\.(m?js)$/.test(f)) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { fail('语法错误 ' + path.relative(ROOT, f) + '\n' + e.stderr); } }
  if (/\.(m?js|html)$/.test(f)) {
    const s = fs.readFileSync(f, 'utf8');
    if (/sk-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|api[_-]?key\s*[:=]\s*['"][A-Za-z0-9]{16,}/i.test(s)) fail('疑似密钥 ' + path.relative(ROOT, f));
  }
}
ok(files.length + ' 个文件已扫描');

for (const d of dirs) {
  console.log('== ' + d + ' ==');
  const dir = path.join(P, d); const html = path.join(dir, 'index.html');
  const r = { proto: d, static: true, logic: null, browser: null };
  if (!fs.existsSync(html)) { fail('缺少 index.html'); r.static = false; results.push(r); continue; }
  const s = fs.readFileSync(html, 'utf8');
  const refs = [...s.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)=["']([^"']+)["']/g)].map(m => m[1]);
  for (const ref of refs) {
    if (/^(https?:)?\/\//.test(ref)) { fail('外链依赖（禁止 CDN）: ' + ref); r.static = false; continue; }
    const p = path.resolve(dir, ref.split(/[?#]/)[0]);
    if (!fs.existsSync(p)) { fail('引用不存在: ' + ref); r.static = false; } else ok('引用存在 ' + ref);
  }
  if (/type=["']module["']/.test(s)) { fail('使用了 type=module，file:// 下无法加载'); r.static = false; }
  if (!/<meta[^>]+viewport/.test(s)) { fail('缺少 viewport meta（手机适配）'); r.static = false; }
  if (!/lang=["']zh/.test(s)) console.log('  ! 建议 <html lang="zh-CN">');
  const logic = path.join(dir, 'logic.js');
  if (fs.existsSync(logic)) {
    try {
      const L = require(logic);
      if (typeof L.selfTest === 'function') { const t = L.selfTest(); ok('logic.selfTest: ' + JSON.stringify(t).slice(0, 120)); }
      else ok('logic.js 可在 node 中加载');
      r.logic = true;
    } catch (e) { fail('logic.js 在 node 中失败: ' + e.message); r.logic = false; }
  } else { fail('缺少 logic.js（逻辑需与 UI 分离）'); r.logic = false; }
  results.push(r);
}

// 浏览器检查
async function browser() {
  if (process.env.SMOKE_BROWSER === '0') return console.log('（跳过浏览器检查）');
  const cands = [process.env.PW_CORE, '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core'].filter(Boolean);
  let pw = null; for (const c of cands) { try { pw = require(c); break; } catch (e) {} }
  if (!pw) { try { pw = require('playwright-core'); } catch (e) {} }
  const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(f => fs.existsSync(f));
  if (!pw || !exe) return console.log('（未找到 playwright-core/Chrome，跳过浏览器检查；静态检查仍有效）');
  console.log('== 浏览器 file:// 检查 (' + exe + ') ==');
  const b = await pw.chromium.launch({ executablePath: exe, args: ['--allow-file-access-from-files'] });
  for (const vp of [{ name: '手机', width: 390, height: 844 }, { name: '电脑', width: 1280, height: 800 }]) {
    for (const d of dirs) {
      const page = await b.newPage({ viewport: { width: vp.width, height: vp.height } });
      const errs = [];
      page.on('pageerror', e => errs.push('pageerror ' + e.message));
      page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
      await page.goto('file://' + path.join(P, d, 'index.html'));
      await page.waitForTimeout(400);
      let smoke = null;
      try { smoke = await page.evaluate(async () => (typeof window.__smoke === 'function' ? await window.__smoke() : 'no __smoke')); } catch (e) { errs.push('__smoke ' + e.message); }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (vp.name === '手机') await page.screenshot({ path: path.join(ROOT, 'research/data/shots', d + '-mobile.png') }).catch(() => {});
      const r = results.find(x => x.proto === d);
      if (errs.length) { fail(`[${vp.name}] ${d}: ${errs.join(' | ').slice(0, 400)}`); r.browser = false; }
      else { ok(`[${vp.name}] ${d}: 无报错; __smoke=${JSON.stringify(smoke).slice(0, 160)}${overflow > 4 ? ' ⚠ 横向溢出' + overflow + 'px' : ''}`); if (r.browser !== false) r.browser = true; }
      if (overflow > 4) console.log('  ! 横向溢出 ' + overflow + 'px');
      await page.close();
    }
  }
  await b.close();
}
fs.mkdirSync(path.join(ROOT, 'research/data/shots'), { recursive: true });
await browser();
fs.writeFileSync(path.join(ROOT, 'research/data/smoke.json'), JSON.stringify({ when: new Date().toISOString(), fails, results }, null, 2));
console.log(fails ? `\n✗ ${fails} 项失败` : '\n✓ 全部通过');
process.exit(fails ? 1 : 0);

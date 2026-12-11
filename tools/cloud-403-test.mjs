// 第六轮（评审要求 4）：云端函数 403（阿里云账号欠费 "Current user is in debt"）时，原型与真人试玩模式会不会卡住——无头浏览器实测，真实请求云端。
//  A. 普通模式 + 打开云端 AI 开关：06 / 07 / 04 各玩一段 → 必须真的发出云端请求、收到失败、自动回退本地、局面继续推进、开关处出现"云端不可用，已自动改用本地 AI"提示。
//  B. 试玩模式（合集页点「开启试玩模式」，且事先把云端开关存成开）：06 / 04 / 07 → 开关被锁成本地、显示"试玩模式：固定本地 AI"、0 个云端请求、每局正常弹问卷。
// 用法：node tools/cloud-403-test.mjs    （需要能访问外网才能复现 A 的真实 403；断网时 A 的失败类型会变成网络错误，回退逻辑相同）
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pw = require(process.env.PW_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const P = f => 'file://' + path.join(ROOT, 'prototypes', f);
const b = await pw.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const problems = [], report = [];
const say = m => { report.push(m); console.log(m); };
async function clickIf(page, sel) { const el = await page.$(sel); if (!el) return false; if (!(await el.isVisible()) || (await el.isDisabled().catch(() => false))) return false; try { await el.click({ timeout: 2000 }); } catch { return false; } await page.waitForTimeout(60); return true; }
// 与 playtest-kit-e2e.mjs 相同的"真人点法"；返回点击次数（推进步数）。stopAtModal：试玩模式下遇到问卷就停
async function play(page, proto, maxIter, stopAtModal) {
  let clicks = 0;
  for (let i = 0; i < maxIter; i++) {
    if (stopAtModal && await page.$('.pt-modal')) return { clicks, modal: true };
    if (await page.$('#again')) { if (!stopAtModal) return { clicks, modal: false, ended: true }; await page.waitForTimeout(500); continue; }
    if (await clickIf(page, '#onboardGo')) { clicks++; continue; }
    if (proto === '06') {
      if (await clickIf(page, '#go')) { clicks++; continue; }
      if (await page.$('#lock')) { await page.$eval('#rg', r => { r.value = String(20 + Math.floor(Math.random() * 60)); r.dispatchEvent(new Event('input')); }); if (await clickIf(page, '#lock')) clicks++; continue; }
      if (await page.$('#send')) { if (await page.$eval('#send', x => x.disabled)) await page.click('.hand button'); if (await clickIf(page, '#send')) clicks++; await page.waitForTimeout(100); continue; }
      if (await clickIf(page, '#rv')) { clicks++; continue; }
      if (await clickIf(page, '#nx')) { clicks++; continue; }
    } else if (proto === '04') {
      if (await page.$('.cand')) { const n = await page.$$eval('.chosen .tile', x => x.length); if (n < 3 && await clickIf(page, '.cand:not([disabled])')) { clicks++; continue; } if (await clickIf(page, '#go')) clicks++; await page.waitForTimeout(150); continue; }
      if (await clickIf(page, '#run')) { clicks++; continue; }
      if (await clickIf(page, '#skip')) { clicks++; continue; }
      if (await clickIf(page, '#next')) { clicks++; continue; }
    } else {
      const end = await page.$('#endModal:not(.hidden)'); if (end) { if (!stopAtModal) return { clicks, modal: false, ended: true }; await page.waitForTimeout(500); continue; }
      const depth = await page.evaluate(() => (document.body.textContent.match(/第 (\d)\/7 层/) || [])[1] || '0');
      if (+depth >= 3 && await clickIf(page, '#btnUp')) { clicks++; continue; }
      if (await clickIf(page, '#btnDown')) { clicks++; continue; }
      if (await clickIf(page, '#cards .card, .card')) { clicks++; await page.waitForTimeout(300); continue; }
    }
    await page.waitForTimeout(150);
  }
  return { clicks, modal: false };
}
const DIR = { '06': '06-wavelength-duo/index.html', '04': '04-teach-bot/index.html', '07': '07-lantern-gm/index.html' };
async function newPage(ctx) {
  const page = await ctx.newPage(); const st = { cloudReq: 0, cloudResp: [], errs: [] };
  page.on('request', r => { if (/fcapp\.run|localhost:8787/.test(r.url())) st.cloudReq++; });
  page.on('response', r => { if (/fcapp\.run/.test(r.url())) st.cloudResp.push(r.status()); });
  page.on('requestfailed', r => { if (/fcapp\.run/.test(r.url())) st.cloudResp.push('failed:' + (r.failure()?.errorText || '')); });
  page.on('pageerror', e => st.errs.push(e.message));
  return { page, st };
}

// ---- A. 普通模式 + 云端开关打开 ----
for (const proto of ['06', '07', '04']) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ux11.ai.settings', JSON.stringify({ mode: 'cloud', model: 'qwen-plus', route: 'direct', timeoutMs: 15000 })); } catch {} });
  const { page, st } = await newPage(ctx);
  await page.goto(P(DIR[proto]));
  const r = await play(page, proto, proto === '04' ? 140 : 90, false);
  await page.waitForTimeout(1500);
  const stat = await page.$eval('.ai-stat', e => e.textContent).catch(() => '(无开关)');
  const cbOn = await page.$eval('.ai-toggle input[data-k=mode]', e => e.checked).catch(() => null);
  const stats = await page.evaluate(() => ({ ...window.AI.stats }));
  say(`A·${proto} 普通模式+云端开：推进点击 ${r.clicks}${r.ended ? '（打完一局）' : ''} · 云端请求 ${st.cloudReq}（响应 ${[...new Set(st.cloudResp)].join(',') || '无'}）· 失败 ${stats.fail} 回退 ${stats.fallbacks} · lastError「${String(stats.lastError).slice(0, 60)}」· 开关提示「${stat}」· 页面报错 ${st.errs.length}`);
  if (r.clicks < 8 && !r.ended) problems.push(`A·${proto}：局面没有推进（${r.clicks} 次点击）`);
  if (proto !== '04' && !st.cloudReq) problems.push(`A·${proto}：没有发出云端请求，测不到回退`);
  if (st.cloudReq && !(stats.fallbacks > 0 && /云端不可用/.test(stat))) problems.push(`A·${proto}：云端失败后没有显示回退提示`);
  if (st.errs.length) problems.push(`A·${proto}：页面报错 ${st.errs.join(' | ').slice(0, 200)}`);
  if (proto === '06') await page.screenshot({ path: path.join(ROOT, 'research/data/shots/r6-cloud403-06.png') }).catch(() => {});
  await ctx.close();
}

// ---- B. 试玩模式（事先把云端开关存成"开"，模拟朋友之前点过开关）----
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('ux11.ai.settings')) localStorage.setItem('ux11.ai.settings', JSON.stringify({ mode: 'cloud', model: 'qwen-plus', route: 'direct', timeoutMs: 15000 })); } catch {} });
  const { page, st } = await newPage(ctx);
  await page.goto(P('index.html'));
  await page.click('#ptToggle');
  for (const proto of ['06', '04', '07']) {
    await page.goto(P(DIR[proto]));
    const stat = await page.$eval('.ai-stat', e => e.textContent).catch(() => '(无开关)');
    const dis = await page.$eval('.ai-toggle input[data-k=mode]', e => e.disabled && !e.checked).catch(() => null);
    const before = st.cloudReq;
    const r = await play(page, proto, 260, true);
    say(`B·${proto} 试玩模式：开关提示「${stat}」· 云端开关已锁成关 ${dis} · 推进点击 ${r.clicks} · 弹出问卷 ${r.modal} · 云端请求 ${st.cloudReq - before}`);
    if (!/试玩模式：固定本地 AI/.test(stat) || dis !== true) problems.push(`B·${proto}：试玩模式没有锁定本地 AI`);
    if (st.cloudReq - before) problems.push(`B·${proto}：试玩模式下发出了云端请求`);
    if (!r.modal) problems.push(`B·${proto}：一局没打完/没弹问卷`);
    if (r.modal) { await page.click('.pt-scale[data-n=fun] button[data-v="3"]'); await page.click('.pt-scale[data-n=again] button[data-v="3"]'); await page.click('.pt-modal [data-a=ok]'); }
  }
  if (st.errs.length) problems.push(`B：页面报错 ${st.errs.join(' | ').slice(0, 200)}`);
  await page.screenshot({ path: path.join(ROOT, 'research/data/shots/r6-playtest-locked-07.png') }).catch(() => {});
  await ctx.close();
}
await b.close();
say(problems.length ? `✗ ${problems.length} 个问题：\n- ` + problems.join('\n- ') : '✓ 全部通过：云端 403 时自动回退本地并有提示；试玩模式固定本地 AI、0 个云端请求、每局正常弹问卷');
process.exit(problems.length ? 1 : 0);

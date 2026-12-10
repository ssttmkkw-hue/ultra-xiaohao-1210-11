// 真人试玩包 · 完整走查（第四轮，评审 E）：像真人一样点按钮，不调用 __smoke。
// 两位"朋友"（全新浏览器上下文 = 各自的 localStorage、各自的匿名 id；一个手机视口一个电脑视口）：
//   合集页点「开启试玩模式」→ 点进 06 玩 2 局 → 回合集页点进 04 玩 1 局 → 07 玩 1 局 →（第一位再玩 08 教程关 + 1 个正式局）
//   每局结束答问卷 → 回合集页「生成要发回的文字」→「复制」→ 把文字夹在聊天记录里存成文件 → 跑 tools/aggregate-human.mjs 汇总。
// 检查：每局都弹问卷、导出 JSON 格式正确、无个人信息、0 个网络请求、无页面报错、aggregate 输出人数/局数正确。
// 用法：node tools/playtest-kit-e2e.mjs [--keep 输出目录]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pw = require(process.env.PW_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const args = process.argv.slice(2); const ki = args.indexOf('--keep');
const OUTDIR = ki >= 0 ? args[ki + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'ux11-human-'));
fs.mkdirSync(OUTDIR, { recursive: true });
const P = f => 'file://' + path.join(ROOT, 'prototypes', f);
const b = await pw.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const log = [], problems = [];
const say = m => { log.push(m); console.log(m); };

async function clickIf(page, sel) { const el = await page.$(sel); if (!el) return false; if (!(await el.isVisible()) || (await el.isDisabled().catch(() => false))) return false; try { await el.click({ timeout: 2000 }); } catch (e) { return false; } await page.waitForTimeout(60); return true; }
async function survey(page, fun, again, words) {
  await page.waitForSelector('.pt-modal', { timeout: 5000 });
  await page.click(`.pt-scale[data-n=fun] button[data-v="${fun}"]`);
  await page.click(`.pt-scale[data-n=again] button[data-v="${again}"]`);
  await page.fill('[data-t=boring]', words[0]); await page.fill('[data-t=confusing]', words[1]); await page.fill('[data-t=oneLine]', words[2]);
  await page.click('.pt-modal [data-a=ok]');
  await page.waitForTimeout(150);
  if (await page.$('.pt-modal')) problems.push('问卷提交后没有关闭');
}
// ---- 每个原型的"真人点法" ----
async function play06(page) {
  for (let i = 0; i < 200; i++) {
    if (await page.$('.pt-modal')) return true;
    if (await page.$('#again')) { await page.waitForTimeout(800); continue; }
    if (await clickIf(page, '#go')) continue;
    if (await page.$('#lock')) { await page.$eval('#rg', (r) => { r.value = String(20 + Math.floor(Math.random() * 60)); r.dispatchEvent(new Event('input')); }); await clickIf(page, '#lock'); continue; }
    if (await page.$('#send')) { if (await page.$eval('#send', b => b.disabled)) await page.click('.hand button'); await clickIf(page, '#send'); await page.waitForTimeout(100); continue; }
    if (await clickIf(page, '#rv')) continue;
    if (await clickIf(page, '#nx')) continue;
    await page.waitForTimeout(100);
  }
  return false;
}
async function play04(page) {
  for (let i = 0; i < 200; i++) {
    if (await page.$('.pt-modal')) return true;
    if (await page.$('#again')) { await page.waitForTimeout(800); continue; }
    if (await clickIf(page, '#onboardGo')) continue;
    if (await page.$('.cand')) { const n = await page.$$eval('.chosen .tile', x => x.length); if (n < 3 && await clickIf(page, '.cand:not([disabled])')) continue; await clickIf(page, '#go'); await page.waitForTimeout(150); continue; }
    if (await clickIf(page, '#run')) continue;
    if (await clickIf(page, '#skip')) continue;
    if (await clickIf(page, '#next')) continue;
    await page.waitForTimeout(100);
  }
  return false;
}
async function play07(page) {
  for (let i = 0; i < 200; i++) {
    if (await page.$('.pt-modal')) return true;
    if (await clickIf(page, '#onboardGo')) continue;
    const end = await page.$('#endModal:not(.hidden)'); if (end) { await page.waitForTimeout(800); continue; }
    const depth = await page.evaluate(() => (document.body.textContent.match(/第 (\d)\/7 层/) || [])[1] || '0');
    if (+depth >= 3 && await clickIf(page, '#btnUp')) continue;
    if (await clickIf(page, '#btnDown')) continue;
    if (await clickIf(page, '#cards .card, .card')) { await page.waitForTimeout(150); continue; }
    await page.waitForTimeout(100);
  }
  return false;
}
async function play08(page, tutorial) {
  for (let i = 0; i < 260; i++) {
    if (await page.$('.pt-modal')) return true;
    if (await page.$('#again') || await page.$('#real')) { await page.waitForTimeout(800); continue; }
    if (tutorial ? await clickIf(page, '#tut') : await clickIf(page, '#go')) continue;
    if (await page.$('#lock')) { await clickIf(page, '#lock'); continue; }
    if (await page.$('#send')) { if (await page.$eval('#send', b => b.disabled)) await page.click('.hand button'); await clickIf(page, '#send'); await page.waitForTimeout(100); continue; }
    if (await clickIf(page, '#rv')) continue;
    if (await clickIf(page, '#nx')) continue;
    await page.waitForTimeout(100);
  }
  return false;
}

async function friend(no, viewport, plan) {
  const ctx = await b.newContext({ viewport });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage();
  const errs = []; let net = 0;
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith('file:')) net++; });
  await page.goto(P('index.html'));
  await page.click('#ptToggle');
  if (!(await page.textContent('#ptBody')).includes('06 → 04 → 07')) problems.push(`朋友${no}：开启后没看到试玩说明`);
  let games = 0;
  for (const [proto, n, fn] of plan) {
    await page.goto(P('index.html'));
    await page.click(`a[href^="${proto}"]`);
    await page.waitForLoadState('load'); await page.waitForTimeout(300);
    if (!(await page.$('.pt-badge'))) problems.push(`朋友${no}：${proto} 页面没有试玩模式角标`);
    for (let g = 0; g < n; g++) {
      if (g > 0) { if (!(await clickIf(page, '#real')) && !(await clickIf(page, '#again'))) await clickIf(page, '#btnAgain'); await page.waitForTimeout(200); }
      const ok = await fn(page, g);
      if (!ok) { problems.push(`朋友${no}：${proto} 第 ${g + 1} 局没有弹出问卷`); continue; }
      await survey(page, 2 + ((no + g + games) % 4), 1 + ((no * 3 + g) % 5), [`${proto}无聊点${g}`, g % 2 ? '' : `${proto}困惑点`, `朋友${no}对${proto}的一句话`]);
      games++;
      say(`  朋友${no}（${viewport.width}px）${proto} 第 ${g + 1} 局 → 问卷已交`);
    }
  }
  await page.goto(P('index.html'));
  const st = await page.$$eval('.pt-st', els => els.map(e => e.textContent.trim()).filter(Boolean));
  await page.click('#ptExport');
  const txt = await page.inputValue('#ptOut');
  await page.click('#ptCopy'); await page.waitForTimeout(200);
  const msg = await page.textContent('#ptMsg');
  let clip = null; try { clip = await page.evaluate(() => navigator.clipboard.readText()); } catch (e) { clip = null; }
  const j = JSON.parse(txt);
  if (j.kit !== 'ux11-playtest-v1') problems.push(`朋友${no}：kit 版本不对`);
  if (j.games.length !== games) problems.push(`朋友${no}：导出 ${j.games.length} 局，实际玩了 ${games} 局`);
  if (j.games.some(g => !g.q || typeof g.sec !== 'number' || typeof g.steps !== 'number' || g.steps < 1)) problems.push(`朋友${no}：有局缺问卷/时长/步数`);
  if (/@|\d{11}|userAgent|Mozilla|"ip"|Chrome\//i.test(txt)) problems.push(`朋友${no}：导出里疑似有个人/设备信息`);
  if (!/已复制/.test(msg || '')) problems.push(`朋友${no}：复制按钮没有反馈`);
  if (net) problems.push(`朋友${no}：有 ${net} 个网络请求`);
  if (errs.length) problems.push(`朋友${no}：页面报错 ${errs.slice(0, 3).join(' | ')}`);
  say(`  朋友${no}：合集页显示 ${st.join(' ')}；导出 ${txt.length} 字，${j.games.length} 局，设备 ${j.device}；复制：${msg}${clip != null ? `（剪贴板 ${clip === txt ? '一致' : '不一致'}）` : ''}；网络请求 ${net}；报错 ${errs.length}`);
  // 朋友发回来的样子：夹在聊天里
  fs.writeFileSync(path.join(OUTDIR, `friend${no}.txt`), `玩完啦～\n${txt}\n就这些，06 挺好玩的`);
  await ctx.close();
  return { no, games, json: j };
}

say('== 试玩包完整走查 ==');
const f1 = await friend(1, { width: 390, height: 844 }, [['06', 2, play06], ['04', 1, play04], ['07', 1, play07], ['08', 2, (p, g) => play08(p, g === 0)]]);
const f2 = await friend(2, { width: 1280, height: 800 }, [['06', 2, play06], ['04', 1, play04], ['07', 1, play07]]);
await b.close();
// 同一个人发了两次（重复粘贴）→ aggregate 应去重
fs.writeFileSync(path.join(OUTDIR, 'friend1-again.txt'), fs.readFileSync(path.join(OUTDIR, 'friend1.txt'), 'utf8'));
const md = path.join(OUTDIR, 'results.md');
const out = execFileSync(process.execPath, [path.join(ROOT, 'tools/aggregate-human.mjs'), OUTDIR, '--out', md], { encoding: 'utf8' });
const res = fs.readFileSync(md, 'utf8');
if (!res.includes('[真人试玩 n=2 人]')) problems.push('aggregate：人数不是 2（去重失败？）');
for (const [name, n] of [['06 默契频道', 4], ['04 教它分拣', 2], ['07 一盏灯下', 2]]) {
  const row = res.split('\n').find(l => l.startsWith('| ' + name));
  if (!row || row.split('|')[2].trim() !== '2' || row.split('|')[3].trim() !== String(n)) problems.push(`aggregate：${name} 行不对：${row}`);
}
if (!res.includes('朋友2对07的一句话')) problems.push('aggregate：原话没汇总进来');
say(res.split('\n').filter(l => l.startsWith('|')).slice(0, 7).join('\n'));
say(problems.length ? '✗ 问题：\n- ' + problems.join('\n- ') : `✓ 全部通过（输出目录 ${OUTDIR}）`);
process.exit(problems.length ? 1 : 0);

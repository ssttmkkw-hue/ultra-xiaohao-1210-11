// 拟真试玩者跑测：云端 LLM（默认 qwen-plus；评审要求 qwen4-max，但 2026-12-11 跑测时 qwen4-max 持续返回 503，见 research/playtest-interviews.md）扮演不同人设，在原型的"文字化 UI 状态接口"（sim/adapters/*.mjs）上真的玩，
// 每步输出内心独白/选择/情绪，每局后接受访谈。输出 research/data/playtest/<proto>.json。
// ⚠ 这是 LLM 扮演的试玩者，不是真人数据。报告里一律标注证据等级「试玩者访谈(LLM)」。
//
// 用法：node tools/playtest/run.mjs <adapter名> [--conds model,rule,cloud] [--personas newbie,impatient,...] [--games 2]
//        [--seed 100] [--conc 5] [--tester qwen-plus] [--aimodel qwen-plus] [--out 文件名] [--maxSteps 60]
import fs from 'node:fs';
import path from 'node:path';
import { PERSONAS as OLD_PERSONAS, PERSONA_KEYS, NEW_PERSONAS, NEW_PERSONA_KEYS } from './personas.mjs';
const PERSONAS = { ...OLD_PERSONAS, ...NEW_PERSONAS };
import { cloudChat } from '../cloud.mjs';
import { claudezChat, stats as czStats } from '../claudez.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const name = args[0];
if (!name) { console.error('需要 adapter 名，如 06-wavelength-duo'); process.exit(1); }
const A = await import(path.join(ROOT, 'sim/adapters', name + '.mjs'));
const conds = opt('conds', A.meta.defaultCondition || 'default').split(',');
// 第五轮：--personas new = 7 个新人设；all = 旧 5 + 新 7
const personas = opt('personas', PERSONA_KEYS.join(',')).replace(/^new$/, NEW_PERSONA_KEYS.join(',')).replace(/^all$/, PERSONA_KEYS.concat(NEW_PERSONA_KEYS).join(',')).split(',');
const GAMES = +opt('games', 2), SEED = +opt('seed', 100), CONC = +opt('conc', 5), MAXSTEPS = +opt('maxSteps', 60);
// 第六轮：--backend claudez = 试玩者由 Claude 扮演（claudez -p，--tester opus|sonnet）。云端函数因阿里云账号欠费 403 时的唯一通道。
// ⚠ 另一个模型家族：结果标注 [试玩者访谈(Claude)]，写到 r6/，不与 qwen-plus 历史数据合并比较。此时输出 JSON 严格校验（字段类型、取值范围）。
const BACKEND = opt('backend', 'cloud');
const TESTER = BACKEND === 'claudez' ? 'claudez:' + opt('tester', 'sonnet') : opt('tester', 'qwen-plus'), AIMODEL = opt('aimodel', 'qwen-plus');
const STRICT = BACKEND === 'claudez';
const rawChat = (messages, o = {}) => (BACKEND === 'claudez' && o.model === TESTER) ? claudezChat(messages, { model: TESTER.slice(8), timeoutMs: 120000 }) : cloudChat(messages, o);
const OUT = opt('out', name + '.json');
// 第四轮：--hist all = 每局开局时把之前所有局的结果和自己的一句话都告诉试玩者（默认只给上一局的想法）。连玩 5~6 局时用来检验"会不会厌倦"
const HIST = opt('hist', 'last');
const EXTRA = opt('extra', '');

export async function chat(messages, o = {}) {
  for (let k = 0; k < 4; k++) {
    const r = await rawChat(messages, { timeoutMs: 40000, ...o });
    if (r.ok) return r;
    await new Promise(res => setTimeout(res, 1500 * (k + 1)));
    if (k === 3) return r;
  }
}
// 试玩者调用：网络/配额失败时长时间退避重试，仍失败就让整个 session 失败（绝不用随机动作冒充试玩者）
async function testerChat(messages, o) {
  for (let k = 0; k < 6; k++) {
    const r = await chat(messages, o);
    if (r.ok) return r;
    console.error(`[tester] ${o.model} 失败 ${r.error}，${20 * (k + 1)}s 后重试`);
    await new Promise(res => setTimeout(res, 20000 * (k + 1)));
  }
  throw new Error('tester 云端持续失败');
}
function parseJSON(s) {
  if (typeof s !== 'string') return null;
  s = s.replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}
const int15 = x => Number.isInteger(+x) && +x >= 1 && +x <= 5 && String(x).trim() !== '';
const isStr = x => typeof x === 'string';
const validStep = (j, acts) => !!j && acts.some(a => a.id === j.action) && (!STRICT || (isStr(j.inner) && int15(j.mood) && typeof j.aha === 'boolean' && typeof j.surprised === 'boolean' && typeof j.bored === 'boolean' && (j.free == null || isStr(j.free)) && (j.confused == null || isStr(j.confused))));
const validIv = j => !!j && (!STRICT || (int15(j.fun) && int15(j.again) && typeof j.wantNext === 'boolean' && isStr(j.oneLine)));
const validEx = j => !!j && (!STRICT || (int15(j.confidence) && isStr(j.attrib)));
const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
// AI 侧云端调用（供 adapter 在 cloud 条件下使用），统计调用与回退
const aiStats = { calls: 0, ok: 0, ms: 0 };
async function aiCloud(messages, o = {}) {
  aiStats.calls++;
  const r = await chat(messages, { model: AIMODEL, ...o });
  if (r.ok) { aiStats.ok++; aiStats.ms += r.ms; }
  return r;
}

function sysPrompt(P) {
  return `你在参与一个网页小游戏的试玩。请完全进入下面这个人设，像这个真人一样玩，而不是像 AI 一样追求最优：
${P.desc}
你只能看到界面上的文字。每一步只输出一个 JSON 对象，不要输出其他文字：
{"inner":"此刻的内心独白（≤40字，口语，按人设）","action":"你要点的操作id","free":"如果该操作需要你自己输入文字，写在这里，否则空字符串","mood":1到5的整数(此刻还想继续玩的程度),"aha":true/false(刚才是否有"原来如此/恍然大悟"的瞬间),"surprised":true/false(AI刚才是否做了你没料到但说得通的事),"bored":true/false(此刻是否觉得无聊/拖沓),"confused":"此刻困惑的地方，没有就空字符串"}`;
}

async function playOne({ P, cond, seed, carry, gameNo, prevNotes }) {
  const s = await A.createSession({ seed, condition: cond, carry, cloud: aiCloud, gameNo });
  const steps = [];
  const log = []; // 最近的屏幕/行动，用作短期记忆
  let fb = '', firstDecisionChars = null, trivialBefore = 0, charsSoFar = A.meta.rules.length;
  const sys = sysPrompt(P);
  const intro = `【游戏】${A.meta.title}\n【玩法说明（页面顶部，可折叠）】\n${A.meta.rules}` + (prevNotes ? `\n\n【你上一局结束后的想法】${prevNotes}` : '') + `\n\n这是你的第 ${gameNo} 局。`;
  let invalidStreak = 0, invalidTotal = 0;
  while (!s.over && steps.length < MAXSTEPS) {
    const v = await s.view();
    const acts = v.actions || [];
    const screen = (fb ? `【上一步的结果】${fb}\n\n` : '') + `【当前界面】\n${v.text}\n\n【可点的操作】\n` + acts.map(a => `[${a.id}] ${a.label}`).join('\n') + (v.free ? `\n（${v.free}）` : '');
    if (firstDecisionChars == null) {
      charsSoFar += screen.length;
      if (!v.trivial) firstDecisionChars = charsSoFar; else trivialBefore++;
    }
    const mem = log.slice(-5).map(x => `· ${x}`).join('\n');
    const messages = [{ role: 'system', content: sys }, { role: 'user', content: intro + (mem ? `\n\n【你最近的操作记录】\n${mem}` : '') + `\n\n${screen}\n\n请输出 JSON。` }];
    let j = null, raw = '', tries = 0, ms = 0;
    while (tries < 2) {
      const r = await testerChat(messages, { model: TESTER, temperature: 0.8, max_tokens: 220 });
      ms += r.ms || 0; raw = r.text || r.error || '';
      j = parseJSON(r.text);
      const ok = validStep(j, acts);
      if (ok) break;
      const idOk = j && acts.some(a => a.id === j.action);
      messages.push({ role: 'assistant', content: raw }, { role: 'user', content: idOk ? `JSON 字段不合规（mood 必须是 1~5 的整数，aha/surprised/bored 必须是 true/false）。重新输出 JSON。` : `操作id无效。只能从这些里选：${acts.map(a => a.id).join(', ')}。重新输出 JSON。` });
      tries++; j = ok ? j : null;
    }
    let invalid = false;
    if (!validStep(j, acts)) {
      invalid = true; invalidTotal++; invalidStreak++;
      j = { inner: '(无效输出，系统代选)', action: acts[Math.floor(Math.random() * acts.length)].id, free: '', mood: 3 };
    } else invalidStreak = 0;
    const act = acts.find(a => a.id === j.action);
    const res = await s.act({ id: j.action, free: String(j.free || '').slice(0, 60) });
    fb = res?.text || '';
    steps.push({ i: steps.length, screen: cut(v.text, 600), action: j.action, label: act?.label, free: j.free || '', inner: j.inner, mood: +j.mood || null,
      aha: !!j.aha, surprised: !!j.surprised, bored: !!j.bored, confused: j.confused || '', invalid, feedback: cut(fb, 400), ms });
    log.push(`${cut(act?.label, 30)}${j.free ? '「' + cut(j.free, 20) + '」' : ''} → ${cut(fb, 80)}`);
  }
  const result = s.result();
  // 局后访谈
  const inner = steps.map(x => x.inner).filter(Boolean).slice(-12).join(' / ');
  const iq = [{ role: 'system', content: `${P.desc}\n你刚试玩完一个网页小游戏，现在接受试玩访谈。请按你的人设如实回答，不要客套，觉得无聊就直说。只输出 JSON。` },
    { role: 'user', content: `游戏：${A.meta.title}（第 ${gameNo} 局）\n结果：${result.text}\n你这局的内心独白（节选）：${inner}\n最后几步：\n${log.slice(-4).join('\n')}\n\n请输出 JSON：{"fun":1-5的整数(好玩程度),"again":1-5的整数(还想再来一局的程度),"wantNext":true/false,"boring":"最无聊/拖沓的地方","confusing":"最困惑的地方","aha":"印象最深的瞬间(没有就空)","ai":"你觉得游戏里的AI怎么样(一句话)","strategyNext":"如果再玩一局，你打算怎么改玩法(不改就说不改)","changedStrategy":"${gameNo > 1 ? '和上一局比你改了玩法吗？改了什么' : ''}","oneLine":"一句话评价"}` }];
  let interview = null, ir = null;
  for (let k = 0; k < 3 && !interview; k++) { ir = await testerChat(iq, { model: TESTER, temperature: 0.7, max_tokens: 500 }); interview = parseJSON(ir.text); if (!validIv(interview)) interview = null; }
  interview = interview || { raw: cut(ir.text || ir.error, 300) };
  // 第五轮：--extra conf = 主访谈之后另开一次补充提问（主访谈题目逐字不变，保证可比）。用于 07 的"线索只影响自信感"假设
  let extra = null;
  if (EXTRA === 'conf') {
    const eq = [{ role: 'system', content: `${P.desc}\n你刚试玩完一个网页小游戏，正在接受试玩访谈的补充提问。按你的人设如实回答。只输出 JSON。` },
      { role: 'user', content: `游戏：${A.meta.title}（第 ${gameNo} 局）\n结果：${result.text}\n你这局的内心独白（节选）：${inner}\n\n请输出 JSON：{"confidence":1-5的整数(这局你选办法的时候，平均有多大把握它会管用),"attrib":"这局的结果主要取决于什么：只能从 运气/我自己的判断/游戏给的提示/说不清 里选一个","readClue":"这局里有没有哪句描述让你一下子知道这层怕什么？有就原样写出那句话，没有就写空字符串","why":"为什么这样选(一句话)"}` }];
    for (let k = 0; k < 3 && !extra; k++) { const er = await testerChat(eq, { model: TESTER, temperature: 0.7, max_tokens: 300 }); extra = parseJSON(er.text); if (!validEx(extra)) extra = null; }
  }
  return { gameNo, seed, steps, result, interview, extra, invalidTotal, firstDecisionSec: firstDecisionChars == null ? null : Math.round(firstDecisionChars / 8 + 2 * trivialBefore + 3), carry: s.carry ? s.carry() : null };
}

async function session(pk, cond, idx) {
  const P = PERSONAS[pk];
  const games = [];
  let carry = null, notes = ''; const past = [];
  for (let g = 1; g <= GAMES; g++) {
    const seed = SEED + idx * 101 + g * 7;
    const t0 = Date.now();
    const r = await playOne({ P, cond, seed, carry, gameNo: g, prevNotes: notes });
    carry = r.carry; delete r.carry;
    notes = [r.interview.strategyNext, r.interview.oneLine].filter(Boolean).join('；');
    if (HIST === 'all') { past.push(`第${g}局：${cut(r.result.text, 40)}；好玩${r.interview.fun}/想再来${r.interview.again}；你说：${cut(r.interview.oneLine, 40)}`); notes = `你已经连续玩了 ${g} 局。\n` + past.join('\n') + `\n上一局后你打算：${cut(r.interview.strategyNext, 60)}`; }
    r.wallSec = Math.round((Date.now() - t0) / 1000);
    games.push(r);
    console.log(`[${name}] ${cond} ${P.short} 第${g}局 步数${r.steps.length} ${r.result.text.slice(0, 50)} | fun ${r.interview.fun} again ${r.interview.again} | ${cut(r.interview.oneLine, 50)}`);
  }
  return { persona: pk, personaName: P.name, cond, games };
}

// 断点续跑：每完成一个 session 追加写入 .partial 文件；重跑同样命令会跳过已完成的 (人设,条件)
const PARTIAL = path.join(ROOT, 'research/data/playtest', '.partial-' + OUT.replace(/\//g, '_') + 'l'); // OUT 可带子目录（第三轮写到 r3/）
fs.mkdirSync(path.dirname(PARTIAL), { recursive: true });
const done = fs.existsSync(PARTIAL) ? fs.readFileSync(PARTIAL, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(s => !s.error && s.tester === TESTER) : [];
const jobs = [];
conds.forEach((c, ci) => personas.forEach((p, pi) => { if (!done.some(s => s.persona === p && s.cond === c)) jobs.push([p, c, ci * 10 + pi]); }));
const out = [...done]; let next = 0;
if (done.length) console.log(`续跑：已完成 ${done.length} 个 session，剩 ${jobs.length}`);
async function worker() { while (next < jobs.length) { const j = jobs[next++]; try { const r = await session(...j); r.tester = TESTER; out.push(r); fs.appendFileSync(PARTIAL, JSON.stringify(r) + '\n'); } catch (e) { console.error('session 失败', j, String(e.message || e)); } } }
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(CONC, jobs.length) }, worker));

// 汇总
const avg = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null;
function agg(list) {
  const gs = list.flatMap(s => s.games || []);
  const st = gs.flatMap(g => g.steps);
  const g1 = gs.filter(g => g.gameNo === 1), g2 = gs.filter(g => g.gameNo === 2);
  return {
    sessions: list.length, games: gs.length, steps: st.length,
    stepsPerGame: avg(gs.map(g => g.steps.length)),
    fun: avg(gs.map(g => +g.interview.fun).filter(x => x)), again: avg(gs.map(g => +g.interview.again).filter(x => x)),
    funG1: avg(g1.map(g => +g.interview.fun).filter(x => x)), funG2: avg(g2.map(g => +g.interview.fun).filter(x => x)),
    wantNextAfterG2: g2.length ? `${g2.filter(g => g.interview.wantNext === true).length}/${g2.length}` : null,
    wantNextAfterG1: `${g1.filter(g => g.interview.wantNext === true).length}/${g1.length}`,
    ahaPerGame: avg(gs.map(g => g.steps.filter(x => x.aha).length)),
    surprisedPerGame: avg(gs.map(g => g.steps.filter(x => x.surprised).length)),
    boredRate: avg([st.filter(x => x.bored).length / Math.max(1, st.length)]),
    confusedRate: avg([st.filter(x => x.confused).length / Math.max(1, st.length)]),
    moodMean: avg(st.map(x => x.mood).filter(x => x)),
    moodLastQuarter: avg(gs.flatMap(g => g.steps.slice(Math.floor(g.steps.length * 0.75)).map(x => x.mood)).filter(x => x)),
    invalidRate: avg([gs.reduce((s, g) => s + g.invalidTotal, 0) / Math.max(1, st.length)]),
    firstDecisionSec: avg(g1.map(g => g.firstDecisionSec).filter(x => x != null)),
    winRate: avg(gs.map(g => g.result.win ? 1 : 0)),
    score: avg(gs.map(g => g.result.score).filter(x => typeof x === 'number')),
    freeUse: avg(gs.map(g => g.steps.filter(x => x.free).length)),
    curve: Array.from({ length: GAMES }, (_, k) => { const gk = gs.filter(g => g.gameNo === k + 1); return gk.length ? { g: k + 1, n: gk.length, fun: avg(gk.map(g => +g.interview.fun).filter(x => x)), again: avg(gk.map(g => +g.interview.again).filter(x => x)), wantNext: `${gk.filter(g => g.interview.wantNext === true).length}/${gk.length}`, bored: avg([gk.flatMap(g => g.steps).filter(x => x.bored).length / Math.max(1, gk.flatMap(g => g.steps).length)]), win: avg(gk.map(g => g.result.win ? 1 : 0)) } : null; }).filter(Boolean),
  };
}
const byCond = {}; for (const c of conds) byCond[c] = agg(out.filter(s => s.cond === c));
const byPersona = {}; for (const p of personas) byPersona[p] = agg(out.filter(s => s.persona === p));
const res = { backend: BACKEND, evidence: STRICT ? '[试玩者访谈(Claude)]' : '[试玩者访谈(LLM)]', claudez: STRICT ? { ...czStats, meanMs: czStats.ok ? Math.round(czStats.ms / czStats.ok) : null } : undefined, hist: HIST, proto: name, when: new Date().toISOString(), tester: TESTER, aiModel: AIMODEL, note: 'LLM 扮演的试玩者，不是真人数据', conds, personas, games: GAMES,
  wallMin: +((Date.now() - t0) / 60000).toFixed(1), aiCloud: { ...aiStats, meanMs: aiStats.ok ? Math.round(aiStats.ms / aiStats.ok) : null }, byCond, byPersona, sessions: out };
const f = path.join(ROOT, 'research/data/playtest', OUT);
fs.mkdirSync(path.dirname(f), { recursive: true });
fs.writeFileSync(f, JSON.stringify(res, null, 1));
console.log('\n按条件：'); console.table(byCond); console.log('按人设：'); console.table(byPersona);
console.log('saved', path.relative(ROOT, f));

// 05-undercover 云端实测（第二轮）：统一语义层 —— 云端描述必须带本地标签；讨论的指认由本地决定、LLM 只写台词。
// 对比"本地 AI 识别卧底的准确率"：本地 vs 云端（标签层）vs 云端文本按第一轮的字面匹配（反事实）。
// 用法：node sim/05-undercover-cloud.mjs [games=10]     CLOUD_DRY=1 时用假云端（不花调用次数，只测管线）
// 并发 ≤2；每次调用失败重试 1 次，仍失败回退本地。
import { require, saveData, mean, winCI, RNG } from './lib.mjs';
import { cloudChat } from '../tools/cloud.mjs';
import { PROFILES } from './05-undercover.mjs';
const L = require('../prototypes/05-undercover/logic.js');
const GAMES = +(process.argv[2] || 10), DRY = !!process.env.CLOUD_DRY, MODEL = process.env.MODEL || 'qwen-plus';
const TALK_GAMES = Math.ceil(GAMES * 0.6); // 前 60% 的局里，第 1 轮 AI 讨论也走云端（测泄词）
let callCount = 0;
const calls = [];

async function cloud(messages, opt) {
  if (DRY) { callCount++; return fakeCloud(messages); }
  for (let k = 0; k < 2; k++) {
    callCount++;
    const r = await cloudChat(messages, { model: MODEL, timeoutMs: 20000, ...opt });
    if (r.ok) return r;
    await new Promise(res => setTimeout(res, 1500));
    if (k === 1) return r;
  }
}
function fakeCloud(messages) {
  const u = messages[1].content;
  if (u.includes('"tag"')) { const m = u.match(/\n(k\d+)：([^\n]+)/); return { ok: true, ms: 1, text: JSON.stringify({ tag: m[1], desc: m[2].replace(/^附和.*?「|」$/g, '').slice(0, 10) + '呀', think: 'dry' }) }; }
  return { ok: true, ms: 1, text: '{"line":"我觉得有点怪","think":"dry"}' };
}

// ── 第一轮的字面匹配（反事实）：只按"目标特征的覆盖率"匹配词库，≥0.45 算匹配，否则当"自由描述" ──
const STOP = '的了是很有在一个着会能要也都和我你它就吧呢啊嘛这那人东西';
function grams(s) { s = String(s).replace(/[\s\p{P}\p{S}]/gu, ''); const ch = Array.from(s), bi = []; for (let i = 0; i < ch.length - 1; i++) bi.push(ch[i] + ch[i + 1]); return { ch: ch.filter(c => !STOP.includes(c)), bi }; }
function simR1(input, target) { const a = grams(input), b = grams(target); if (!b.bi.length && !b.ch.length) return 0; const bh = b.bi.filter(x => a.bi.includes(x)).length, ch = b.ch.filter(x => a.ch.includes(x)).length; return 0.65 * (b.bi.length ? bh / b.bi.length : 0) + 0.35 * (b.ch.length ? ch / b.ch.length : 0); }
function r1Side(st, text) {
  let best = null, bs = 0; for (const a of L.pairAttrs(st.pair)) { const s = simR1(text, a.t); if (s > bs) { bs = s; best = a; } }
  if (best && bs >= 0.45) return { side: best.side, c: best.c };
  for (const v of L.VAGUE) if (simR1(text, v) >= 0.6) return { side: 'V', c: 0 };
  return { side: 'X', c: 0 };
}
// ── 第一轮的描述 prompt / 解析（原样搬运自第一轮 logic.js，用于"第一轮管线"对照组：自由文本 → 字面匹配词库，匹配不上当"自由描述"）──
function r1Hist(st) {
  const lines = [];
  st.rounds.forEach(r => {
    lines.push('第' + r.n + '轮描述：' + r.descs.map(d => st.players[d.pid].name + '「' + d.text + '」').join('；'));
    if (r.talks.length) lines.push('第' + r.n + '轮讨论：' + r.talks.map(t => st.players[t.pid].name + (t.suspect != null ? '怀疑' + st.players[t.suspect].name : '没表态')).join('；'));
    if (r.eliminated != null) lines.push('第' + r.n + '轮出局：' + st.players[r.eliminated].name + '（不是卧底）'); else if (r.tie) lines.push('第' + r.n + '轮平票，无人出局');
  });
  return lines.join('\n') || '（你是第一个发言的）';
}
function r1DescribePrompt(st, pid) {
  const me = st.players[pid], ps = me.persona, names = L.alive(st).map(p => p.name).join('、');
  const sys = '你在玩中文桌游「谁是卧底」，扮演玩家「' + me.name + '」，性格：' + ps.tag + '，说话风格：' + ps.style + '。\n' +
    '规则：5 人中 4 个平民拿同一个词，1 个卧底拿一个相近但不同的词。每轮每人用一句话描述自己的词，然后讨论、投票淘汰。\n' +
    '你的词是「' + me.word + '」，你的身份是' + (me.role === 'spy' ? '【卧底】：你不知道平民的词，要从别人的描述里推测，描述时尽量往两边都沾的特征靠，别暴露。' : '【平民】：你不知道谁是卧底，描述要让同伴认出你，又不能太露让卧底猜到你们的词。') + '\n' +
    '场上存活：' + names + '。只输出 JSON，不要任何解释。';
  const mine = st.rounds.flatMap(r => r.descs.filter(d => d.pid === pid).map(d => d.text));
  return [{ role: 'system', content: sys }, { role: 'user', content: '目前记录：\n' + r1Hist(st) + '\n\n轮到你描述「' + me.word + '」。要求：不超过 12 个字，不能出现词本身' + (mine.length ? '，不能重复你说过的：' + mine.join('、') : '') + '，不要照抄别人。符合你的性格。\n输出 {"desc":"描述","think":"不超过 25 字的内心想法"}' }];
}
function r1ParseDescribe(st, pid, raw) {
  const j = L.parseJSONLoose(raw); if (!j || typeof j.desc !== 'string') return null;
  const desc = j.desc.trim().replace(/^["'「“]+|["'」”]+$/g, '');
  if (!desc || Array.from(desc).length > 15 || desc.includes(st.pair.a) || desc.includes(st.pair.b)) return null;
  const m = r1Side(st, desc);
  return { attrId: m.side === 'X' ? 'X' : m.side === 'V' ? 'V0' : 'X', text: desc, side: m.side, c: m.c, line: desc, think: '' };
}
// ── 无噪声"听者"：只看第 1 轮描述，每个 AI 平民按语义层给每人打嫌疑，看最高的是不是卧底 ──
function listenerHit(st, descs, sideOf) {
  const hits = [];
  for (const Lp of st.players) {
    if (Lp.human || Lp.role !== 'civ') continue;
    const sc = {};
    for (const d of descs) {
      if (d.pid === Lp.id) continue;
      const x = sideOf(d), k = L.kindFor(Lp.side, x);
      const v = k === 'own' ? -L.BAL.trustK * x.c : k === 'shared' ? L.BAL.sharedD : k === 'mismatch' ? 1.6 + 0.5 * (x.c || 2) : k === 'vague' ? 1.1 : 0.7;
      sc[d.pid] = (sc[d.pid] || 0) + v + (d.repeat ? 0.9 : 0);
    }
    const max = Math.max(...Object.values(sc)), top = Object.keys(sc).filter(k => sc[k] === max).map(Number);
    hits.push(top.includes(st.spyId) ? 1 / top.length : 0);
  }
  return mean(hits);
}

async function play(seed, mode, gi) {
  const st = L.newGame({ seed, role: 'civ' }), rng = RNG.make(seed * 7 + 13), Pr = PROFILES.independent;
  const g = { seed, mode, pair: st.civWord + '/' + st.spyWord, spy: st.players[st.spyId].name, descs: [], talks: [], aiVotes: [], r1: null };
  let guard = 0;
  while (st.phase !== 'over' && guard++ < 300) {
    if (st.phase === 'describe') {
      const d = L.pendingDescriber(st);
      if (d === 0) { const c = Pr.card(st, rng, L.playerCards(st)); L.commitDescribe(st, 0, { attrId: c.attrId, text: c.text }, 'human'); }
      else if (mode === 'cloudR1') {
        const r = await cloud(r1DescribePrompt(st, d), { temperature: 0.9, max_tokens: 150 });
        const v = r.ok ? r1ParseDescribe(st, d, r.text) : null;
        const rec = L.commitDescribe(st, d, v || L.localDescribe(st, d), v ? 'cloud' : 'fallback');
        const one = { arm: 'r1', round: st.round, pid: d, name: st.players[d].name, role: st.players[d].role, ok: r.ok, ms: r.ms, valid: !!v, err: v ? null : (r.ok ? 'parse' : 'net'), text: rec.text, side: rec.side, c: rec.c, trueSide: '?' };
        g.descs.push(one); calls.push({ kind: 'describeR1', ...one });
        console.log(`[r1 ${gi}] R${st.round} ${one.name}(${one.role}) 「${rec.text}」 → ${rec.side}`);
      }
      else if (mode === 'cloud') {
        const why = {}, r = await cloud(L.buildDescribePrompt(st, d), { temperature: 0.9, max_tokens: 150 });
        const v = r.ok ? L.parseDescribe(st, d, r.text, why) : null;
        const raw = L.parseJSONLoose(r.text || '') || {};
        const rec = L.commitDescribe(st, d, v || L.localDescribe(st, d), v ? 'cloud' : 'fallback');
        const one = { round: st.round, pid: d, name: st.players[d].name, role: st.players[d].role, ok: r.ok, ms: r.ms, valid: !!v, err: v ? null : (r.ok ? why.err : 'net'), errDetail: why.detail, rawDesc: raw.desc, rawTag: raw.tag,
          text: rec.text, tag: v?.tag, tagText: v?.tagText, echo: v?.echo, side: rec.side, c: rec.c, r1: typeof raw.desc === 'string' ? r1Side(st, raw.desc) : null, think: v?.think };
        g.descs.push(one); calls.push({ kind: 'describe', ...one });
        console.log(`[${gi}] R${st.round} ${one.name}(${one.role}) ${v ? '✓' : '✗' + one.err} 「${raw.desc}」 tag=${raw.tag}→${v ? v.tagText + '/' + v.side + v.c : '-'} r1=${one.r1 ? one.r1.side : '-'} ${r.ms}ms`);
      } else { const o = L.localDescribe(st, d); L.commitDescribe(st, d, o, 'local'); }
      if (st.phase === 'discuss' && st.round === 1) { const ds = L.cur(st).descs; g.r1 = { tag: listenerHit(st, ds, d => d), r1map: (mode === 'cloud') ? listenerHit(st, ds, d => { if (d.pid === 0 || d.src !== 'cloud') return d; const m = r1Side(st, d.text); return { side: m.side, c: m.c }; }) : null }; }
    } else if (st.phase === 'discuss') {
      const t = L.pendingTalker(st);
      if (t === 0) { const cs = L.alive(st).filter(p => p.id !== 0).map(p => p.id); L.commitTalk(st, 0, { suspect: Pr.accuse(st, rng, cs) }, 'human'); continue; }
      const plan = L.localTalk(st, t);
      if (mode === 'cloud' && gi < TALK_GAMES && st.round === 1) {
        const why = {}, r = await cloud(L.buildTalkPrompt(st, t, plan), { temperature: 0.9, max_tokens: 150 });
        const v = r.ok ? L.parseTalk(st, t, r.text, plan, why) : null;
        const raw = L.parseJSONLoose(r.text || '') || {};
        const one = { round: st.round, pid: t, name: st.players[t].name, role: st.players[t].role, word: st.players[t].word, suspect: st.players[plan.suspect].name, reason: plan.reason, ok: r.ok, ms: r.ms, valid: !!v, err: v ? null : (r.ok ? why.err : 'net'), rawLine: raw.line, line: (v || plan).line };
        g.talks.push(one); calls.push({ kind: 'talk', ...one });
        console.log(`[${gi}] 讨论 ${one.name}(${one.role}) 指认${one.suspect}/${one.reason} ${v ? '✓' : '✗' + one.err} 「${raw.line}」`);
        L.commitTalk(st, t, v || plan, v ? 'cloud' : 'fallback');
      } else L.commitTalk(st, t, plan, 'local');
    } else if (st.phase === 'vote') {
      const rd = st.round;
      const res = L.castVotes(st, st.players[0].alive ? Pr.vote(st, rng, L.voteCandidates(st, 0)) : null);
      for (const [k, v] of Object.entries(res.votes)) if (+k !== 0 && st.players[k].role === 'civ') g.aiVotes.push({ round: rd, onSpy: v === st.spyId });
    } else if (st.phase === 'guess') L.commitGuess(st, L.localGuess(st), 'local');
  }
  g.civWin = st.winner === 'civ'; g.rounds = st.round; g.spyCaughtRound = st.rounds.find(r => r.eliminated === st.spyId)?.n ?? null;
  return g;
}
function agg(gs) {
  const v = gs.flatMap(g => g.aiVotes), v1 = v.filter(x => x.round === 1);
  return { games: gs.length, civWin: +mean(gs.map(g => g.civWin ? 1 : 0)).toFixed(3), civWinCI: winCI(gs.filter(g => g.civWin).length, gs.length),
    aiVoteOnSpy: +mean(v.map(x => x.onSpy ? 1 : 0)).toFixed(3), aiVoteOnSpyR1: +mean(v1.map(x => x.onSpy ? 1 : 0)).toFixed(3), nVotes: v.length,
    listenerR1_tag: +mean(gs.map(g => g.r1.tag)).toFixed(3), listenerR1_r1map: gs[0]?.r1.r1map == null ? null : +mean(gs.map(g => g.r1.r1map)).toFixed(3), rounds: +mean(gs.map(g => g.rounds)).toFixed(2) };
}

const seeds = Array.from({ length: GAMES }, (_, i) => 5000 + i * 13);
if (process.env.ONLY_R1) {
  // 第一轮管线对照组：同样的 v2 规则与本地推理，只把 AI 描述换成第一轮的"自由文本 + 字面匹配"。合并进已有的 05-undercover-cloud.json
  const n = +process.env.ONLY_R1, gs = new Array(n); let nx = 0;
  async function w() { while (nx < n) { const i = nx++; gs[i] = await play(seeds[i], 'cloudR1', i); } }
  await Promise.all([w(), w()]);
  const ls = []; for (let i = 0; i < n; i++) ls.push(await play(seeds[i], 'local', i));
  const D = calls.filter(c => c.kind === 'describeR1');
  const r1arm = { httpCalls: callCount, describeCalls: D.length, valid: D.filter(c => c.valid).length, unmappedX: `${D.filter(c => c.valid && c.side === 'X').length}/${D.filter(c => c.valid).length}`,
    accuracy: { cloudR1: agg(gs), localSameSeeds: agg(ls) } };
  console.log(JSON.stringify(r1arm, null, 1));
  if (!DRY) { const fs = await import('node:fs'); const f = new URL('../research/data/05-undercover-cloud.json', import.meta.url); const j = JSON.parse(fs.readFileSync(f)); j.r1arm = { when: new Date().toISOString(), summary: r1arm, games: gs, calls }; fs.writeFileSync(f, JSON.stringify(j, null, 2)); console.log('merged r1arm'); }
  process.exit(0);
}
const cloudGames = new Array(GAMES); let next = 0;
async function worker() { while (next < GAMES) { const i = next++; cloudGames[i] = await play(seeds[i], 'cloud', i); } }
await Promise.all([worker(), worker()]); // 并发 ≤2
const localSame = []; for (let i = 0; i < GAMES; i++) localSame.push(await play(seeds[i], 'local', i));
const localBig = []; for (let i = 0; i < 1000; i++) localBig.push(await play(900000 + i * 7, 'local', i));

const D = calls.filter(c => c.kind === 'describe'), T = calls.filter(c => c.kind === 'talk');
const okMs = calls.filter(c => c.ok).map(c => c.ms);
const errs = {}; for (const c of calls) if (!c.valid) errs[c.kind + ':' + c.err] = (errs[c.kind + ':' + c.err] || 0) + 1;
const r1Unmapped = D.filter(c => c.r1 && c.r1.side === 'X').length;
const r1Wrong = D.filter(c => c.valid && c.r1 && c.r1.side !== 'X' && c.r1.side !== c.side).length;
const tagKinds = {}; for (const c of D.filter(c => c.valid)) { const k = c.role + ':' + (c.echo ? 'echo' : c.side === 'S' ? 'shared' : c.side === 'V' ? 'vague' : 'own' + c.c); tagKinds[k] = (tagKinds[k] || 0) + 1; }
const summary = {
  model: DRY ? 'dry' : MODEL, httpCalls: callCount, describeCalls: D.length, describeValid: D.filter(c => c.valid).length, talkCalls: T.length, talkValid: T.filter(c => c.valid).length,
  talkLeakRejected: T.filter(c => c.err === 'leak').length, describeLeakRejected: D.filter(c => c.err === 'leak').length, invalidReasons: errs,
  meanMs: Math.round(mean(okMs)), maxMs: Math.max(...okMs),
  r1MappingOnCloudText: { unmapped: `${r1Unmapped}/${D.length}`, mappedButDisagreesWithTag: `${r1Wrong}/${D.filter(c => c.valid).length}` }, tagKinds,
  accuracy: { cloud: agg(cloudGames), localSameSeeds: agg(localSame), localN1000: agg(localBig) }
};
console.log(JSON.stringify(summary, null, 1));
if (!DRY) saveData('05-undercover-cloud.json', { when: new Date().toISOString(), version: 'v2-tag-layer', summary, games: cloudGames, calls });

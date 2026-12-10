// 03 审讯室：一夜（v2）· 文字化 UI 适配器
// 条件：local（默认，本地规则嫌疑人台词）/ cloud（云端 LLM 说嫌疑人台词，本地事实层仲裁：证词簿只记录规则层给定的说法，
//       云端回复经 validateCloud 校验，不合法回退本地）。
import { require } from '../lib.mjs';
const L = require('../prototypes/03-interrogation/logic.js');

export const meta = {
  id: '03-interrogation', title: '审讯室：一夜',
  rules: '四名嫌疑人，一个凶手，十个问题。\n' +
    '· 死者死于 20:00、21:00 或 22:00 其中一个小时（不确定）。庄园平面图 2×3，一小时只能走到上下左右相邻的房间或原地不动。\n' +
    '· 凶手会编一条跨 1~3 个钟头的假路线；无辜者也会为小秘密撒一个小谎。最多一件证据是伪造的，可以花 2 问送检。\n' +
    '· 每问消耗 1 问（共 10 问）。同一人答满 4 问会疲惫（拒答或含糊乱说），答满 6 问要律师。\n' +
    '· 证词簿里两条记录不可能同时为真就是矛盾：标记矛盾免费（标错 −5 分）。标对后可拿去对质当事人：说谎的无辜者会招出秘密；凶手第一次死扛、第二次崩溃；说真话的人会坚持。\n' +
    '· 随时结案：指认凶手 + 死亡时段。剩余问题越多分越高。',
  conditions: { local: '本地规则 AI 扮演嫌疑人（台词库）', cloud: '云端 LLM 扮演嫌疑人说台词，本地事实层仲裁（校验不合法则回退本地）' },
  defaultCondition: 'local',
};

export async function createSession({ seed, condition = 'local', carry, cloud }) {
  const G = L.newGame(seed);
  const sources = [];
  let over = false, lastFb = '';
  const parseJSON = s => { s = String(s || '').replace(/```(?:json)?/gi, ''); const a = s.indexOf('{'), b = s.lastIndexOf('}'); try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } };
  const nameIdx = txt => G.cs.suspects.findIndex(S => String(txt || '').includes(S.name));
  const slotIdx = txt => { const m = String(txt || '').match(/(19|20|21|22|23)/); return m ? L.SLOTS.findIndex(s => s.startsWith(m[1])) : -1; };
  const ids = txt => (String(txt || '').toUpperCase().match(/[ET]\d+/g) || []);

  async function speak(plan) {
    let v = null, src = 'local';
    if (condition === 'cloud' && plan.kind !== 'lab' && cloud) {
      const r = await cloud(L.buildMessages(G, plan), { temperature: 0.8, max_tokens: 220 });
      v = r.ok ? L.parseCloud(G, plan, r.text, parseJSON) : null; src = v ? 'cloud' : 'fallback';
    }
    if (!v) v = { text: L.localSay(G, plan), claims: plan.claims || [] };
    sources.push(src);
    return { v, src };
  }
  function hud() {
    const cs = G.cs;
    const map = L.GRID.map(row => row.map(l => cs.locs[l] + (l === cs.cl ? '⚠现场' : '')).join(' — ')).join('\n  |      |      |\n');
    const sus = cs.suspects.map((S, p) => `${S.name}（${S.role}·${L.PERS[S.pers].label}）已答 ${G.fat[p]} 问${L.fatState(G, p) === 'tired' ? ' 😩疲惫' : L.fatState(G, p) === 'lawyer' ? ' ⚖️要律师' : ''}${G.confessed[p] ? ' 🗣️已招认小秘密' : ''}${G.broken[p] ? ' 💥已崩溃' : ''}`).join('\n');
    return `死者：${cs.victim.title}${cs.victim.name} · 剩余 ${G.qLeft}/10 问 · 矛盾 ✓${G.goodMarks} ✗${G.badMarks}\n平面图（相邻 = 上下左右；上排与下排同列相邻）：\n${map}\n嫌疑人：\n${sus}`;
  }
  function book() {
    return G.entries.map(en => {
      const mk = G.marks.some(m => m.valid && (m.a === en.id || m.b === en.id)) ? ' [已标矛盾]' : '';
      return `${en.id} ${en.kind === 'evidence' ? '证据' : L.sName(G, en.p)}：${L.entryText(G, en)}${mk}`;
    }).join('\n');
  }
  function validPairs() {
    return G.marks.filter(m => m.valid).map(m => `${m.a}×${m.b}`);
  }

  return {
    async view() {
      if (over) return { text: '已结案', actions: [{ id: 'end', label: '结束' }], trivial: true };
      const acts = [];
      if (G.qLeft > 0) G.cs.suspects.forEach((S, p) => { if (L.fatState(G, p) !== 'lawyer') acts.push({ id: 'ask' + p, label: `问 ${S.name} 某个时段在哪、见到谁（free 写时段，如 21:00）` }); });
      if (G.qLeft > 0) G.cs.suspects.forEach((S, p) => { if (L.fatState(G, p) !== 'lawyer') acts.push({ id: 'rel' + p, label: `问 ${S.name} 和死者有没有过节` }); });
      if (G.qLeft > 0) G.cs.suspects.forEach((S, p) => { if (L.fatState(G, p) !== 'lawyer') acts.push({ id: 'say' + p, label: `对 ${S.name} 自由提问（free 写问题）` }); });
      acts.push({ id: 'mark', label: '标记矛盾（free 写两条记录编号，如 T3 T5；免费，标错 −5）' });
      const vp = validPairs();
      if (vp.length && G.qLeft > 0) G.cs.suspects.forEach((S, p) => { if (L.fatState(G, p) !== 'lawyer') acts.push({ id: 'cf' + p, label: `拿已标出的一对矛盾对质 ${S.name}（free 写这两条编号；1 问）` }); });
      if (G.qLeft >= 2) acts.push({ id: 'lab', label: '送检一件证据（free 写证据编号如 E2；2 问）' });
      acts.push({ id: 'accuse', label: '结案：指认凶手 + 死亡时段（free 写如「陈默 21:00」）' });
      const text = `${hud()}\n\n证词簿：\n${book()}` + (vp.length ? `\n已标出的矛盾：${vp.join('、')}` : '');
      return { text, actions: acts, free: 'ask 写时段；mark/cf 写两条编号；lab 写证据编号；accuse 写「姓名 时段」；say 写问题' };
    },
    async act({ id, free }) {
      if (over) return { text: '已结案' };
      const pIdx = +id.replace(/\D/g, '');
      if (id.startsWith('ask')) {
        const t = slotIdx(free); if (t < 0) return { text: '请在 free 里写一个时段：19:00/20:00/21:00/22:00/23:00' };
        return await doAsk({ p: pIdx, kind: 'slot', t }, `${L.SLOTS[t]} 你在哪里？和谁在一起？`);
      }
      if (id.startsWith('rel')) return await doAsk({ p: pIdx, kind: 'rel' }, '你和死者有没有过节？');
      if (id.startsWith('say')) {
        const q = String(free || '').trim(); if (!q) return { text: '请在 free 里写你的问题' };
        const a = L.parseQuestion(G, pIdx, q) || { p: pIdx, kind: 'free' };
        return await doAsk(a, q);
      }
      if (id === 'mark') {
        const [a, b] = ids(free); if (!a || !b) return { text: '请写两条记录编号，如 T3 T5' };
        const r = L.mark(G, a, b);
        return { text: !r.ok ? r.reason : r.valid ? `✔ 矛盾成立（${a} × ${b}）：两条里至少一条是假的，可以拿去对质。` : `✘ ${a} 和 ${b} 并不矛盾，−5 分。` };
      }
      if (id.startsWith('cf')) {
        const [a, b] = ids(free); if (!a || !b) return { text: '请写这对矛盾的两条编号，如 T3 T5' };
        return await doAsk({ p: pIdx, kind: 'confront', pair: [a, b] }, `（拿出 ${a} × ${b} 对质）这两条不可能同时为真，你怎么解释？`);
      }
      if (id === 'lab') {
        const [e] = ids(free); const plan = L.prepare(G, { kind: 'lab', e });
        if (!plan || plan.error) return { text: plan ? plan.error : '不能送检' };
        const t = L.localSay(G, plan); L.commit(G, plan, t, 'local'); return { text: '🔬 ' + t };
      }
      if (id === 'accuse') {
        const c = nameIdx(free), s = slotIdx(free);
        if (c < 0 || !L.WINDOW.includes(s)) return { text: '请写「嫌疑人姓名 时段」，时段只能是 20:00/21:00/22:00' };
        const r = L.accuse(G, c, s); over = true;
        const rv = L.reveal(G);
        return { text: `${r.win ? '✅ 抓对了！' : '❌ 抓错了。'} 评级 ${r.grade}，总分 ${r.total}。\n真相：${rv.lines.join(' ')}` };
      }
      return { text: '未知操作' };
    },
    get over() { return over; },
    result() {
      const r = G.result || {};
      return { win: !!r.win, score: r.total || 0, text: G.result ? `${r.win ? '抓对凶手' : '抓错人'} ${r.grade} ${r.total} 分，用了 ${G.qUsed} 问` : '未结案',
        metrics: { qUsed: G.qUsed, labs: Object.keys(G.lab).length, confronts: G.log.filter(e => e.kind === 'confront').length, goodMarks: G.goodMarks, badMarks: G.badMarks,
          okSlot: !!r.okS, sources, forged: G.cs.forged, tiredAnswers: G.log.filter(e => e.tired).length } };
    },
    carry() { return { prev: G.result ? { win: G.result.win, q: G.qUsed } : null }; },
  };

  async function doAsk(a, text) {
    a.text = text;
    const plan = L.prepare(G, a);
    if (!plan || plan.error) return { text: plan ? plan.error : '问不了' };
    const { v, src } = await speak(plan);
    const res = L.commit(G, plan, v.text, src, { claims: plan.kind === 'free' ? v.claims : null });
    let fb = `${L.sName(G, plan.p)}：${v.text}`;
    if (res.added.length) fb += `\n（证词簿 +${res.added.map(x => x.id + ' ' + L.entryText(G, x)).join('；')}）`;
    if (plan.kind === 'confront') fb += plan.outcome === 'confess' ? '\n🗣️ TA 改口招认了。' : plan.outcome === 'break' ? '\n💥 TA 崩溃了，交代了真实行踪。' : '\nTA 坚持原来的说法。';
    if (res.fat === 'tired' && G.fat[plan.p] === G.cfg.tiredAt) fb += '\nTA 开始疲惫了。';
    if (res.fat === 'lawyer') fb += '\nTA 要求律师到场，不再开口。';
    return { text: fb };
  }
}

// 02 夜市砍价 v2 · 文字化 UI 适配器（条件：local 本地规则商贩 / cloud 云端 LLM 商贩，规则引擎定价）
// view() 只给出页面上看得到的东西：钱袋/更漏/风声、摊主外貌、货与行情估计、要价与还价记录、对话气泡、预设出价按钮上的数字。
// 隐藏底价、宰客与否、耐心/面子/心情数值都不出现——只通过台词与动作描写体现（与网页一致）。
import { require } from '../lib.mjs';
const L = require('../prototypes/02-bazaar/logic.js');

export const meta = {
  id: '02-bazaar', title: '夜市砍价',
  rules: '你是倒爷，本金 100 文，一条街 6 个摊，砍价买货，夜末卖给收货客。\n' +
    '· 每摊商贩有隐藏底价（总低于收货客的价）。有的报实价（只比底价高一两成），有的宰客（报到底价的两三倍）——看他报价时的神态。\n' +
    '· 出价 + 选一种话术（或自己说一句），也可以点预设出价按钮。他会还价，话里会漏底："差得远""差一点""价行但我不痛快"……精明的会装。\n' +
    '· 别乱砍：对实价摊狠砍是侮辱——他会涨价甚至翻脸关门，风声传开后面更难砍。他的耐心、面子、心情只写在台词和动作里；话术对他胃口，他才肯在底价附近卖。\n' +
    '· 每次出价耗 1 刻更漏，整夜 24 刻。夜末收货客按行情收货（行情只是估计）。总资产 ≥125 小赚，≥145 好手，≥165 大师。',
  conditions: { local: '本地规则商贩：规则引擎定价 + 模板台词（网页默认）', cloud: '云端 LLM 商贩：LLM 判断话术/软肋并写台词，价格与成交仍由规则引擎决定，失败回退本地' },
  defaultCondition: 'local',
};

const SRC = { local: '本地', cloud: '云端', fallback: '回退本地', 'cloud+rule': '云端·规则改写' };
const STATUS = { bought: '已买', walked: '翻脸关门', closeup: '收摊走了', skipped: '跳过', closed: '收摊', pending: '未到', active: '眼前' };

export async function createSession({ seed, condition = 'local', carry, cloud }) {
  const st = L.newGame(seed);
  let tactic = 'fault';
  const sources = [];
  let done = false;

  const hud = () => `钱袋 ${st.cash} 文 · 货 ${st.stalls.filter(s => s.status === 'bought').map(s => s.good).join('、') || '—'} · 更漏 ${Math.max(0, st.time)} 刻 · 风声 ${st.rumor ? '🔥'.repeat(st.rumor) + '（这条街的人对你更警惕了）' : '平静'}\n` +
    '街上：' + st.stalls.map((s, i) => `${i + 1}.${s.good}${s.status === 'bought' ? `(${s.price}文买下)` : i === st.idx && !st.over ? '(眼前)' : STATUS[s.status] && s.status !== 'pending' ? `(${STATUS[s.status]})` : ''}`).join(' ');

  function stallHead(m) {
    return `【${m.name} 的摊子 · 第 ${st.idx + 1}/6 摊】外貌：「${m.look}」\n货：${m.good} · 收货客行情（估）：${m.lo}~${m.hi} 文`;
  }
  function trail(m) {
    const asks = m.log.filter(e => e.who === 'm' && e.ask != null).map(e => e.ask);
    return asks.filter((x, i) => i === 0 || x !== asks[i - 1]).join(' → ');
  }
  function talk(m) {
    return m.log.slice(-8).map(e => e.who === 'me'
      ? `  你：出价 ${e.offer ?? ''}${e.offer ? ' 文' : ''}${e.tactic ? ` · ${L.TAC[e.tactic].name}` : ''}${e.text ? `「${e.text}」` : ''}`
      : `  ${m.name}：${e.text}（${SRC[e.src] || '本地'}）`).join('\n');
  }

  async function respond(offer, text) {
    const t = L.classifyText(text, tactic);
    let d = null, src = 'local';
    if (condition === 'cloud' && cloud) {
      const r = await cloud(L.buildPrompt(st, offer, t, text), { temperature: 0.8, max_tokens: 220 });
      d = r && r.ok ? L.parseCloud(st, offer, t, text, r.text) : null;
      src = d ? d.src : 'fallback';
    }
    if (!d) d = L.localRespond(st, offer, t);
    d.src = src; d.playerText = text; sources.push(src);
    const m = L.current(st);
    const res = L.applyDecision(st, offer, d);
    let out = `${m.name}：${res.line}（${SRC[res.src] || '本地'}）`;
    if (res.outcome === 'deal') out += `\n成交！${res.price} 文买下 ${m.good}。`;
    else if (res.outcome === 'walkout') out += `\n${m.name} 翻脸关门了。风声传开——后面的摊主会更警惕。`;
    else if (res.outcome === 'closeup') out += `\n${m.name} 没耐心了，收摊走人。`;
    else if (res.outcome === 'timeout') out += '\n更漏尽了，摊子都收了。';
    return out + endText();
  }
  function endText() {
    if (!st.over || done) return '';
    done = true;
    const f = L.settle(st);
    const rows = st.stalls.map(s => `${s.good}｜${s.name}｜${L.PERSONAS[s.persona].name}·${s.pad ? '宰客' : '实价'}·软肋:${L.WEAK[s.weakness].name}｜开价 ${s.A0 ?? '—'} / 底价 ${s.F}｜${s.status === 'bought' ? `${s.price} 买入 → 收货客 ${s.resale}` : STATUS[s.status] || s.status}`).join('\n');
    return `\n\n【夜深了 · 结算】${f.rating.name}：夜末资产 ${f.total} 文（现钱 ${f.cash} + 收货客 ${f.resale}），利润 ${f.profit >= 0 ? '+' : ''}${f.profit}\n${f.rating.desc}\n揭底表：\n${rows}\n` +
      `出价让人受辱 ${st.stats.insults} 次，翻脸 ${st.stats.walkouts} 次，看穿软肋 ${st.stats.hits} 次，交涉 ${st.stats.rounds} 轮。`;
  }

  return {
    async view() {
      if (st.over) return { text: '游戏结束', actions: [{ id: 'end', label: '结束' }], trivial: true };
      const m = L.current(st);
      if (st.phase === 'street') {
        return {
          text: `${hud()}\n\n${stallHead(m)}\n摊主正在吆喝。你钱袋里还有 ${st.cash} 文，更漏剩 ${st.time} 刻。`,
          actions: [{ id: 'enter', label: '上前砍价' }, { id: 'pass', label: '不看了，下一摊' }], trivial: true,
        };
      }
      const acts = L.PRESETS.filter(p => L.presetOffer(st, p.id) <= st.cash).map(p => ({ id: p.id, label: `预设出价「${p.name}」${L.presetOffer(st, p.id)} 文（用当前话术；free 里可附一句话）` }));
      acts.push({ id: 'offer', label: '自己出价（free 里写：数字 + 可选的一句话，如「35 这漆都掉了」）' });
      L.TACTICS.forEach(t => { if (t.id !== tactic) acts.push({ id: 't_' + t.id, label: `改选话术：${t.name}（${t.desc}）` }); });
      if (st.cash >= m.A) acts.push({ id: 'accept', label: `按要价 ${m.A} 文买下` });
      acts.push({ id: 'leave', label: '不买了，去下一摊' });
      return {
        text: `${hud()}\n\n${stallHead(m)}\n要价：${m.A} 文（还价记录：${trail(m)}）${m.wkRevealed ? `\n软肋已看穿：${L.WEAK[m.weakness].name}` : ''}\n对话：\n${talk(m)}\n当前选中的话术：${L.TAC[tactic].name}（${L.TAC[tactic].desc}）`,
        actions: acts,
        free: 'offer 需要在 free 里写出价数字（可再跟一句话）；预设出价也可在 free 里附一句你要说的话；说的话会被用来判断话术',
      };
    },
    async act({ id, free = '' }) {
      if (st.over) return { text: '' };
      if (st.phase === 'street') {
        if (id === 'enter') { const ev = L.enterStall(st); return { text: `${L.current(st).name}：${ev.text}` }; }
        if (id === 'pass') { L.leaveStall(st); return { text: '你没停步，走向下一摊。' + endText() }; }
        return { text: '现在只能「上前砍价」或「下一摊」。' };
      }
      const m = L.current(st);
      if (id.startsWith('t_')) { const t = id.slice(2); if (!L.TAC[t]) return { text: '没有这种话术' }; tactic = t; return { text: `已选话术：${L.TAC[t].name}` }; }
      if (id === 'accept') { const r = L.acceptAsk(st); if (r.error) return { text: r.error }; return { text: `${m.name}：${r.line}\n按要价 ${r.price} 文买下 ${m.good}。` + endText() }; }
      if (id === 'leave') { L.leaveStall(st); return { text: `你摆摆手离开了 ${m.name} 的摊子。` + endText() }; }
      let offer, text = String(free || '').trim().slice(0, 60);
      if (id === 'offer') {
        const mm = text.match(/\d+/);
        if (!mm) return { text: '请在 free 里写出价数字，如「35 这漆都掉了」' };
        offer = +mm[0]; text = text.replace(mm[0], '').replace(/^[\s文，,。:：]+/, '').trim();
      } else {
        offer = L.presetOffer(st, id);
        if (offer == null) return { text: '没有这个按钮' };
      }
      const err = L.validateOffer(st, offer, L.classifyText(text, tactic));
      if (err) return { text: err };
      return { text: await respond(offer, text) };
    },
    get over() { return st.over; },
    result() {
      const f = L.settle(st);
      return { win: f.total >= 125, score: f.total, text: `${f.rating.name} 夜末资产 ${f.total} 文（利润 ${f.profit >= 0 ? '+' : ''}${f.profit}，买 ${f.bought} 件）`,
        metrics: { profit: f.profit, bought: f.bought, overpay: f.overpay == null ? null : +f.overpay.toFixed(3), insults: st.stats.insults, walkouts: st.stats.walkouts,
          closeups: st.stats.closeups, hits: st.stats.hits, rounds: st.stats.rounds, sources } };
    },
    carry() { return { games: (carry?.games || 0) + 1, lastTotal: L.settle(st).total }; },
  };
}

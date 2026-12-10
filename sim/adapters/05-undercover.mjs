// 05 圆桌卧底 · 文字化 UI 适配器（两种 AI 条件：local 本地 AI（网页默认）/ cloud 云端 LLM + 统一语义层）
// 第 1 局玩家当平民、第 2 局当卧底（两种身份都体验到；第 3 局起按种子随机，20% 卧底）。
import { require } from '../lib.mjs';
const L = require('../prototypes/05-undercover/logic.js');

export const meta = {
  id: '05-undercover', title: '圆桌卧底',
  rules: '5 人里 4 个平民拿同一个词，1 个卧底拿相近但不同的词（如 饺子/包子）。你 + 4 个性格各异的 AI。开局你会看到自己的词和身份。\n' +
    '每轮：每人一句话描述自己的词 → 讨论（各自说怀疑谁）→ 投票淘汰一人。第 1 轮是试探票，只亮票不淘汰。\n' +
    '描述可以从卡片里挑，也可以自己写（≤15 字，不能说出词）。说得太具体会让卧底猜到词，太含糊会被怀疑。\n' +
    '卧底撑到只剩 2 人（或 5 轮结束）就赢。卧底若在第 3 轮及以后才被投出，还能猜平民词翻盘；第 2 轮就被抓则直接输。\n' +
    '局末可以看到 AI 们的心里话（怀疑排行、念头）。',
  conditions: {
    local: '本地 AI：模板台词 + 本地怀疑模型（网页默认）',
    cloud: '云端 LLM 写描述/发言台词；描述必须附带本地语义标签，指认与投票仍由本地怀疑模型决定；你的自由描述匹配不上词库时由 LLM 裁判归类'
  },
  defaultCondition: 'local',
};

export async function createSession({ seed, condition = 'local', carry, cloud, gameNo = 1 }) {
  const role = gameNo === 1 ? 'civ' : gameNo === 2 ? 'spy' : 'random';
  const st = L.newGame({ seed, role });
  const isCloud = condition === 'cloud' && typeof cloud === 'function';
  const log = []; // 页面上的"牌桌记录"
  const sources = { local: 0, cloud: 0, fallback: 0 };
  const freeStats = { n: 0, matched: 0, judged: 0, unmatched: 0, rejected: 0 };
  let lastVotes = null, pending = '', lastRound = 1;
  const nm = id => (id === 0 ? '你' : st.players[id].name);
  log.push('—— 第 1 轮 · 描述（试探轮：投票只亮票不淘汰）——');

  async function ask(messages, parse, local, opt) {
    if (!isCloud) { sources.local++; return { value: local(), source: 'local' }; }
    const r = await cloud(messages, opt).catch(() => ({ ok: false }));
    const v = r && r.ok ? parse(r.text) : null;
    if (v) { sources.cloud++; return { value: v, source: 'cloud' }; }
    sources.fallback++; return { value: local(), source: 'fallback' };
  }
  const SRC = { local: '本地', cloud: '云端', fallback: '云端失败→本地' };
  function push(s) { log.push(s); pending += (pending ? '\n' : '') + s; }
  function roundBanner() {
    if (st.phase === 'describe' && st.round !== lastRound) { lastRound = st.round; lastVotes = null; push(`—— 第 ${st.round} 轮 · 描述 ——`); }
  }
  function voteText(res) {
    const out = [(res.pk ? '加赛票：' : '投票：') + Object.keys(res.votes).map(k => nm(+k) + '→' + nm(res.votes[k])).join('，')];
    if (res.warmup) out.push('试探票结束：票最多的是 ' + res.top.map(nm).join('、') + '。本轮不淘汰。');
    else if (res.eliminated != null) out.push(nm(res.eliminated) + ' 被投出局。' + (res.eliminated === st.spyId ? '——TA 就是卧底！' : 'TA 不是卧底。'));
    else if (res.pkList) out.push('平票！' + res.pkList.map(nm).join(' 和 ') + ' 进入加赛。');
    else if (res.noOne) out.push('再次平票，本轮无人出局。');
    return out;
  }
  // 推进 AI，直到轮到真人操作或游戏结束
  async function runAI() {
    for (let guard = 0; guard < 200; guard++) {
      roundBanner();
      if (st.phase === 'over') return;
      if (st.phase === 'describe') {
        const d = L.pendingDescriber(st);
        if (d === 0) return;
        const r = await ask(L.buildDescribePrompt(st, d), t => L.parseDescribe(st, d, t), () => L.localDescribe(st, d), { temperature: 0.9, max_tokens: 150 });
        const rec = L.commitDescribe(st, d, r.value, r.source);
        push(`${nm(d)}：「${rec.line || rec.text}」${isCloud ? '（' + SRC[r.source] + '）' : ''}`);
        if (st.phase === 'discuss') push('—— 讨论 ——');
        continue;
      }
      if (st.phase === 'discuss') {
        const t = L.pendingTalker(st);
        if (t === 0) return;
        const plan = L.localTalk(st, t);
        const r = await ask(L.buildTalkPrompt(st, t, plan), x => L.parseTalk(st, t, x, plan), () => plan, { temperature: 0.9, max_tokens: 150 });
        const rec = L.commitTalk(st, t, r.value, r.source);
        push(`${nm(t)}：${rec.line}${rec.suspect != null ? '（指认 ' + nm(rec.suspect) + '）' : ''}${isCloud ? '（' + SRC[r.source] + '）' : ''}`);
        continue;
      }
      if (st.phase === 'vote') {
        if (st.players[0].alive && L.voters(st).includes(0)) return;
        const res = L.castVotes(st, null); lastVotes = res.votes; voteText(res).forEach(push);
        continue;
      }
      if (st.phase === 'guess') {
        if (st.spyId === 0) return;
        push(`${nm(st.spyId)} 是卧底，正在猜平民词翻盘……`);
        const r = await ask(L.buildGuessPrompt(st), x => L.parseGuess(st, x), () => L.localGuess(st), { temperature: 0.5, max_tokens: 60 });
        L.commitGuess(st, r.value, r.source);
        push(`${nm(st.spyId)} 猜平民词：「${st.guess.word}」${st.guess.correct ? '——猜中了！' : '——猜错了。'}`);
        continue;
      }
      return;
    }
  }
  await runAI(); pending = '';

  function header() {
    const me = st.players[0];
    const seats = st.players.map(p => `${p.name}${p.human ? '' : '(' + p.persona.tag + ')'}${p.alive ? '' : '[出局]'}`).join('、');
    return `你的词：「${me.word}」 · 你是${me.role === 'spy' ? '🕵️卧底（别人的词和你相近但不同；撑过第 2 轮的投票才有翻盘猜词权）' : '🙂平民（找出词不一样的人，别说太直白，卧底在偷听）'}\n` +
      `第 ${st.round}/${st.maxRounds} 轮 · 存活 ${L.alive(st).length} 人${me.alive ? '' : ' · 你已出局（旁观）'}\n座位：${seats}`;
  }
  const recentLog = () => log.slice(-28).join('\n');
  let cardsShown = null;

  async function afterHuman(lines) {
    pending = ''; lines.forEach(push);
    await runAI();
    const out = pending; pending = ''; return { text: out };
  }

  return {
    async view() {
      const me = st.players[0];
      let text = `${header()}\n\n【牌桌记录】\n${recentLog()}`;
      if (st.phase === 'over') return { text: text + '\n\n游戏结束。', actions: [] };
      if (st.phase === 'describe' && L.pendingDescriber(st) === 0) {
        cardsShown = L.playerCards(st);
        const acts = cardsShown.map((c, i) => ({ id: 'c' + i, label: (c.echo ? '[↩ 附和别人说过的] ' : c.bold ? '[🎲 大胆推测平民词] ' : '') + '「' + c.text + '」' }));
        acts.push({ id: 'own', label: '自己写一句描述（写在 free 里）' });
        return { text: text + `\n\n轮到你描述「${me.word}」：选一张卡，或自己写一句。卡片不一定都适合你的词——自己判断。`, actions: acts, free: 'own 需要在 free 里写 ≤15 字的描述，不能出现词本身' };
      }
      if (st.phase === 'discuss' && L.pendingTalker(st) === 0) {
        const acts = L.alive(st).filter(p => p.id !== 0).map(p => ({ id: 's' + p.id, label: `我怀疑${p.name}` }));
        acts.push({ id: 'none', label: '先不表态' });
        return { text: text + '\n\n讨论：你最怀疑谁？你的表态会影响 AI 的判断——也会让被你点名的人记仇。', actions: acts };
      }
      if (st.phase === 'vote' && me.alive && L.voters(st).includes(0)) {
        const r = L.cur(st);
        const acts = L.voteCandidates(st, 0).map(id => ({ id: 'v' + id, label: `投 ${nm(id)}` }));
        return { text: text + '\n\n' + (r.pk ? `平票加赛：在 ${r.pk.map(nm).join('、')} 中再投一次` : '投票：投出你认为的卧底') + (st.round === 1 && !r.pk ? '（试探票，不淘汰）' : ''), actions: acts };
      }
      if (st.phase === 'guess' && st.spyId === 0) {
        return { text: text + '\n\n你被投出了——猜平民词翻盘！', actions: st.guessOptions.map((w, i) => ({ id: 'g' + i, label: `猜「${w}」` })) };
      }
      return { text, actions: [{ id: 'wait', label: '继续' }], trivial: true };
    },
    async act({ id, free }) {
      const me = st.players[0];
      if (st.phase === 'describe' && L.pendingDescriber(st) === 0) {
        let d;
        if (id === 'own') {
          freeStats.n++;
          const c = L.classifyText(st, 0, free);
          if (!c.ok) { freeStats.rejected++; return { text: '提示：' + c.err }; }
          d = { attrId: c.attrId, text: c.text, side: c.side, c: c.c };
          if (c.side === 'X' && isCloud) {
            const r = await cloud(L.buildJudgePrompt(st, c.text), { temperature: 0.2, max_tokens: 60 }).catch(() => ({ ok: false }));
            const j = r && r.ok ? L.parseJudge(st, r.text, c.text) : null;
            if (j) { d = j; freeStats.judged++; } else freeStats.unmatched++;
          } else if (c.side === 'X') freeStats.unmatched++; else freeStats.matched++;
        } else {
          const m = /^c(\d+)$/.exec(id || ''); const c = m && cardsShown && cardsShown[+m[1]];
          if (!c) return { text: '提示：没有这张卡' };
          d = { attrId: c.attrId, text: c.text };
        }
        const rec = L.commitDescribe(st, 0, d, 'human');
        return afterHuman([`你：「${rec.text}」`]);
      }
      if (st.phase === 'discuss' && L.pendingTalker(st) === 0) {
        const s = id === 'none' ? null : +(String(id).slice(1));
        if (s != null && (!st.players[s] || !st.players[s].alive || s === 0)) return { text: '提示：不能指认这个人' };
        const rec = L.commitTalk(st, 0, { suspect: s, line: s != null ? '我怀疑' + nm(s) + '。' : '我先听听。' }, 'human');
        return afterHuman([`你：${rec.line}`]);
      }
      if (st.phase === 'vote' && me.alive && L.voters(st).includes(0)) {
        const v = +(String(id).slice(1));
        if (!L.voteCandidates(st, 0).includes(v)) return { text: '提示：不能投这个人' };
        const res = L.castVotes(st, v); lastVotes = res.votes;
        return afterHuman(voteText(res));
      }
      if (st.phase === 'guess' && st.spyId === 0) {
        const w = st.guessOptions[+(String(id).slice(1))];
        if (!w) return { text: '提示：没有这个选项' };
        L.commitGuess(st, w, 'human');
        return afterHuman([`你猜平民词：「${w}」${st.guess.correct ? '——猜中了！' : '——猜错了。'}`]);
      }
      await runAI(); const out = pending; pending = ''; return { text: out };
    },
    get over() { return st.phase === 'over'; },
    result() {
      const me = st.players[0], win = st.phase === 'over' && ((st.winner === 'spy') === (me.role === 'spy'));
      let text = `${win ? '你赢了' : '你输了'}（你是${me.role === 'spy' ? '卧底' : '平民'}）：${st.endReason}。平民词「${st.civWord}」/卧底词「${st.spyWord}」，卧底是${nm(st.spyId)}。`;
      if (st.phase === 'over') {
        const rv = L.reveal(st);
        text += '\nAI 们的心里话：' + rv.map(a => `${a.name}（${a.role === 'spy' ? '卧底' : '平民'}）${a.onYou ? '：' + a.onYou : ''}${a.spyNote ? '；' + a.spyNote : ''}${a.thoughts.length ? '；念头：' + a.thoughts.slice(-2).join(' / ') : ''}`).join('\n');
      }
      return { win, score: win ? 1 : 0, text,
        metrics: { role: me.role, rounds: st.round, humanOut: !me.alive, spyCaughtRound: (st.rounds.find(r => r.eliminated === st.spyId) || {}).n || null,
          winner: st.winner, sources, freeText: freeStats, pair: st.civWord + '/' + st.spyWord } };
    },
    carry() { return { games: (carry?.games || 0) + 1, lastRole: st.players[0].role, lastWin: st.phase === 'over' && ((st.winner === 'spy') === (st.players[0].role === 'spy')) }; },
  };
}

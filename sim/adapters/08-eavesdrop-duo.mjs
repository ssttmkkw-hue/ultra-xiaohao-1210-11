// 08 隔墙有耳 · 文字化 UI 适配器（条件：model 本地 AI（网页默认）/ cloud 云端 LLM 出题/猜题/窃听者台词，数值本地仲裁）
import { require } from '../lib.mjs';
const L = require('../prototypes/08-eavesdrop-duo/logic.js');

export const meta = {
  id: '08-eavesdrop-duo', title: '隔墙有耳',
  // 第三轮：一句话目标 + 教程关（条件 tut：第 1 局是 3 轮教程，第 2 局是正式 8 轮）。第二轮长说明见 git 历史。
  rules: '06 默契频道的进阶版：你和 AI 队友轮流给词猜位置，但墙那边的窃听者也听得到、也在猜，你们要比它猜得准。',
  conditions: { tut: '第三轮：第 1 局为 3 轮教程关（预置一个暗号、每轮一句引导），第 2 局起正式局；AI 同 model', model: '本地 AI：队友用跨局模型 + 暗号本出题/猜题，窃听者只用公开信息（网页默认）', cloud: '云端 LLM：队友出题/猜题、窃听者台词由 LLM 生成，数值由本地仲裁校验' },
  defaultCondition: 'model',
};
const MATES = ['wen', 'yan', 'mo'];

export async function createSession({ seed, condition = 'model', carry, cloud, gameNo }) {
  const tutorial = condition === 'tut' && gameNo === 1;
  const mate = tutorial ? 'wen' : carry?.mate || MATES[seed % 3];
  const eaves = carry?.eaves || 'feng';
  const G = L.newGame({ seed, mate, eaves, carry: carry?.c || null, tutorial });
  const tip = () => G.tutorial ? `\n💡 ${L.TUTORIAL[G.round] || ''}` : '';
  const firstReal = condition === 'tut' && gameNo === 2;
  const sources = [];
  let phase = 'start', fb = '', hand = [];
  const useCloud = condition === 'cloud';
  async function eavesTurn() {
    const local = L.eavesGuessLocal(G);
    let v = null, src = 'local';
    if (useCloud) { const r = await cloud(L.buildEavesPrompt(G, local), { temperature: 0.8, max_tokens: 160 }); v = r.ok ? L.parseEaves(G, r.text, local) : null; src = v ? 'cloud' : 'fallback'; }
    L.setEaves(G, v || local, src); sources.push('eaves:' + src);
  }
  async function begin() {
    if (G.cur.type === 'mate') {
      let c = null, src = 'local';
      if (useCloud) { const r = await cloud(L.buildMateCluePrompt(G), { temperature: 0.8, max_tokens: 160 }); c = r.ok ? L.parseMateClue(G, r.text) : null; src = c ? 'cloud' : 'fallback'; }
      L.setClue(G, c || L.mateClueLocal(G), src); sources.push('clue:' + src);
      await eavesTurn();
      phase = 'guess';
    } else phase = 'pick';
  }
  await begin();
  const hud = () => (G.tutorial ? '【教程关】' : '') + `第 ${G.cur.n}/${G.cfg.rounds} 轮 · 比分 我方 ${G.scoreT} : ${G.scoreE} 窃听者「${G.E.name}」（目标：我方 ≥${G.cfg.goal} 且领先）· 队友 ${G.P.name}（${G.P.tag}）\n队友说：${L.describeMate(G)}` +
    (L.eavesNotes(G).length ? `\n窃听者的公开笔记：${L.eavesNotes(G).join('；')}` : '');
  const specTxt = () => `刻度：${G.cur.spec.l} 0 ←→ 100 ${G.cur.spec.r}`;
  const bookTxt = () => {
    const bo = L.bookOptions(G);
    if (!bo.length) return '暗号本（本刻度）：空';
    return '暗号本（本刻度，只有你和队友知道）：' + bo.map(o => `「${o.w}」=${o.pos}${o.coined ? '(自造)' : ''}${o.e.s === 'seen' ? '[本局已被窃听者听过]' : o.e.s === 'dossier' ? '[在窃听者小本本里]' : ''}`).join('，');
  };
  function reveal(rec) {
    phase = 'reveal';
    const res = rec.stolen ? `被窃听者抢走 +${rec.pE}` : rec.pT ? `我方 +${rec.pT}` : '谁都没中';
    fb = `揭晓：「${rec.word}」目标 ${rec.target}，${rec.type === 'mate' ? '你' : G.P.name}猜 ${rec.guess}（差 ${rec.dT}），窃听者 ${rec.eGuess}（差 ${rec.dE}）→ ${res}。比分 ${G.scoreT}:${G.scoreE}\n${G.P.name}：${rec.mateLine}\n${G.E.name}：${rec.eLine}`;
    return { text: fb };
  }
  return {
    async view() {
      const cur = G.cur;
      if (phase === 'guess') {
        return { text: `${hud()}\n${specTxt()}\n${G.P.name}出题：「${cur.clue.word}」 —— ${G.P.name}：${cur.clue.line || ''}\n窃听者${G.E.name}（已公开猜 ${cur.eaves.guess}）：${cur.eaves.line}\n${bookTxt()}` + tip() + (G.round === 0 && !G.tutorial && firstReal ? '\n💡 正式局 8 轮：你的猜测必须比窃听者更接近目标才得分（打平算它的）。' : ''),
          actions: [{ id: 'guess', label: '把指针拨到某个位置并锁定（在 free 里写 0~100 的整数）' }], free: 'guess 需要在 free 里写数字 0~100' };
      }
      if (phase === 'pick') {
        const bo = L.bookOptions(G);
        hand = cur.hand.map(w => ({ w, t: `词卡「${w}」（公认意思，窃听者也懂）` })).concat(bo.map(o => ({ w: o.w, t: `暗号本「${o.w}」= ${o.pos}${o.coined ? '（自造词）' : ''}${o.e.s === 'seen' ? '⚠本局已被窃听者听过' : o.e.s === 'dossier' ? '⚠在窃听者小本本里' : '（窃听者没听过）'}` })));
        const acts = hand.map((h, i) => ({ id: 'w' + i, label: h.t }));
        acts.push({ id: 'own', label: '自造一个词（写在 free 里；第一次队友也不懂，揭晓后成为暗号）' });
        return { text: `${hud()}\n${specTxt()}\n轮到你出题。目标在 ${cur.target}（只有你看得到）。给一个词，让队友拨到这里，又别让窃听者猜中。` + tip(), actions: acts, free: 'own 需要在 free 里写一个词（≤8 字，不能含数字或刻度两端的字）' };
      }
      if (phase === 'guessed') {
        return { text: `${hud()}\n${specTxt()}\n你说了「${cur.clue.word}」（目标 ${cur.target}）\n窃听者${G.E.name}：${cur.eaves.line}\n${G.P.name}：${G.cur.mateMeta.thought || ''} 我猜 ${cur.guess}。`, actions: [{ id: 'reveal', label: '揭晓' }], trivial: true };
      }
      if (phase === 'reveal') return { text: fb, actions: [{ id: 'next', label: G.round + 1 < G.cfg.rounds ? '下一轮 →' : '看结果' }], trivial: true };
      return { text: '游戏结束', actions: [{ id: 'next', label: '结束' }], trivial: true };
    },
    async act({ id, free }) {
      const cur = G.cur;
      if (phase === 'guess') {
        const n = parseInt(String(free).match(/-?\d+/)?.[0], 10);
        if (isNaN(n)) return { text: '请在 free 里写一个 0~100 的数字' };
        return reveal(L.finishRound(G, Math.max(0, Math.min(100, n))));
      }
      if (phase === 'pick') {
        let w = null;
        if (id === 'own') w = String(free || '').trim();
        else w = hand[+String(id).slice(1)]?.w;
        if (!w) return { text: '没有选中有效的词' };
        const cl = L.resolveClue(G, w, 'you');
        if (cl.error) return { text: cl.error };
        L.setClue(G, cl, 'player');
        await eavesTurn();
        const local = L.mateGuessLocal(G);
        let v = null, src = 'local';
        if (useCloud) { const r = await cloud(L.buildMateGuessPrompt(G), { temperature: 0.6, max_tokens: 140 }); v = r.ok ? L.parseMateGuess(G, r.text, local) : null; src = v ? 'cloud' : 'fallback'; }
        const g = v || local; L.setMateGuess(G, g.guess, src, g); sources.push('guess:' + src);
        const pre = `你说出「${cl.word}」。${cl.kind === 'coin' ? '（新词，队友第一次听）' : ''}\n窃听者${G.E.name}先猜：${cur.eaves.line}\n${G.P.name}：${g.thought || ''} 我猜 ${cur.guess}。\n`;
        const rv = reveal(L.finishRound(G)); fb = pre + rv.text;
        return { text: fb };
      }
      if (phase === 'guessed') return reveal(L.finishRound(G));
      if (phase === 'reveal') {
        L.nextRound(G);
        if (G.over && G.tutorial) { phase = 'over'; return { text: `教程完成：我方 ${G.scoreT} : ${G.scoreE} 窃听者。记住三件事：① 窃听者先猜，打平算它的；② 暗号本里的词它没听过；③ 同一招一局里用第二次，它已经听过了。下一局是正式的 8 轮。` }; }
        if (G.over) { phase = 'over'; const r = G.result; return { text: `结束：${r.grade} ${r.title} · 我方 ${r.scoreT} : ${r.scoreE} 窃听者 ${r.win ? '✅赢' : '❌输'}\n${G.P.name}：${L.describeMate(G)}下局我还记得。` }; }
        await begin(); return { text: '' };
      }
      return { text: '' };
    },
    get over() { return phase === 'over'; },
    result() {
      const r = G.result || {};
      const h = G.history;
      return { win: !!r.win, score: G.scoreT, tutorial: G.tutorial, text: (G.tutorial ? '【教程关】' : '') + `${r.grade || '?'} 我方 ${G.scoreT} : ${G.scoreE} 窃听者（${r.win ? '赢' : '输'}），队友${G.P.name}，窃听者${G.E.name}`,
        metrics: { scoreE: G.scoreE, stolen: h.filter(x => x.stolen).length, sources, mate, eaves,
          youKinds: { lex: h.filter(x => x.type === 'you' && x.kind === 'lex').length, book: h.filter(x => x.type === 'you' && x.kind === 'book').length, coin: h.filter(x => x.type === 'you' && x.kind === 'coin').length },
          book: Object.keys(G.carry.book).length } };
    },
    carry() { return { mate, eaves, c: L.carryOut(G) }; },
  };
}

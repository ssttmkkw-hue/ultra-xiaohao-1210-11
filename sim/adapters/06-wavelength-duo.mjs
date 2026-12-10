// 06 默契频道 · 文字化 UI 适配器（三种 AI 条件：rule 完全规则 / model 玩家建模 / cloud 云端 LLM+本地模型融合）
import { require } from '../lib.mjs';
const L = require('../prototypes/06-wavelength-duo/logic.js');

export const meta = {
  id: '06-wavelength-duo', title: '默契频道',
  // 第三轮（A4 60 秒上手）：玩法说明只剩一句目标，其余规则在第一次用到时出现在界面上（渐进披露）。第二轮的长说明见 git 历史。
  rules: '你和 AI 队友轮流出题：一方给一个词，另一方把指针拨到 0~100 刻度上的位置。8 轮凑够目标分就赢。',
  conditions: { rule: '完全规则 AI：按自己固定的词感出题/猜题，不学习玩家', model: '玩家建模 AI：在线学习玩家的刻度偏差并跨局保留（网页默认）', cloud: '云端 LLM 出题/猜题（可用词库外的词），猜测与本地模型融合' },
  defaultCondition: 'model',
};
const PERS = ['wen', 'yan', 'mo', 'jing'];

export async function createSession({ seed, condition = 'model', carry, cloud }) {
  // 条件可带版本后缀：model@v2 = 第二轮配置（对照用）；默认第三轮配置 v3
  const [cond0, ver] = String(condition).split('@'); condition = cond0;
  const persona = carry?.persona || PERS[seed % PERS.length];
  // model@v3fixed：第三轮的一切改动保留，只关掉自适应目标/频段（固定标准频段、目标 22）——研究报告 02 的 H1 实验
  // model@v3 = 第三轮单局版（无搭档季），第四轮 A 的对照组
  // 第五轮：默认 v5（两局同向才调目标）；model@v4 = 第四轮搭档季（每局都调），第五轮 B 的对照组
  const cfgX = ver === 'v2' ? L.CFG_V2 : ver === 'v3' ? L.CFG_V3 : ver === 'v4' ? L.CFG_V4 : ver === 'v3fixed' ? Object.assign({}, L.CFG_V3, { adaptive: false, goal: 22, bands: L.CFG_V2.bands, levelName: '标准频段' }) : undefined;
  const G = L.newGame({ seed, persona, modeling: condition !== 'rule', model: carry?.M || undefined, cfg: cfgX });
  const sources = [];
  let phase = 'start'; // start → (ai: clue → guess) / (player: pick → [pick2] → guessed) → reveal
  let fb = '';
  async function aiClue() {
    let clue = null, src = 'local';
    if (condition === 'cloud') {
      const r = await cloud(L.buildCluePrompt(G), { temperature: 0.8, max_tokens: 150 });
      clue = r.ok ? L.parseClue(G, r.text) : null; src = clue ? 'cloud' : 'fallback';
    }
    clue = clue || L.aiClueLocal(G);
    L.setAIClue(G, clue, src); sources.push(src);
    G.cur.line = clue.line;
  }
  async function aiGuess() {
    const local = L.aiGuessLocal(G);
    let v = null, src = 'local';
    if (condition === 'cloud') {
      const r = await cloud(L.buildGuessPrompt(G), { temperature: 0.6, max_tokens: 120 });
      v = r.ok ? L.parseGuess(G, r.text, local) : null; src = v ? 'cloud' : 'fallback';
    }
    const g = v || local; L.setAIGuess(G, g.guess, src, g); sources.push(src);
    G.cur.thought = g.thought;
  }
  async function begin() {
    if (G.cur.type === 'ai') { await aiClue(); phase = 'guess'; } else phase = 'pick';
  }
  await begin();
  const isV3 = ['v3', 'v4', 'v5'].includes(G.cfg.name); // 第五轮：漏了 v5 会让第一局失去渐进引导（第五轮自查发现并修正）
  const isV4 = !!G.cfg.season;
  const firstGame = isV3 && G.stage === 1;
  const hud = () => isV3
    ? (isV4 ? `搭档季 第 ${G.seasonGame}/${L.SEASON_LEN} 局 · ` : '') + `第 ${G.cur.n}/8 轮 · 分数 ${G.score} / 目标 ${G.cfg.goal}（${G.cfg.levelName}：${L.bandsText(G.cfg)}）· 队友 ${G.P.name}（${G.P.tag}）` + (G.stage >= 2 ? ` · 技能卡：追问×${G.cards.ask} 对表×${G.cards.band}` : '')
    : `第 ${G.cur.n}/8 轮 · 分数 ${G.score}（目标 22）· 队友 ${G.P.name}（${G.P.tag}；${G.P.learnTag}）· 默契度 ${G.M.sync} · 技能卡：追问×${G.cards.ask} 对表×${G.cards.band}`;
  const specTxt = () => `刻度：${G.cur.spec.l} 0 ←→ 100 ${G.cur.spec.r}` + codeBar();
  // 首次出现某类界面时的一句话引导（渐进披露）
  const seen = new Set();
  const coach = (k, t) => { if (!firstGame || seen.has(k)) return ''; seen.add(k); return '\n💡 ' + t; };
  const unlockMsg = isV3 && G.stage === 2 ? '\n🔓 新解锁：技能卡「追问」（多要/多给一个词）和「对表」（看它的把握，帮它挪 8 格），每局各 1 张。' : '';
  const note = rec => isV3 ? L.roundNote(G, rec) : L.describeModel(G.M, G.cfg, G.cur.spec, '你');
  const codeBar = () => { const cs = G.cur?.codes || []; return cs.length ? '\n🔐 老刻度 · 你们在这条刻度上的暗号：' + cs.map(c => `「${c.w}」=${c.pos}` + (c.ok ? (c.fresh ? `(+${c.fresh})` : '(用烂了)') : `(候选 ${c.n}/${G.cfg.codeNeed})`)).join('、') : ''; };
  const codeNotes = () => G.cur.clues.filter(c => c.isCode || c.test).map(c => c.isCode ? `\n🔐 这是你们的暗号：「${c.word}」= ${c.codePos}` : `\n🔐 它在试用你教的暗号候选「${c.word}」（你教的是 ${c.codePos}）`).join('');
  // v4：季目标与复赛挑战（第 1 轮显示；挑战刻度出现的那一轮再提示一次）
  const seasonIntro = () => !isV4 ? '' : (G.seasonGame === 1 ? `\n🏆 ${L.SEASON_GOAL}` : '') + (G.challenge ? `\n🔁 ${G.challenge.text}` : '');
  const chNote = () => isV4 && G.challenge && G.cur.spec.id === G.challenge.spec && G.cur.type === G.challenge.kind ? `\n🔁 这就是复赛挑战的那条刻度（上局差 ${G.challenge.d} 格，目标 ≤ 8）。` : '';
  const seasonEnd = () => {
    const sa = G.result.season; if (!sa) return '';
    let t = `\n——「我对你的了解」（搭档季 第 ${sa.g}/${sa.len} 局）——\n` + L.knowledgeText(G.P, sa).map(x => '· ' + x).join('\n');
    const ch = G.challenge && G.challenge.result;
    if (G.challenge) t += `\n🔁 复赛挑战：${ch ? (ch.done ? `完成！这次误差 ${ch.d}` : `没完成（这次误差 ${ch.d}）`) : '这条刻度这局没出现'}`;
    if (sa.got.length) t += `\n🏅 新成就：${sa.got.map(a => a.name + '（' + a.desc + '）').join('、')}`;
    t += `\n季进度：赢 ${sa.wins}/${sa.g} 局 · 成就 ${sa.achCount}/${sa.achTotal}`;
    if (sa.ending) { const e = sa.ending; t += `\n🎬 季终结局「${e.title}」：${e.line}\n6 局里赢 ${e.wins} 局；它猜你的误差 ${e.uFrom}→${e.uTo} 格，你猜它的误差 ${e.rFrom}→${e.rTo} 格。下一局开始第 2 季（它会带着对你的记忆）。`; }
    else if (sa.challenge) t += `\n下一局 🔁 ${sa.challenge.text}`;
    return t;
  };
  const book = () => { const b = L.codeBook(G.M); return b.length ? '\n🔐 暗号本：' + b.map(c => `「${c.w}」(${c.l}↔${c.r})=${c.pos}${c.ok ? '' : ' 候选'}`).join('；') : ''; };
  return {
    async view() {
      const cur = G.cur;
      if (phase === 'guess') {
        const acts = [{ id: 'guess', label: '把指针拨到某个位置并确认（在 free 里写 0~100 的整数）' }];
        if (G.cards.ask && cur.clues.length === 1) acts.push({ id: 'ask', label: '用技能卡「追问」：让它再给一个词' });
        if (G.cards.band && !cur.band) acts.push({ id: 'band', label: '用技能卡「对表」：让它说把握度和修正方向' });
        const anc = isV3 ? '\n' + L.anchorText(G) : '';
        const tip = (cur.n === 1 ? unlockMsg + seasonIntro() : '') + chNote() + coach('guess', `${G.P.name}看得到目标，它给了一个词。把指针拨到你觉得「${cur.clues[0].word}」在这条刻度上的位置（0=${cur.spec.l}，100=${cur.spec.r}）。上面的参考词是它心里的位置，可以对照着拨。`);
        return { text: `${hud()}\n${specTxt()}${anc}\n${G.P.name}出题：「${cur.clues.map(c => c.word).join('」+「')}」${codeNotes()}\n${G.P.icon} ${cur.line || ''}` + (cur.band ? `\n🎚️ ${L.bandText(G)}` : '') + tip, actions: acts, free: 'guess 需要在 free 里写数字 0~100' };
      }
      if (phase === 'pick' || phase === 'pick2') {
        const hand = cur.hand.filter(h => !(cur.picked || []).includes(h.w));
        const acts = hand.map((h, i) => ({ id: 'w' + i, label: `词卡「${h.w}」 ${'★'.repeat(h.fam)}${isV3 ? `（${G.P.name}的尺子≈${h.v}）` : ''}${h.known ? '（它记得你上次用过）' : ''}${h.code != null ? `（🔐暗号=${h.code}）` : !isV3 && h.taught != null ? `（${G.P.name}的尺子≈${h.taught}）` : ''}` }));
        const extra = (cur.codes || []).filter(c => !cur.hand.some(x => x.w === c.w) && !(cur.picked || []).includes(c.w));
        extra.forEach((c, i) => acts.push({ id: 'c' + i, label: `用暗号${c.ok ? '' : '候选'}「${c.w}」（你们约定=${c.pos}）` }));
        this._codes = extra;
        acts.push({ id: 'own', label: isV3 && G.stage < 3 ? '自己写一个词（写在 free 里）' : '自己写一个词（写在 free 里；自创新词 = 教它一个暗号候选）' });
        if (phase === 'pick' && G.cards.ask) acts.push({ id: 'ask', label: '用技能卡「追问」：这轮你可以给两个词（「认识的词 + 自创新词」= 释义：它按认识的词猜，同时记下新词）' });
        this._hand = hand;
        const tip2 = chNote() + coach('pick', `现在反过来：目标只有你看得到。挑一个词让${G.P.name}猜。括号里是这个词在它尺子上的位置，★ 越多它越有把握你用这个词时指的就是那儿。`);
        return { text: `${hud()}\n${specTxt()}\n轮到你出题。目标在 ${cur.target}（只有你看得到）。` + tip2 + (phase === 'pick2' ? `\n已给第一个词「${cur.picked[0]}」，再选第二个词。` : '') + (cur.askOn && phase === 'pick' ? '\n（追问已开：这轮可以给两个词）' : ''), actions: acts, free: 'own 需要在 free 里写一个词' };
      }
      if (phase === 'guessed') {
        const b = cur.band;
        const notes = cur.clues.filter(c => c.note).map(c => c.note).join('；');
        let t = `${hud()}\n${specTxt()}\n你的线索：「${cur.clues.map(c => c.word).join('」+「')}」（目标 ${cur.target}）${notes ? '\n' + notes : ''}\n${G.P.icon} ${cur.thought || ''}`;
        const acts = [];
        if (b && b.guess != null) {
          t += `\n🎚️ ${L.bandText(G)}`;
          if (!b.nudged) acts.push({ id: 'nl', label: `帮它往${cur.spec.l}挪 8` }, { id: 'nr', label: `帮它往${cur.spec.r}挪 8` });
        } else {
          t += '\n它已经拨好了指针（未揭晓）。';
          if (G.cards.band) acts.push({ id: 'band', label: '用技能卡「对表」：先看它的猜测，帮它挪一次' });
        }
        acts.push({ id: 'reveal', label: '揭晓' });
        return { text: t, actions: acts };
      }
      if (phase === 'reveal') return { text: fb, actions: [{ id: 'next', label: G.round + 1 < 8 ? '下一轮 →' : '看结果' }], trivial: true };
      return { text: '游戏结束', actions: [{ id: 'next', label: '结束' }], trivial: true };
    },
    async act({ id, free }) {
      const cur = G.cur;
      if (phase === 'guess') {
        if (id === 'ask') { const c2 = L.askSecond(G); return { text: c2 ? `${G.P.name}补充了第二个词「${c2.word}」` : '不能用' }; }
        if (id === 'band') { L.useBand(G); return { text: `🎚️ ${L.bandText(G)}` }; }
        const n = parseInt(String(free).match(/-?\d+/)?.[0], 10);
        if (isNaN(n)) return { text: '请在 free 里写一个 0~100 的数字' };
        const rec = L.finishRound(G, Math.max(0, Math.min(100, n)));
        phase = 'reveal';
        fb = `揭晓：目标 ${rec.target}，你猜 ${rec.guess}，误差 ${rec.d}，+${rec.pts} 分${rec.bonus ? `（🔐暗号 +${rec.bonus}）` : ''}。\n${G.P.icon} ${rec.refl}\n${note(rec)}`;
        return { text: fb };
      }
      if (phase === 'pick' || phase === 'pick2') {
        if (id === 'ask' && phase === 'pick') { L.askSecond(G); cur.askOn = true; return { text: '追问已开：这轮可以给两个词。' }; }
        let w = null;
        if (id === 'own') w = String(free || '').trim();
        else if (id[0] === 'c') { w = this._codes?.[+id.slice(1)]?.w; }
        else { const h = this._hand?.[+id.slice(1)]; w = h?.w; }
        if (!w) return { text: '没有选中有效的词' };
        cur.picked = (cur.picked || []).concat([w]);
        if (cur.askOn && phase === 'pick') { phase = 'pick2'; return { text: `第一个词「${w}」。` }; }
        L.playerGiveClue(G, cur.picked);
        await aiGuess(); phase = 'guessed';
        return { text: `你给出「${cur.picked.join('」+「')}」，${G.P.name}正在拨指针……` };
      }
      if (phase === 'guessed') {
        if (id === 'band') { L.useBand(G); return { text: `🎚️ ${L.bandText(G)}` }; }
        if (id === 'nl' || id === 'nr') { L.nudge(G, id === 'nl' ? -1 : 1); return { text: `你帮它挪到了 ${cur.guess}` }; }
        const rec = L.finishRound(G); phase = 'reveal';
        fb = `揭晓：目标 ${rec.target}，${G.P.name}猜 ${rec.guess}，误差 ${rec.d}，+${rec.pts} 分${rec.bonus ? `（🔐暗号 +${rec.bonus}）` : ''}。\n${G.P.icon} ${rec.refl}\n${note(rec)}` + (G.M.trust < 1 ? `\n（它对你暗号的信任：${Math.round(G.M.trust * 100)}%）` : '');
        return { text: fb };
      }
      if (phase === 'reveal') {
        L.nextRound(G);
        if (G.over) { phase = 'over'; const r = G.result; return { text: `结束：${r.grade} ${r.title} · ${r.score}/${r.max}（目标 ${r.goal}）${r.win ? '✅' : '❌'} · 默契度 ${G.syncStart}→${G.M.sync}\n${G.P.icon} ${L.describeModel(G.M, G.cfg, null, '你')}（它会记住这些，下局继续用）${book()}` + (r.next ? `\n下一局：${r.next.levelName}，目标 ${r.next.goal}（${r.next.why}）` : '') + seasonEnd() }; }
        await begin(); return { text: '' };
      }
      return { text: '' };
    },
    get over() { return phase === 'over'; },
    result() {
      const r = G.result || {};
      const aiRounds = G.history.filter(h => h.type === 'ai'), plRounds = G.history.filter(h => h.type === 'player');
      const avg = a => a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : null;
      return { win: !!r.win, score: G.score, text: `${r.grade || '?'} ${G.score}/32 分（目标 ${G.cfg.goal}${G.cfg.levelName ? '·' + G.cfg.levelName : ''}）${r.win ? '赢' : '输'}，队友${G.P.name}`,
        metrics: { cfg: G.cfg.name, goal: G.cfg.goal, level: G.cfg.levelName || null, scoreR2Bands: G.history.reduce((t, h) => t + L.scoreOf(h.d, L.CFG_V2), 0), errWhenAIClues: avg(aiRounds.map(h => h.d)), errWhenPlayerClues: avg(plRounds.map(h => h.d)), sources, sync: G.M.sync, persona,
          season: G.result?.season ? { g: G.result.season.g, got: G.result.season.got.map(a => a.id), ach: G.result.season.achCount, challenge: G.challenge ? { kind: G.challenge.kind, done: G.challenge.result?.done ?? null } : null, ending: G.result.season.ending?.title || null, k: G.result.season.k } : null,
          bonus: G.history.reduce((t, h) => t + (h.bonus || 0), 0), codes: L.codeBook(G.M).filter(c => c.ok).length, codeCands: L.codeBook(G.M).filter(c => !c.ok).length,
          codeEvents: G.history.map(h => h.ev).filter(Boolean), trust: G.M.trust,
          actionProfile: { ownWords: plRounds.filter(h => !G.specs.find(s => s.id === h.spec).words.some(w => w.w === h.clues[0])).length, cards: G.history.flatMap(h => h.cards) } } };
    },
    carry() { return { persona, M: G.M }; },
  };
}

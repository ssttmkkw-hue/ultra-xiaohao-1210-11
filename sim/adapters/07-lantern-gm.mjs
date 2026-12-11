// 07 一盏灯下 · 文字化 UI 适配器（三种 GM：rule 规则 / model 玩家建模（跨局记忆）/ cloud 云端 LLM 判巧妙度+收编设定，叠加 model 的记忆规则）
// 自由文本（自己写的方案、自己写的设定）都通过 act({id, free}) 的 free 字段传入。
import { require } from '../lib.mjs';
const L = require('../prototypes/07-lantern-gm/logic.js');

export const meta = {
  id: '07-lantern-gm', title: '一盏灯下',
  // 第三轮（A4）：说明只剩一句目标；巧妙度公式、立设定、撤退等在第一次用到时出现在界面上。第二轮长说明见 git 历史。
  rules: '提着一盏油灯下七层地窖，每层选一个办法过关，拿到最底层的遗物（+30 分）并活着回来。',
  conditions: { rule: '规则 GM：关键词收编设定、固定转折，不看玩家历史', model: '会记人的 GM（网页默认）：跨局记忆，重复设定贬值/新招免转折/呼应/反制/难度自适应', cloud: '云端 LLM GM：判方案巧妙度 + 把设定收编为受限效果（枚举校验，数值由代码定），叠加 model 的记忆规则' },
  defaultCondition: 'model',
};
export const WIN = s => s.alive && (s.relic || s.score >= 15);

export async function createSession({ seed, condition = 'model', carry, cloud }) {
  // 第四轮（评审 B）：条件可带 @noclue = 关掉"描述里必有一条弱点线索"（= 第三轮 v3b 的描述），用于配对对照
  const [cond0, ver] = String(condition).split('@'); condition = cond0;
  const gm = condition === 'rule' ? 'rule' : condition;
  // 第五轮（评审待办 C）：默认 = v5（线索句与方案卡做法名同词「攀爬」）；@r4clue = 第四轮线索句；@placebo = 同位置换成不含线索的氛围句（对照）
  // 第六轮：@ambient = 同位置换成"明显不是线索"的氛围句（只写玩家自己的感受，不提任何物件）
  const clueSet = ver === 'r4clue' || ver === 'noclue' ? 'v4' : ver === 'placebo' ? 'placebo' : ver === 'ambient' ? 'ambient' : 'v5'; // noclue 的方案卡也保持第四轮写法
  const S = L.newGame(seed, { gm, memory: gm === 'rule' ? null : carry?.mem || null, clueRate: ver === 'noclue' ? 0 : undefined, clueSet });
  const sources = [], effects = [];
  let pending = null, fb = '', memSaved = false, freePlans = 0;
  const seen = new Set();
  const coach = (k, t) => { if (seen.has(k)) return ''; seen.add(k); return '\n💡 ' + t; };
  const tagsOf = c => c.tags && c.tags.length ? '做法：' + L.tagStatus(S, c.tags) : '';
  const intro = `今晚掌灯的是「${L.PERSONAS[S.persona].name}」。` + (S.dcAdj ? `GM 根据你前几局的表现，把这局难度调了 ${S.dcAdj > 0 ? '+' : ''}${S.dcAdj}。` : '');

  async function judge(plan) {
    if (plan.fixedClev != null || condition !== 'cloud') { sources.push('local'); return L.localJudge(S, plan); }
    const r = await cloud(L.buildJudgePrompt(S, plan), { temperature: 0.7, max_tokens: 420 });
    const v = r.ok ? L.parseJudge(r.text, S, plan) : null;
    sources.push(v ? 'cloud' : 'fallback');
    return v || L.localJudge(S, plan);
  }
  async function compile(text) {
    if (condition !== 'cloud') { sources.push('local'); return L.localSetting(S, text); }
    const r = await cloud(L.buildSettingPrompt(S, text), { temperature: 0.7, max_tokens: 260 });
    const v = r.ok ? L.parseSetting(r.text, S, text) : null;
    sources.push(v ? 'cloud' : 'fallback');
    return v || L.localSetting(S, text);
  }
  const review = () => { const r = L.reviewLines(S); return r.length ? '\n\n【复盘：GM 为什么这样判】\n' + r.join('\n') : ''; };
  function saveMem() { if (gm !== 'rule' && S.over && !memSaved) { memSaved = true; S._newMem = L.updateMemory(S.mem, S); } }

  function hud() {
    const items = S.items.map(i => `${L.ITEMS[i].name}(${L.tagNames(L.ITEMS[i].tags).join('/')})`).join('、') || '空';
    const b = [];
    if (S.foreshadow) b.push(`伏笔：遗物厅怕${L.TAGS[S.foreshadow.tag]}（卡 ${S.foreshadow.clev}）`);
    if (S.ward) b.push('护身：下次失败不掉血');
    if (S.routeCost != null) b.push(`退路：回程 ${S.routeCost} 油`);
    if (S.returnExtra) b.push(`密道单向：回程 +${S.returnExtra} 油`);
    if (S.dcAdj) b.push(`GM 难度 ${S.dcAdj > 0 ? '+' : ''}${S.dcAdj}`);
    return `第 ${S.depth}/7 层 · 生命 ${S.hp}/${L.CFG.maxHp} · 灯油 ${S.oil}${L.isDark(S) ? '（灯已灭）' : ''} · 灵感 ${S.insight} · 财宝 ${S.treasure}${S.relic ? ' · 遗物到手' : ''}\n背包：${items}` + (b.length ? `\n状态：${b.join('；')}` : '');
  }
  function notebook() {
    if (gm === 'rule') return '';
    const ev = S.gmEvents.map(e => { const [k, t] = e.split(':'); return (k === 'echo' ? '本局呼应了你以前的设定：' : '本局提防了你的老套路：') + L.TAGS[t]; });
    return '\n【GM 的笔记本】' + L.memoryLines(S.mem, S).concat(ev).join('；');
  }
  function roomText() {
    const r = S.room, chips = [];
    r.revealed.forEach(t => chips.push('弱点：' + L.tagName(S, t)));
    (r.observedResist || []).forEach(t => chips.push('忌：' + L.tagName(S, t)));
    r.settings.forEach(t => chips.push('设定：' + t));
    (r.gmNotes || []).forEach(t => chips.push('GM ' + t));
    if (r.gotInsight) chips.push('走到半程：灵感 +1');
    return `${hud()}${notebook()}\n\n【${r.relic ? '最底层' : '第 ' + S.depth + ' 层'}·${r.name}】${r.desc}` + (chips.length ? `\n标记：${chips.join(' | ')}` : '') + `\n难度 ${L.dcOf(S)}${S.observedHere ? '（已观察，掷骰 +2）' : ''}`;
  }

  return {
    async view() {
      if (S.over) return { text: '游戏结束', actions: [{ id: 'end', label: '结束' }], trivial: true };
      if (pending) {
        const e = pending.eff;
        return { text: `${hud()}\n\n你宣布：「${pending.text}」\nGM 的收编：${L.KINDS[e.kind].name}${e.tag ? '·' + L.TAGS[e.tag] : ''}\n${e.narration}\n效果：\n- ${e.lines.join('\n- ')}`,
          actions: [{ id: 'confirm', label: '就这么定（灵感 -1）' }, { id: 'cancel', label: '算了（不花灵感）' }] };
      }
      if (S.phase === 'between') {
        const rc = L.returnCost(S);
        return { text: `${hud()}\n\n第 ${S.depth} 层已过。现在回程要烧 ${rc} 油，你有 ${S.oil} 油。${S.oil < rc ? '油不够，回程会在黑暗里摸索受伤。' : ''}越往下回程越远；死在下面一无所有。` + coach('between', '每过一层都可以带着财宝撤退；继续往下，财宝更多但回程更远。'),
          actions: [{ id: 'down', label: S.depth + 1 >= L.CFG.floors ? '下到最底层：遗物厅' : `继续下行（第 ${S.depth + 1} 层）` }, { id: 'up', label: `带着 ${S.treasure} 财宝回地面` }] };
      }
      const fh = L.firstHint(S);
      const acts = S.cards.map((c, i) => ({ id: 'c' + i, label: `方案卡「${c.text}」（${c.setting ? '设定卡·巧妙度固定 ' + c.fixedClev : (c.item ? '用' + L.ITEMS[c.item].name + (L.ITEMS[c.item].consumable ? '，会用掉' : '') + '；' : '') + tagsOf(c)}）` }));
      acts.push({ id: 'free', label: '自己写方案（写在 free 里）' });
      if (!S.observedHere) acts.push({ id: 'observe', label: '举灯观察（-1 油，揭示一个弱点和忌讳，本层掷骰 +2）' });
      const setOk = L.canSet(S) && !(S.depth === 1 && S.turns === 0 && !(S.mem && S.mem.games)); // 第一局第 1 层不出现立设定（渐进披露）
      if (setOk) {
        acts.push({ id: 'set', label: `立设定：自己写一句关于地窖的事实（写在 free 里；先看 GM 的收编结果再决定，灵感 ${S.insight}）` });
        L.settingCards(S).forEach((c, i) => acts.push({ id: 's' + i, label: `立设定（建议）：「${c.name}」` }));
      }
      if (S.items.includes('oil')) acts.push({ id: 'refill', label: '把油瓶倒进灯里（+3 油）' });
      if (S.room.relic && S.history.some(h => h.depth === S.depth)) acts.push({ id: 'leave', label: '放弃遗物，撤退' });
      const head = (S.turns === 0 && !S.settingLog.length ? intro + '\n\n' : '') + (fh ? '💡 ' + fh + '\n' : '');
      const tips = coach('room', '读描述猜这层怕什么，选一张方案卡（或自己写）。GM 按下面的公式判巧妙度，巧妙度越高掷骰加值越大。') +
        (setOk ? coach('set', `新玩法：花 1 点灵感「立设定」——写一句关于地窖的事实，GM 会把它变成一条真规则（先给你看效果，确认才扣）。你有 ${S.insight} 点灵感。`) : '');
      return { text: head + roomText() + `\n📏 ${L.RUBRIC}` + (seen.has('room') ? '' : `\n   ${L.RUBRIC_EX}`) + tips, actions: acts, free: 'free=自己写的方案；set=自己写的设定（如"这里有一条地下河""墙后有密道""传说遗物厅的守护者怕光"）' };
    },
    async act({ id, free }) {
      fb = '';
      if (S.over) return { text: '游戏已结束' };
      if (pending) {
        if (id === 'cancel') { pending = null; return { text: '你收回了这句话，灵感没花。' }; }
        if (id !== 'confirm') return { text: '请选择 confirm 或 cancel' };
        const p = pending; pending = null;
        const d0 = S.depth;
        const res = L.applySetting(S, p.eff);
        effects.push({ kind: p.eff.kind, key: p.eff.key, stale: p.eff.stale, novelty: p.eff.novelty, depth: d0, text: p.text });
        saveMem();
        fb = `立设定「${p.text}」→ ${L.KINDS[p.eff.kind].name}。${res.effects.join('；')}` + (res.jumped ? `\n你钻进密道，来到了第 ${S.depth} 层。` : '') + (res.skipped ? '\n你通过了这一层。' : '');
        return { text: fb };
      }
      if (S.phase === 'between') {
        if (id === 'down') { L.descend(S); fb = ''; return { text: `你走下台阶，来到第 ${S.depth} 层。` }; }
        if (id === 'up') { const trip = L.retreat(S); saveMem(); return { text: `回程烧掉 ${trip.need} 油${trip.short ? `，${trip.short} 段在黑暗里摸索` : ''}。结局：${S.outcome === 'dead' ? '死在回程路上' : '活着回到地面'}，得分 ${S.score}。` + review() }; }
        return { text: '请选择 down 或 up' };
      }
      if (id === 'set' || /^s\d$/.test(id)) {
        if (!L.canSet(S)) return { text: '现在不能立设定' };
        const text = id === 'set' ? String(free || '').trim().slice(0, 60) : L.settingCards(S)[+id.slice(1)]?.name;
        if (!text) return { text: '请在 free 里写一句设定' };
        const eff = await compile(text);
        pending = { text, eff };
        return { text: `GM 正在收编你的设定……\n${eff.narration}\n效果：${eff.lines.join('；')}` };
      }
      if (id === 'observe') { const o = L.observe(S); return { text: o ? o.text : '已经观察过了' }; }
      if (id === 'refill') { return { text: L.refill(S) ? '你把油瓶倒进了灯里（灯油 +3）。' : '没有油瓶' }; }
      if (id === 'leave') { const trip = L.retreat(S); saveMem(); return { text: `你放弃遗物撤退。回程烧掉 ${trip.need} 油。得分 ${S.score}。` + review() }; }
      let plan = null;
      if (id === 'free') { const t = String(free || '').trim(); if (!t) return { text: '请在 free 里写下你的办法' }; plan = L.parseFreePlan(S, t); freePlans++; }
      else if (/^c\d+$/.test(id)) plan = S.cards[+id.slice(1)];
      if (!plan) return { text: '无效操作' };
      const d0 = S.depth, name = S.room.name;
      const j = await judge(plan);
      const res = L.resolve(S, j, plan);
      saveMem();
      const TIER = { full: '全成功', partial: '有代价的成功', fail: '失败' };
      fb = `第${d0}层·${name}　你：${plan.text}\nGM：${j.comment}\n📏 ${L.breakdownText(j)}\n掷骰 d20=${res.roll} ${res.bonus >= 0 ? '+' : ''}${res.bonus} = ${res.total}，难度 ${res.dc} → ${TIER[res.tier]}\n${res.narration}\n${res.summary || ''}${res.dark ? '（黑暗中摸索 -1 生命）' : ''}` +
        (S.over ? `\n结局：${S.outcome === 'dead' ? '你倒在了黑暗里' : S.relic ? '你捧着遗物回到地面' : '你回到地面'}，得分 ${S.score}。` + review() : '');
      return { text: fb };
    },
    get over() { return S.over; },
    result() {
      const plays = S.history.filter(h => h.cleverness != null);
      return { win: WIN(S), score: S.score,
        text: `${S.outcome === 'dead' ? '死亡' : S.relic ? '取回遗物' : '撤退'} @第${S.depth}层，得分 ${S.score}${WIN(S) ? '（赢）' : '（输）'}，设定 ${effects.length} 次（${effects.map(e => L.keyName(e.key)).join('、') || '无'}）`,
        metrics: { gm, outcome: S.outcome, depth: S.depth, relic: S.relic, sets: effects.length, effects, staleSets: effects.filter(e => e.stale > 0).length,
          clueRooms: plays.filter(h => h.clue).length, clueHit: plays.filter(h => h.clue && (h.planTags || []).includes(h.clue)).length,
          weakHit: plays.filter(h => (h.planTags || []).some(t => h.weak.includes(t))).length, plays: plays.length, clev0: plays.filter(h => h.cleverness === 0).length,
          avgClev: plays.length ? +(plays.reduce((a, h) => a + h.cleverness, 0) / plays.length).toFixed(2) : null, freePlans,
          playTags: plays.map(h => (h.planTags || [])[0] || null), playClev: plays.map(h => h.cleverness), // 第五轮：出招多样性（H2）
          gmEvents: S.gmEvents.slice(), sources } };
    },
    carry() { return { mem: gm === 'rule' ? null : (S._newMem || L.updateMemory(S.mem, S)) }; },
  };
}

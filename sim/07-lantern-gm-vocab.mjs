// 07 一盏灯下 · 第五轮（评审待办 C）：线索词与方案卡做法名同词（所见即所用）的静态审计 + 安慰剂句审计
// (1) CLUES5：每句必须含「做法名」（与方案卡同词同写法）、含该弱点的线索词、不含该房间忌讳的线索词、不含本房间以外做法的线索词
// (2) PLACEBO：不含任何做法的线索词或做法名；长度与线索句相近（安慰剂只差"信息"，不差"多一句描写"）
// (3) 同种子配对检查：v4 / v5 / placebo 三种线索集下，房间序列、修饰、方案卡完全相同，只有描述末尾那一句不同
// 运行：node sim/07-lantern-gm-vocab.mjs → research/data/07-lantern-gm-vocab.json
import { saveData, mean } from './lib.mjs';
import { L } from './07-lantern-gm-lib.mjs';
const all = L.ROOMS.concat(L.RELIC_ROOMS);
const a = { sentences: 0, hasName: 0, hasClueWord: 0, resistHit: [], otherHit: [], placebo: 0, placeboClean: 0, placeboDirty: [], lenClue5: [], lenClue4: [], lenPlacebo: [] };
for (const r of all) {
  for (const t of r.weak) {
    const c = L.CLUES5[r.id]?.[t]; if (!c) continue;
    a.sentences++;
    if (c.includes('「' + L.TAGS[t] + '」')) a.hasName++;
    if (L.clueTagsIn(c, [t]).length) a.hasClueWord++;
    const res = L.clueTagsIn(c, r.resist); if (res.length) a.resistHit.push(`${r.id}.${t}:${res}`);
    const oth = L.clueTagsIn(c).filter(x => x !== t && !r.weak.includes(x)); if (oth.length) a.otherHit.push(`${r.id}.${t}:${oth}`);
    a.lenClue5.push(c.length); a.lenClue4.push(L.CLUES[r.id][t].length);
  }
  const p = L.PLACEBO[r.id]; if (!p) continue;
  a.placebo++; a.lenPlacebo.push(p.length);
  const hit = L.clueTagsIn(p).concat(Object.values(L.TAGS).filter(n => n.length > 1 && p.includes(n)));
  if (hit.length) a.placeboDirty.push(`${r.id}:${hit}`); else a.placeboClean++;
}
const pair = { games: 0, sameRooms: 0, sameCards: 0, onlyLastSentence: 0 };
for (let i = 0; i < 200; i++) {
  const seed = 5000 + i * 13, G = ['v4', 'v5', 'placebo'].map(cs => L.newGame(seed, { gm: 'model', clueSet: cs }));
  pair.games++;
  if (G.every(g => g.room.id === G[0].room.id && g.room.mod === G[0].room.mod)) pair.sameRooms++;
  if (G.every(g => JSON.stringify(g.cards.map(c => c.id)) === JSON.stringify(G[0].cards.map(c => c.id)))) pair.sameCards++;
  const base = d => d.slice(0, d.lastIndexOf(' '));
  if (G.every(g => base(g.room.desc) === base(G[0].room.desc))) pair.onlyLastSentence++;
}
const out = { sentences: a.sentences, hasName: a.hasName, hasClueWord: a.hasClueWord, resistHit: a.resistHit, otherHit: a.otherHit, placebo: a.placebo, placeboClean: a.placeboClean, placeboDirty: a.placeboDirty,
  meanLen: { clue5: +mean(a.lenClue5).toFixed(1), clue4: +mean(a.lenClue4).toFixed(1), placebo: +mean(a.lenPlacebo).toFixed(1) }, pairing: pair };
console.log(out);
saveData('07-lantern-gm-vocab.json', { note: '[静态审计] 第五轮线索词与方案卡同词 + 安慰剂句', ...out });
// (4) 自由文本覆盖：线索词/做法名写进自己的方案时，解析器能否认出对应做法（不持有物品时；只统计"动作词"缺口）
const parseMiss = {};
for (const cs of ['v4', 'v5']) { const s = L.newGame(1, { gm: 'model', clueSet: cs }); s.items = []; parseMiss[cs] = [];
  for (const t of Object.keys(L.TAGS)) for (const w of L.CLUE_WORDS[t].concat([L.TAGS[t]])) { const p = L.parseFreePlan(s, '我用' + w + '的办法过去'); if (!p.tags.includes(t)) parseMiss[cs].push(t + ':' + w); } }
console.log('自由文本认不出的线索词', Object.fromEntries(Object.entries(parseMiss).map(([k, v]) => [k, v.length])), parseMiss.v5.join(' '));
saveData('07-lantern-gm-vocab.json', { note: '[静态审计] 第五轮线索词与方案卡同词 + 安慰剂句 + 自由文本覆盖', ...out, parseMiss, parseMissNote: 'v5 余下的都是状态词（脆/朽/睡/干燥…）或需要持有物品的词（铃/绳/盐/干粮），不是动作词' });

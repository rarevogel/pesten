// =====================================================================
//  Pesten - computerspeler. AI.next(game, seat) geeft één actie terug.
// =====================================================================
(function (root) {
'use strict';
const E = (typeof module !== 'undefined') ? require('./engine.js') : root.Engine;
const { card, isJoker, effect } = E;

function bestSuit(hand, exclude) {
  const cnt = [0, 0, 0, 0];
  for (const id of hand) if (id !== exclude && !isJoker(id) && card(id).r !== 11) cnt[card(id).s]++;
  let b = 0; for (let s = 1; s < 4; s++) if (cnt[s] > cnt[b]) b = s;
  return b;
}
function next(g, seat) {
  const p = g.players[seat];
  const easy = p.level === 'makkelijk';
  const legal = g.legalCards(seat);
  if (!legal.length) return g.phase === 'drawn' ? { type: 'pass' } : { type: 'draw' };
  const nxt = g.players[g.step(seat)];
  const danger = nxt.hand.length <= 2;          // volgende speler is bijna uit: pesten!
  const score = id => {
    const e = effect(id);
    let v = 0;
    if (g.pending > 0) return e === 'two' ? 10 : 5;           // stapelen: liever een 2 dan een joker
    if (e === 'joker') v = danger ? 30 : -20;
    else if (e === 'wild') v = p.hand.length <= 2 ? 15 : -12;  // boer bewaren
    else if (e === 'two' || e === 'skip') v = danger ? 25 : 4;
    else if (e === 'again') v = p.hand.length > 2 ? 8 : 2;
    else if (e === 'reverse') v = 3;
    else v = 5;
    // kleur waar ik veel van heb: meer kans daarna nog iets te kunnen
    if (!isJoker(id)) v += p.hand.filter(o => !isJoker(o) && card(o).s === card(id).s).length;
    if (easy) v += g.rnd() * 20;
    return v;
  };
  let best = legal[0], bv = -1e9;
  for (const id of legal) { const v = score(id); if (v > bv) { bv = v; best = id; } }
  const a = { type: 'play', card: best };
  if (effect(best) === 'wild') a.suit = bestSuit(p.hand, best);
  if (p.hand.length === 2) a.last = !(easy && g.rnd() < 0.25);
  return a;
}
const AI = { next };
if (typeof module !== 'undefined') module.exports = AI; else root.AI = AI;
})(this);

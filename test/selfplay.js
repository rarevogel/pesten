// Zelfspel Pesten: computerspelers spelen veel potjes; controleert de kaarten.
const E = require('../web/js/engine.js');
const AI = require('../web/js/ai.js');
let seed = 99;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; }
function check(g) {
  const all = [...g.deck, ...g.discard]; g.players.forEach(p => all.push(...p.hand));
  if (all.length !== 54 || new Set(all).size !== 54) throw new Error('kaarten kloppen niet ' + all.length);
}
const st = { games: 0, rounds: 0, actions: 0, errors: 0, maxTurns: 0, forgot: 0, stuck: 0 };
const N = +process.argv[2] || 300;
for (let gi = 0; gi < N; gi++) {
  const n = 2 + (gi % 5);
  const settings = { stack: gi % 2 === 0, finishOnPest: gi % 3 === 0, handSize: gi % 4 === 0 ? 5 : 7, targetWins: 3 };
  const g = new E.Game(Array.from({ length: n }, (_, i) => ({ name: 'C' + i, type: 'cpu', level: i % 2 ? 'makkelijk' : 'normaal' })), settings, rnd);
  while (!g.gameOver) {
    g.newRound(); st.rounds++;
    let k = 0;
    while (!g.roundResult) {
      if (++k > 5000) { st.stuck++; break; }
      const a = AI.next(g, g.turn);
      const err = g.act(g.turn, a); st.actions++;
      if (err) { st.errors++; if (st.errors < 6) console.log('fout', err, JSON.stringify(a), g.phase, g.pending); g.act(g.turn, { type: g.phase === 'drawn' ? 'pass' : 'draw' }); }
      check(g);
    }
    st.maxTurns = Math.max(st.maxTurns, k);
    if (st.stuck) break;
  }
  st.games++;
  if (st.stuck) break;
}
console.log(JSON.stringify(st));

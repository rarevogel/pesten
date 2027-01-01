// =====================================================================
//  Pesten - spelregels (draait bij de host, of lokaal tegen de computer)
//  52 kaarten + 2 jokers. Kaart 0..51: kleur = id/13, waarde = id%13+1
//  (1 = aas, 11 = boer, 12 = vrouw, 13 = heer). 52 en 53 zijn jokers.
// =====================================================================
(function (root) {
'use strict';

const NCARDS = 54;
const SUIT_SYM = ['♠', '♥', '♦', '♣'];
const SUIT_NAME = ['schoppen', 'harten', 'ruiten', 'klaveren'];
const RANK_NAME = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'V', 'H'];
const isJoker = id => id >= 52;
const card = id => isJoker(id) ? { s: -1, r: 0 } : { s: Math.floor(id / 13), r: id % 13 + 1 };
const cardName = id => isJoker(id) ? 'joker' : SUIT_SYM[card(id).s] + RANK_NAME[card(id).r];

const DEFAULTS = {
  handSize: 7,
  stack: true,            // 2 en joker mogen op elkaar gestapeld worden
  finishOnPest: false,    // uitgaan op een pestkaart mag niet
  targetWins: 5,          // gewonnen rondes om het spel te winnen
  penaltyLast: 2,         // strafkaarten als je "laatste kaart" vergeet
};

// pestkaarten en wat ze doen
function effect(id) {
  if (isJoker(id)) return 'joker';
  switch (card(id).r) {
    case 2: return 'two';
    case 7: return 'again';
    case 8: return 'skip';
    case 11: return 'wild';
    case 1: return 'reverse';
  }
  return null;
}
const isPest = id => effect(id) !== null;
const EFFECT_TEXT = { joker: 'volgende pakt 5', two: 'volgende pakt 2', again: 'nog een keer', skip: 'volgende slaat over', wild: 'kleur kiezen', reverse: 'andere kant op' };

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

class Game {
  constructor(players, settings, rnd) {
    this.rnd = rnd || Math.random;
    this.settings = Object.assign({}, DEFAULTS, settings || {});
    this.players = players.map(p => ({ name: p.name, type: p.type || 'human', pid: p.pid, level: p.level || 'normaal', hand: [], wins: 0, total: 0, scores: [] }));
    this.round = 0;
    this.dealer = Math.floor(this.rnd() * Math.max(1, this.players.length));
    this.log = [];
    this.gameOver = false;
    this.seq = 0;
  }
  say(m) { this.log.push(m); if (this.log.length > 3000) this.log.shift(); }
  get n() { return this.players.length; }
  step(i, k) { return ((i + this.dir * (k || 1)) % this.n + this.n) % this.n; }

  newRound() {
    this.round++;
    this.dealNo = (this.dealNo || 0) + 1;
    this.dealer = (this.dealer + 1) % this.n;
    const ids = []; for (let i = 0; i < NCARDS; i++) ids.push(i);
    this.deck = shuffle(ids, this.rnd);
    for (const p of this.players) { p.hand = []; p.called = false; }
    for (let k = 0; k < this.settings.handSize; k++) for (let i = 1; i <= this.n; i++) this.players[(this.dealer + i) % this.n].hand.push(this.deck.pop());
    // begin met een gewone kaart (geen pestkaart)
    let first = this.deck.findIndex(id => !isPest(id));
    const top = this.deck.splice(first, 1)[0];
    this.discard = [top];
    this.suit = card(top).s;
    this.wild = false;
    this.pending = 0;
    this.dir = 1;
    this.turn = (this.dealer + 1) % this.n;
    this.phase = 'play';
    this.drawn = null;
    this.roundResult = null;
    this.say('Ronde ' + this.round + ': ' + this.players[this.dealer].name + ' deelt. Open kaart: ' + cardName(top) + '.');
    this.seq++;
  }
  top() { return this.discard[this.discard.length - 1]; }

  // mag deze kaart nu gespeeld worden?
  canPlay(seat, id) {
    const p = this.players[seat];
    if (!p.hand.includes(id)) return false;
    if (this.phase === 'drawn' && id !== this.drawn) return false;
    if (!this.settings.finishOnPest && p.hand.length === 1 && isPest(id)) return false;
    if (this.pending > 0) {
      if (!this.settings.stack) return false;
      return isJoker(id) || card(id).r === 2;
    }
    if (isJoker(id) || card(id).r === 11) return true;
    if (this.wild) return true;
    const t = card(this.top());
    const k = card(id);
    return k.s === this.suit || (!isJoker(this.top()) && k.r === t.r);
  }
  legalCards(seat) { return this.players[seat].hand.filter(id => this.canPlay(seat, id)); }

  act(seat, a) {
    if (this.gameOver) return 'Het spel is afgelopen.';
    if (this.roundResult) return 'De ronde is afgelopen.';
    if (seat !== this.turn) return 'Je bent niet aan de beurt.';
    let err;
    switch (a && a.type) {
      case 'play': err = this.doPlay(seat, a); break;
      case 'draw': err = this.doDraw(seat); break;
      case 'pass': err = this.doPass(seat); break;
      default: err = 'Onbekende actie.';
    }
    if (!err) this.seq++;
    return err;
  }
  take(p, k) {
    let got = 0;
    for (let i = 0; i < k; i++) {
      if (!this.deck.length) this.reshuffle();
      if (!this.deck.length) break;
      p.hand.push(this.deck.pop()); got++;
    }
    return got;
  }
  reshuffle() {
    if (this.discard.length <= 1) return;
    const top = this.discard.pop();
    this.deck = shuffle(this.discard, this.rnd);
    this.discard = [top];
    this.say('De aflegstapel wordt geschud en is de nieuwe stapel.');
  }
  doPlay(seat, a) {
    const p = this.players[seat], id = a.card;
    if (!p.hand.includes(id)) return 'Die kaart heb je niet.';
    if (!this.canPlay(seat, id)) {
      if (!this.settings.finishOnPest && p.hand.length === 1 && isPest(id)) return 'Met een pestkaart mag je niet uitgaan. Pak een kaart.';
      if (this.pending > 0) return this.settings.stack ? 'Je moet ' + this.pending + ' kaarten pakken, of er een 2 of joker op leggen.' : 'Je moet ' + this.pending + ' kaarten pakken.';
      if (this.phase === 'drawn') return 'Je mag alleen de kaart spelen die je net gepakt hebt.';
      return 'Die kaart past niet: speel ' + SUIT_NAME[this.suit] + ' of een ' + RANK_NAME[card(this.top()).r] + '.';
    }
    const eff = effect(id);
    if (eff === 'wild' && !(a.suit >= 0 && a.suit <= 3)) return 'Kies een kleur.';
    p.hand.splice(p.hand.indexOf(id), 1);
    this.discard.push(id);
    this.drawn = null;
    this.wild = false;
    if (!isJoker(id)) this.suit = card(id).s;
    let txt = p.name + ' speelt ' + cardName(id);
    // laatste kaart melden
    if (p.hand.length === 1) {
      if (a.last) { p.called = true; txt += ' en roept "laatste kaart!"'; }
      else {
        const got = this.take(p, this.settings.penaltyLast);
        txt += ', vergeet "laatste kaart" te roepen en pakt ' + got + ' strafkaarten';
      }
    }
    if (p.hand.length !== 1) p.called = false;
    if (p.hand.length === 0) {
      this.say(txt + '.');
      this.endRound(seat);
      return null;
    }
    let next = this.step(seat);
    switch (eff) {
      case 'joker': this.pending += 5; this.wild = true; txt += ': ' + this.pendingText(); break;
      case 'two': this.pending += 2; txt += ': ' + this.pendingText(); break;
      case 'again': txt += ': nog een keer'; this.phase = 'again'; this.say(txt + '.'); return null;
      case 'skip': txt += ': ' + this.players[next].name + ' slaat een beurt over'; next = this.step(seat, 2); break;
      case 'wild': this.suit = a.suit; txt += ' en vraagt ' + SUIT_NAME[a.suit]; break;
      case 'reverse':
        this.dir = -this.dir; txt += ': andere kant op';
        next = this.n === 2 ? seat : this.step(seat); break;
    }
    this.say(txt + '.');
    this.turn = next; this.phase = 'play';
    return null;
  }
  pendingText() { return 'de volgende moet ' + this.pending + ' kaarten pakken'; }
  doDraw(seat) {
    const p = this.players[seat];
    if (this.phase === 'drawn') return 'Je hebt al een kaart gepakt.';
    if (this.pending > 0) {
      const k = this.pending, got = this.take(p, k);
      this.pending = 0;
      this.say(p.name + ' pakt ' + got + ' kaarten.');
      p.called = false;
      this.turn = this.step(seat); this.phase = 'play';
      return null;
    }
    const got = this.take(p, 1);
    p.called = false;
    if (!got) { this.say(p.name + ' kan niet pakken en past.'); this.turn = this.step(seat); this.phase = 'play'; return null; }
    const id = p.hand[p.hand.length - 1];
    this.say(p.name + ' pakt een kaart.');
    this.drawn = id;
    if (this.canPlay(seat, id)) { this.phase = 'drawn'; return null; }
    // gepakte kaart past niet: beurt voorbij
    this.drawn = null;
    this.turn = this.step(seat); this.phase = 'play';
    return null;
  }
  doPass(seat) {
    if (this.phase !== 'drawn') return 'Passen kan alleen nadat je een kaart gepakt hebt.';
    this.say(this.players[seat].name + ' past.');
    this.drawn = null;
    this.turn = this.step(seat); this.phase = 'play';
    return null;
  }
  endRound(seat) {
    const p = this.players[seat];
    p.wins++;
    const res = this.players.map(q => q.hand.length);
    this.players.forEach((q, i) => { q.total += res[i]; q.scores.push(res[i]); });
    this.phase = 'done';
    this.roundResult = { winner: seat, left: res, hands: this.players.map(q => q.hand.slice()) };
    this.say(p.name + ' is als eerste alle kaarten kwijt!');
    if (p.wins >= this.settings.targetWins) {
      this.gameOver = true;
      this.winners = [seat];
      this.say('Het spel is afgelopen. Winnaar: ' + p.name + '.');
    }
  }
  viewFor(seat) {
    return {
      seq: this.seq, you: seat, round: this.round, dealNo: this.dealNo, dealer: this.dealer, turn: this.turn, phase: this.phase,
      players: this.players.map(p => ({ name: p.name, type: p.type, count: p.hand.length, wins: p.wins, total: p.total, scores: p.scores, called: !!p.called, connected: p.connected !== false })),
      hand: seat >= 0 ? this.players[seat].hand.slice() : [],
      top: this.top(), suit: this.suit, wild: this.wild, pending: this.pending, dir: this.dir, deckCount: this.deck.length, discardCount: this.discard.length,
      drawn: seat === this.turn ? this.drawn : null,
      legal: seat === this.turn && !this.roundResult ? this.legalCards(seat) : [],
      log: this.log.slice(-6), logCount: this.log.length,
      settings: this.settings, roundResult: this.roundResult, gameOver: this.gameOver, winners: this.winners || null,
    };
  }
}

const Engine = { NCARDS, SUIT_SYM, SUIT_NAME, RANK_NAME, isJoker, card, cardName, effect, isPest, EFFECT_TEXT, shuffle, DEFAULTS, Game };
if (typeof module !== 'undefined') module.exports = Engine; else root.Engine = Engine;
})(this);

// =====================================================================
//  Pesten - de speelruimte (draait bij de host, ook bij solospel)
//  Houdt het echte spel bij, laat computerspelers spelen en stuurt elke
//  speler alleen wat die mag zien.
// =====================================================================
(function (root) {
'use strict';
const E = root.Engine, AI = root.AI;
const MAX_PLAYERS = 6, MAX_CPU = 3;
const CPU_NAMES = ['Computer Anna', 'Computer Bram', 'Computer Carla'];

class Host {
  // opts: { code, localName, onView(view), onLobby(lobby), onError(msg), onStatus(text), net: HostNet|null, settings }
  constructor(opts) {
    this.opts = opts;
    this.code = opts.code || null;
    this.net = opts.net || null;
    this.settings = Object.assign({}, E.DEFAULTS, opts.settings || {});
    this.players = [{ pid: 'local', name: opts.localName || 'Ik', type: 'human', local: true, conn: null }];
    this.game = null;
    this.aiTimer = null;
    if (this.net) {
      this.net.onMessage = (conn, msg) => this.handle(conn, msg);
      this.net.onClose = conn => this.connClosed(conn);
      this.net.onReconnect = () => this.broadcast();
    }
  }
  // ---------------- lobby ----------------
  addCpu(level) {
    if (this.game) return 'Het spel is al begonnen.';
    if (this.players.length >= MAX_PLAYERS) return 'Er kunnen maximaal ' + MAX_PLAYERS + ' spelers meedoen.';
    const n = this.players.filter(p => p.type === 'cpu').length;
    if (n >= MAX_CPU) return 'Maximaal ' + MAX_CPU + ' computerspelers.';
    const used = this.players.map(p => p.name);
    const name = CPU_NAMES.find(x => !used.includes(x)) || ('Computer ' + (n + 1));
    this.players.push({ pid: 'cpu' + Math.random().toString(36).slice(2, 7), name, type: 'cpu', level: level || 'normaal' });
    this.broadcast();
    return null;
  }
  removePlayer(pid) {
    if (this.game || pid === 'local') return;
    const p = this.players.find(x => x.pid === pid);
    if (!p) return;
    this.players = this.players.filter(x => x !== p);
    if (p.conn && this.net) this.net.send(p.conn, { t: 'kicked' });
    this.broadcast();
  }
  lobbyInfo(forPid) {
    return {
      code: this.code,
      started: !!this.game,
      players: this.players.map(p => ({ name: p.name, type: p.type, pid: p.pid === forPid ? p.pid : undefined, online: p.type !== 'human' || p.local || !!p.conn })),
      settings: this.settings,
    };
  }
  // ---------------- berichten van spelers ----------------
  handle(conn, msg) {
    const pid = msg.pid;
    let p = this.players.find(x => x.pid === pid);
    if (msg.t === 'hello') {
      const name = String(msg.name || 'Speler').slice(0, 16);
      if (!p) {
        if (this.game) return this.net.send(conn, { t: 'refused', msg: 'Het spel in deze speelruimte is al begonnen.' });
        if (this.players.length >= MAX_PLAYERS) return this.net.send(conn, { t: 'refused', msg: 'De speelruimte is vol.' });
        let nm = name, k = 2;
        while (this.players.some(x => x.name === nm)) nm = name + ' ' + (k++);
        p = { pid, name: nm, type: 'human', conn };
        this.players.push(p);
        this.say(nm + ' doet mee.');
      } else {
        p.conn = conn;
        if (p.takenOver && this.game) {     // speler is terug: zelf weer spelen
          p.type = 'human'; p.takenOver = false;
          const gp = this.game.players[this.players.indexOf(p)]; if (gp) gp.type = 'human';
        }
        if (this.game) { const gp = this.game.players[this.players.indexOf(p)]; if (gp) gp.connected = true; }
      }
      this.net.send(conn, { t: 'welcome', code: this.code, name: p.name });
      this.broadcast();
      return;
    }
    if (!p) return this.net.send(conn, { t: 'refused', msg: 'Je zit niet in deze speelruimte.' });
    p.conn = conn;
    if (msg.t === 'act') {
      const err = this.apply(this.players.indexOf(p), msg.a);
      if (err) this.net.send(conn, { t: 'err', msg: err, n: msg.n });
      else this.net.send(conn, { t: 'ok', n: msg.n });
    } else if (msg.t === 'getlog') {
      this.net.send(conn, { t: 'log', log: this.game ? this.game.log : [] });
    } else if (msg.t === 'sync') {
      this.sendTo(p);
    } else if (msg.t === 'bye') {
      if (!this.game) { this.players = this.players.filter(x => x !== p); this.broadcast(); }
      else { p.conn = null; this.markOffline(p); }
    }
  }
  connClosed(conn) {
    const p = this.players.find(x => x.conn === conn);
    if (p) { p.conn = null; this.markOffline(p); }
  }
  markOffline(p) {
    if (this.game) { const gp = this.game.players[this.players.indexOf(p)]; if (gp) gp.connected = false; }
    this.broadcast();
  }
  // computer laat speler die weg is meespelen (of weer terug)
  takeOver(seat, on) {
    const p = this.players[seat]; if (!p || p.local) return;
    if (on && p.type === 'human') { p.type = 'cpu'; p.level = 'normaal'; p.takenOver = true; }
    else if (!on && p.takenOver) { p.type = 'human'; p.takenOver = false; }
    if (this.game) this.game.players[seat].type = p.type;
    this.broadcast(); this.scheduleAI();
  }
  say(msg) { if (this.game) this.game.say(msg); this.opts.onStatus && this.opts.onStatus(msg); }

  // ---------------- spelverloop ----------------
  start(settings) {
    if (this.players.length < 2) return 'Er zijn minstens 2 spelers nodig.';
    Object.assign(this.settings, settings || {});
    this.game = new E.Game(this.players.map(p => ({ name: p.name, type: p.type, pid: p.pid, level: p.level })), this.settings);
    this.game.newRound();
    this.broadcast();
    this.scheduleAI();
    return null;
  }
  nextRound() {
    if (!this.game || !this.game.roundResult || this.game.gameOver) return;
    this.game.newRound();
    this.broadcast();
    this.scheduleAI();
  }
  newGame() {
    if (!this.game) return;
    this.game = null;
    this.start();
  }
  localSeat() { return this.players.findIndex(p => p.local); }
  actLocal(a) { return this.apply(this.localSeat(), a); }
  apply(seat, a) {
    if (!this.game) return 'Het spel is nog niet begonnen.';
    if (!a || typeof a !== 'object') return 'Onbekende actie.';
    if (this.players[seat] && this.players[seat].type === 'cpu') return 'De computer speelt nu voor jou.';
    const err = this.game.act(seat, a);
    if (!err) { this.broadcast(); this.scheduleAI(); }
    return err;
  }
  scheduleAI() {
    clearTimeout(this.aiTimer);
    const g = this.game;
    if (!g || g.roundResult || g.gameOver) return;
    const p = this.players[g.turn];
    if (!p || p.type !== 'cpu') return;
    const delay = 1000;
    this.aiTimer = setTimeout(() => this.stepAI(), this.opts.fast ? 5 : delay);
  }
  stepAI() {
    const g = this.game; if (!g || g.roundResult) return;
    const seat = g.turn;
    if (this.players[seat].type !== 'cpu') return;
    let a = AI.next(g, seat);
    let err = g.act(seat, a);
    if (err) {       // mag niet gebeuren; veilige uitweg
      console.warn('computer:', err, a);
      err = g.act(seat, { type: g.phase === 'drawn' ? 'pass' : 'draw' });
    }
    this.broadcast();
    this.scheduleAI();
  }
  // ---------------- versturen ----------------
  sendTo(p) {
    const seat = this.players.indexOf(p);
    if (p.local) {
      if (this.game) this.opts.onView(this.game.viewFor(seat)); else this.opts.onLobby(this.lobbyInfo('local'));
      return;
    }
    if (!p.conn || !this.net) return;
    if (this.game) this.net.send(p.conn, { t: 'view', v: this.game.viewFor(seat), lobby: this.lobbyInfo(p.pid) });
    else this.net.send(p.conn, { t: 'lobby', lobby: this.lobbyInfo(p.pid) });
  }
  broadcast() {
    for (const p of this.players) if (p.local || (p.type === 'human' || p.takenOver)) this.sendTo(p);
    this.save();
  }
  // ---------------- bewaren (app kan herstarten) ----------------
  save() {
    if (this.opts.noSave) return;
    try {
      const data = { code: this.code, settings: this.settings, solo: !this.net,
        players: this.players.map(p => ({ pid: p.pid, name: p.name, type: p.type, level: p.level, local: p.local, takenOver: p.takenOver })),
        game: this.game ? gameToJSON(this.game) : null, at: Date.now() };
      localStorage.setItem(this.net ? 'ps-host' : 'ps-solo', JSON.stringify(data));
    } catch (e) {}
  }
  static restore(data, opts) {
    const h = new Host(Object.assign({}, opts, { code: data.code, settings: data.settings }));
    h.players = data.players.map(p => Object.assign({ conn: null }, p));
    if (data.game) h.game = gameFromJSON(data.game);
    if (h.game) h.game.players.forEach((gp, i) => { if (h.players[i] && !h.players[i].local && h.players[i].type === 'human') gp.connected = false; });
    return h;
  }
  stop() { clearTimeout(this.aiTimer); if (this.net) this.net.stop(); }
}

function gameToJSON(g) {
  const o = {};
  for (const k of Object.keys(g)) if (k !== 'rnd') o[k] = g[k];
  return JSON.parse(JSON.stringify(o));
}
function gameFromJSON(o) {
  const g = new E.Game([], o.settings);
  Object.assign(g, o);
  return g;
}

root.Host = Host;
root.HostUtil = { gameToJSON, gameFromJSON, MAX_PLAYERS, MAX_CPU };
})(this);

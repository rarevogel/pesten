// =====================================================================
//  Pesten - schermen en bediening
// =====================================================================
(function () {
'use strict';
const E = window.Engine, Net = window.Net, Host = window.Host;
const app = document.getElementById('app');
const isApp = !!window.AndroidHost;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_BASE = 'https://rarevogel.github.io/pesten/';

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rid = n => { let s = ''; for (let i = 0; i < n; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s; };

const S = {
  screen: 'home', name: LS.get('ps-name', ''), session: null, view: null, lobby: null,
  sort: LS.get('ps-sort', 'suit'), overlay: null, toast: null, status: '',
  solo: Object.assign({ cpus: 2, level: 'normaal', handSize: 7, stack: 1, finishOnPest: 0, targetWins: 5 }, LS.get('ps-solo-set', {})),
  hostSet: Object.assign({ level: 'normaal', handSize: 7, stack: 1, finishOnPest: 0, targetWins: 5 }, LS.get('ps-host-set', {})), joinCode: '', lanAddr: LS.get('ps-lan', ''),
  dismissedRound: 0, lastTurnSeq: -1, base: LS.get('ps-base', DEFAULT_BASE), busy: false,
};

// =====================================================================
//  Sessies: solo / host (speelruimte) / speler die meedoet
// =====================================================================
function localSession(host, role) {
  return {
    role, host,
    act(a) { return Promise.resolve(host.actLocal(a)); },
    nextRound() { host.nextRound(); },
    newGame() { host.newGame(); },
    leave(forget) { host.stop(); if (forget) LS.del(role === 'solo' ? 'ps-solo' : 'ps-host'); },
  };
}
function hostCallbacks() {
  return {
    onView: v => { S.view = v; S.lobby = null; if (S.screen !== 'game') S.screen = 'game'; onNewView(); render(); },
    onLobby: l => { S.lobby = l; render(); },
    onStatus: t => {},
  };
}
function startSolo() {
  saveName();
  const host = new Host(Object.assign(hostCallbacks(), { localName: S.name || 'Ik', settings: gameSettings(S.solo) }));
  for (let i = 0; i < S.solo.cpus; i++) host.addCpu(S.solo.level);
  LS.set('ps-solo-set', S.solo);
  S.session = localSession(host, 'solo');
  resetPlay();
  host.start();
}
function resumeSaved(key) {
  const data = LS.get(key);
  if (!data) return;
  if (key === 'ps-solo') {
    const host = Host.restore(data, hostCallbacks());
    S.session = localSession(host, 'solo');
    resetPlay();
    if (host.game) { host.broadcast(); host.scheduleAI(); } else { S.screen = 'home'; }
  } else {
    openRoom(data);
  }
  render();
}
async function openRoom(saved) {
  saveName();
  const code = saved ? saved.code : rid(6);
  const net = new Net.HostNet(code);
  const cb = hostCallbacks();
  const host = saved ? Host.restore(saved, Object.assign(cb, { net })) : new Host(Object.assign(cb, { code, net, localName: S.name || 'Host' }));
  S.session = localSession(host, 'host');
  S.room = { code, internet: 'verbinden…', lan: null };
  net.onStatus = t => { if (t) S.status = t; else S.status = ''; render(); };
  S.room.lan = net.startLan();
  resetPlay();
  if (host.game) { S.screen = 'game'; host.broadcast(); host.scheduleAI(); }
  else { S.screen = 'lobby'; host.broadcast(); }
  keepAwake(true);
  render();
  try {
    const url = await net.startInternet();
    S.room.internet = 'verbonden (' + url.split('/')[2].split(':')[0] + ')';
  } catch (e) {
    S.room.internet = 'niet beschikbaar';
  }
  S.status = '';
  render();
}
async function joinRoom(mode, target) {
  saveName();
  const saved = LS.get('ps-client');
  const code = mode === 'internet' ? target.toUpperCase() : 'WIFI';
  const pid = (saved && saved.code === code && saved.target === target) ? saved.pid : rid(12).toLowerCase();
  const net = new Net.ClientNet(pid);
  const sess = {
    role: 'client', net, n: 0, pending: {},
    act(a) {
      return new Promise(resolve => {
        const n = ++sess.n;
        sess.pending[n] = resolve;
        if (!net.send({ t: 'act', a, n })) { delete sess.pending[n]; resolve('Geen verbinding met de speelruimte.'); }
        setTimeout(() => { if (sess.pending[n]) { delete sess.pending[n]; resolve('Geen antwoord van de speelruimte.'); } }, 10000);
      });
    },
    nextRound() {}, newGame() {},
    getLog() { net.send({ t: 'getlog' }); },
    leave(forget) { try { net.send({ t: 'bye' }); } catch (e) {} net.close(); if (forget) LS.del('ps-client'); },
  };
  let answered = false;
  net.onMessage = msg => {
    if (msg.t === 'welcome') { answered = true; LS.set('ps-client', { code, pid, mode, target }); if (msg.name) S.myName = msg.name; }
    else if (msg.t === 'lobby') { answered = true; S.lobby = msg.lobby; if (S.screen !== 'lobby') S.screen = 'lobby'; render(); }
    else if (msg.t === 'view') { answered = true; S.view = msg.v; S.lobby = msg.lobby; if (S.screen !== 'game') S.screen = 'game'; onNewView(); render(); }
    else if (msg.t === 'log') { S.fullLog = msg.log || []; render(); scrollLogEnd(); }
    else if (msg.t === 'err' || msg.t === 'ok') { const r = sess.pending[msg.n]; if (r) { delete sess.pending[msg.n]; r(msg.t === 'err' ? msg.msg : null); } else if (msg.t === 'err') toast(msg.msg); }
    else if (msg.t === 'refused') { answered = true; toast(msg.msg); sess.leave(true); S.session = null; S.screen = 'home'; render(); }
    else if (msg.t === 'kicked') { toast('De host heeft je uit de speelruimte gehaald.'); sess.leave(true); S.session = null; S.screen = 'home'; render(); }
  };
  net.onStatus = t => { S.status = t; render(); };
  net.onReconnect = () => net.send({ t: 'hello', name: S.name || 'Speler' });
  S.session = sess;
  S.status = 'verbinden…'; render();
  try {
    if (mode === 'internet') await net.connectInternet(code);
    else await net.connectLan(target);
  } catch (e) {
    S.status = ''; S.session = null;
    toast(mode === 'internet' ? 'Geen verbinding met internet-dienst: ' + e.message : 'Kan de speelruimte op ' + esc(target) + ' niet bereiken.');
    render(); return;
  }
  S.status = '';
  resetPlay();
  net.send({ t: 'hello', name: S.name || 'Speler' });
  setTimeout(() => {
    if (!answered && S.session === sess) {
      toast(mode === 'internet' ? 'Geen speelruimte gevonden met code ' + code + '. Klopt de code, en staat de app van de host open?' : 'De speelruimte antwoordt niet.');
      sess.leave(false); S.session = null; S.screen = 'join'; render();
    }
  }, 9000);
  S.screen = 'lobby';
  keepAwake(true);
  render();
}
function leaveSession(forget) {
  if (S.session) S.session.leave(forget);
  S.session = null; S.view = null; S.lobby = null; S.overlay = null; S.status = '';
  keepAwake(false);
  S.screen = 'home';
  render();
}
function resetPlay() { S.dismissedRound = 0; S.view = null; }
function saveName() { S.name = (S.name || '').trim().slice(0, 16); LS.set('ps-name', S.name); }
function keepAwake(on) { try { if (window.AndroidHost && window.AndroidHost.keepScreenOn) window.AndroidHost.keepScreenOn(!!on); } catch (e) {} }

// nieuw beeld van het spel binnen
function onNewView() {
  const v = S.view;
  const mine = v.turn === v.you && !v.roundResult;
  const key = v.dealNo * 1000 + v.seq;
  if (mine && !S.wasMine) { try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} }
  S.wasMine = mine;
  if (S.lastDealSeen !== v.dealNo) { S.lastDealSeen = v.dealNo; S.dismissedRound = 0; }
}

// =====================================================================
//  Kaarten tekenen
// =====================================================================
const SYM = E.SUIT_SYM, RN = E.RANK_NAME;
function cardHTML(id, extra) {
  if (E.isJoker(id)) return `<div class="card joker ${extra || ''}" data-id="${id}"><span class="star">★</span><span class="jk">JOKER</span></div>`;
  const k = E.card(id);
  const red = k.s === 1 || k.s === 2 ? ' red' : '';
  const pest = E.isPest(id) ? ' pest' : '';
  return `<div class="card ${extra || ''}${red}${pest}" data-id="${id}"><span class="rk">${RN[k.r]}</span><span class="st">${SYM[k.s]}</span><span class="big">${SYM[k.s]}</span></div>`;
}
const SUIT_ORDER = [0, 1, 3, 2];    // ♠ ♥ ♣ ♦ (zwart/rood om en om)
function sortHand(ids) {
  const key = id => E.isJoker(id) ? 9000 + id : (S.sort === 'rank' ? E.card(id).r * 10 + SUIT_ORDER.indexOf(E.card(id).s) : SUIT_ORDER.indexOf(E.card(id).s) * 100 + E.card(id).r);
  return ids.slice().sort((a, b) => key(a) - key(b));
}

// =====================================================================
//  Schermen
// =====================================================================
function render() {
  const ae = document.activeElement;
  const focus = ae && ae.tagName === 'INPUT' && ae.id ? { id: ae.id, a: ae.selectionStart, b: ae.selectionEnd } : null;
  const keepScroll = app.querySelector('.table');
  const ll = document.getElementById('loglist'); const llTop = ll ? ll.scrollTop : null, llEnd = ll ? ll.scrollTop + ll.clientHeight >= ll.scrollHeight - 4 : false;
  const st = keepScroll ? keepScroll.scrollTop : 0;
  let html = '';
  switch (S.screen) {
    case 'home': html = homeHTML(); break;
    case 'solo': html = soloHTML(); break;
    case 'join': html = joinHTML(); break;
    case 'lobby': html = lobbyHTML(); break;
    case 'game': html = S.view ? gameHTML() : waitingHTML(); break;
    case 'rules': html = rulesHTML(); break;
  }
  if (S.overlay) html += overlayHTML();
  else if (S.screen === 'game' && S.view && S.view.roundResult && S.dismissedRound !== S.view.round) html += roundHTML();
  if (S.status) html += `<div class="status">${esc(S.status)}</div>`;
  if (S.toast) html += `<div class="toast">${esc(S.toast)}</div>`;
  app.innerHTML = html;
  const t = app.querySelector('.table'); if (t) t.scrollTop = st;
  const ll2 = document.getElementById('loglist'); if (ll2 && llTop != null) ll2.scrollTop = llEnd ? ll2.scrollHeight : llTop;
  if (focus) {
    const el = document.getElementById(focus.id);
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(focus.a, focus.b); } catch (e) {} }
  }
  const qrs = app.querySelectorAll('[data-qr]');
  qrs.forEach(el => drawQR(el, el.getAttribute('data-qr')));
}
let toastTimer;
function toast(msg) { S.toast = msg; render(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { S.toast = null; render(); }, 3200); }

function homeHTML() {
  const solo = LS.get('ps-solo'), hostSaved = LS.get('ps-host'), client = LS.get('ps-client');
  let resume = '';
  if (solo && solo.game && !solo.game.gameOver) resume += `<button class="ghost" data-a="resume-solo">Doorgaan met spel tegen de computer</button>`;
  if (hostSaved && isApp) resume += `<button class="ghost" data-a="resume-host">Speelruimte ${esc(hostSaved.code)} weer openen</button>`;
  if (client) resume += `<button class="ghost" data-a="rejoin">Opnieuw meedoen (${client.mode === 'internet' ? 'code ' + esc(client.code) : 'thuisnetwerk'})</button>`;
  return `<div class="screen center">
    <div class="title"><h1>Pesten</h1><div class="suits">♠<span class="r">♥</span>♣<span class="r">♦</span></div></div>
    <div class="field"><label>Je naam</label><input id="name" maxlength="16" value="${esc(S.name)}" placeholder="Naam"></div>
    <div class="menu">
      <button class="gold" data-a="go-solo">Tegen de computer</button>
      <button data-a="host">Speelruimte starten</button>
      <button data-a="go-join">Meedoen</button>
      ${resume}
      <button class="ghost" data-a="go-rules">Spelregels</button>
    </div>
    ${isApp ? '' : `<p class="hint" style="text-align:center">Een speelruimte starten kan ook hier in de browser (alleen via internet).</p>`}
  </div>`;
}
function segHTML(name, options, value) {
  return `<div class="seg">${options.map(([v, l]) => `<button class="${v == value ? 'on' : ''}" data-a="seg" data-k="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function gameSettings(o) { return { handSize: +o.handSize, stack: !!+o.stack, finishOnPest: !!+o.finishOnPest, targetWins: +o.targetWins }; }
function settingsHTML(obj) {
  const o = S[obj];
  return `<div class="field"><label>Kaarten per speler</label>${segHTML(obj + '.handSize', [[5, '5'], [7, '7']], o.handSize)}</div>
    <div class="field"><label>2 en joker op elkaar stapelen</label>${segHTML(obj + '.stack', [[1, 'Ja'], [0, 'Nee']], o.stack)}</div>
    <div class="field"><label>Uitgaan op een pestkaart</label>${segHTML(obj + '.finishOnPest', [[0, 'Mag niet'], [1, 'Mag wel']], o.finishOnPest)}</div>
    <div class="field"><label>Het spel eindigt bij</label>${segHTML(obj + '.targetWins', [[3, '3'], [5, '5'], [10, '10']], o.targetWins)}<div class="hint" style="margin-top:4px">gewonnen rondes.</div></div>`;
}
function soloHTML() {
  return `<div class="screen">
    <h1 style="color:var(--gold)">Tegen de computer</h1>
    <div class="field"><label>Aantal computerspelers</label>${segHTML('solo.cpus', [[1, '1'], [2, '2'], [3, '3']], S.solo.cpus)}</div>
    <div class="field"><label>Niveau</label>${segHTML('solo.level', [['makkelijk', 'Makkelijk'], ['normaal', 'Normaal']], S.solo.level)}</div>
    ${settingsHTML('solo')}
    <button class="gold" data-a="start-solo">Start</button>
    <button class="ghost" data-a="home">Terug</button>
  </div>`;
}
function joinHTML() {
  return `<div class="screen">
    <h1 style="color:var(--gold)">Meedoen</h1>
    <div class="field"><label>Je naam</label><input id="name" maxlength="16" value="${esc(S.name)}" placeholder="Naam"></div>
    <div class="box">
      <div class="field"><label>Code van de speelruimte (via internet)</label><input id="code" maxlength="6" value="${esc(S.joinCode)}" placeholder="bijv. K7QX2M" style="text-transform:uppercase;letter-spacing:4px;font-size:22px;text-align:center" autocapitalize="characters"></div>
      <div style="height:10px"></div>
      <button class="gold" data-a="join-net" style="width:100%">Meedoen via internet</button>
    </div>
    <div class="box">
      <div class="field"><label>Of: thuisnetwerk (zelfde wifi als de host)</label><input id="lan" value="${esc(S.lanAddr)}" placeholder="bijv. 192.168.1.20:8765" inputmode="url"></div>
      <div style="height:10px"></div>
      <button data-a="join-lan" style="width:100%">Verbinden via wifi</button>
      <p class="hint">Het adres staat in het scherm van de host. Zonder app kun je ook de wifi-QR-code van de host scannen.</p>
    </div>
    <button class="ghost" data-a="home">Terug</button>
  </div>`;
}
function lobbyHTML() {
  const L = S.lobby;
  const isHost = S.session && S.session.role === 'host';
  if (!L) return `<div class="screen center"><p class="hint" style="text-align:center">Verbinden met de speelruimte…</p><button class="ghost" data-a="leave">Annuleren</button></div>`;
  const plist = `<div class="plist">${L.players.map((p, i) => `<div class="p"><span class="n">${esc(p.name)}</span>
      ${p.type === 'cpu' ? '<span class="tag">computer</span>' : (i === 0 ? '<span class="tag">host</span>' : `<span class="tag ${p.online ? 'on' : 'off'}">${p.online ? 'verbonden' : 'weg'}</span>`)}
      ${isHost && i > 0 ? `<button class="small ghost" data-a="kick" data-pid="${esc(S.session.host.players[i].pid)}">✕</button>` : ''}</div>`).join('')}</div>`;
  if (!isHost) {
    return `<div class="screen">
      <h1 style="color:var(--gold)">Speelruimte</h1>
      <div class="code">${esc(L.code || '')}</div>
      <div class="box">${plist}</div>
      <p class="hint" style="text-align:center">Wachten tot ${esc(L.players[0] ? L.players[0].name : 'de host')} het spel start…</p>
      <button class="ghost" data-a="leave">Verlaten</button></div>`;
  }
  const R = S.room || {};
  const netLink = S.base.replace(/\/?$/, '/') + '#join=' + L.code;
  const lanLink = R.lan ? 'http://' + R.lan + '/#lan' : null;
  return `<div class="screen">
    <h1 style="color:var(--gold)">Speelruimte</h1>
    <div class="code">${esc(L.code)}</div>
    <div class="box">
      <div class="row"><b style="flex:0 0 auto">Via internet</b><span class="tag ${R.internet && R.internet.startsWith('verbonden') ? 'on' : 'off'}" style="flex:0 0 auto">${esc(R.internet || '')}</span></div>
      <p class="hint">Met de app: <b>Meedoen</b> en deze code intypen. Zonder app: scan de code en open de link in de browser.</p>
      <div class="qr" data-qr="${esc(netLink)}"></div>
      <p class="hint" style="word-break:break-all;text-align:center">${esc(netLink)}</p>
    </div>
    ${lanLink ? `<div class="box">
      <b>Thuisnetwerk (zelfde wifi)</b>
      <p class="hint">Scan met de camera, of typ in de app bij <b>Meedoen</b>: <b>${esc(R.lan)}</b></p>
      <div class="qr" data-qr="${esc(lanLink)}"></div>
    </div>` : (isApp ? `<div class="box hint">Thuisnetwerk niet beschikbaar (geen wifi?).</div>` : '')}
    <div class="box"><b>Spelers</b><div style="height:8px"></div>${plist}
      <div style="height:10px"></div>
      <div class="row"><button class="small" data-a="add-cpu">+ Computerspeler</button>${segHTML('hostSet.level', [['makkelijk', 'Makkelijk'], ['normaal', 'Normaal']], S.hostSet.level)}</div>
    </div>
    ${settingsHTML('hostSet')}
    <button class="gold" data-a="start-host" ${L.players.length < 2 ? 'disabled' : ''}>Start spel (${L.players.length} spelers)</button>
    <details class="hint"><summary>Link voor browserspelers aanpassen</summary>
      <p>De pagina voor spelers zonder app staat op: <input id="base" value="${esc(S.base)}"></p>
      <button class="small" data-a="save-base">Bewaren</button></details>
    <button class="ghost" data-a="leave-host">Speelruimte sluiten</button>
  </div>`;
}
function waitingHTML() { return `<div class="screen center"><p class="hint" style="text-align:center">Even geduld…</p></div>`; }

function gameHTML() {
  const v = S.view;
  const me = v.players[v.you];
  const myTurn = v.turn === v.you && !v.roundResult;
  const n = v.players.length;
  let opps = '';
  for (let k = 1; k < n; k++) {
    const i = (v.you + k) % n; const p = v.players[i];
    opps += `<div class="opp ${v.turn === i && !v.roundResult ? 'turn' : ''}">
      ${p.called && p.count === 1 ? '<span class="badge last">laatste!</span>' : ''}${!p.connected && p.type === 'human' ? '<span class="badge off">weg</span>' : ''}
      <div class="nm">${esc(p.name)}</div>
      <div class="st"><span>🂠 ${p.count}</span><span>🏆 ${p.wins}</span></div></div>`;
  }
  const canDraw = myTurn && v.phase !== 'drawn';
  const deck = `<div class="pile ${canDraw ? 'can' : ''}" data-a="deck">${v.deckCount ? '<div class="back"></div>' : '<div class="empty-pile"></div>'}<div class="cnt">${v.pending ? 'pak ' + v.pending : v.deckCount}</div></div>`;
  const suitBadge = !E.isJoker(v.top) && E.card(v.top).r === 11 || v.wild
    ? `<div class="askSuit ${v.suit === 1 || v.suit === 2 ? 'red' : ''}">${v.wild ? 'alles' : E.SUIT_SYM[v.suit]}</div>` : '';
  const disc = `<div class="pile discard">${cardHTML(v.top)}${suitBadge}<div class="cnt">${v.wild ? 'alles mag' : 'gevraagd: ' + E.SUIT_NAME[v.suit]}</div></div>`;
  const dirTxt = v.dir === 1 ? '↻' : '↺';
  let msg = '', btns = '';
  const tp = v.players[v.turn];
  if (v.roundResult) msg = 'De ronde is afgelopen.';
  else if (!myTurn) msg = `<span class="wait">${tp.type === 'cpu' ? esc(tp.name) + ' is aan de beurt…' : 'Wachten op ' + esc(tp.name) + '…'}</span>`;
  else if (v.pending) msg = v.legal.length ? `Je moet ${v.pending} kaarten pakken, of leg er een 2 of joker op.` : `Je moet ${v.pending} kaarten pakken: tik op de stapel.`;
  else if (v.phase === 'again') msg = 'Zeven: je mag nog een keer. Speel een kaart of pak er een.';
  else if (v.phase === 'drawn') msg = 'Je mag de gepakte kaart spelen, of passen.';
  else msg = v.legal.length ? 'Speel een kaart, of pak er een van de stapel.' : 'Je kunt niets spelen: pak een kaart van de stapel.';
  if (myTurn) {
    if (v.hand.length === 2 && v.legal.length) btns += `<button class="${S.lastCall ? 'gold' : ''}" data-a="lastcall">${S.lastCall ? '✓ Laatste kaart!' : 'Laatste kaart!'}</button>`;
    if (v.phase === 'drawn') btns += `<button data-a="pass">Passen</button>`;
  }
  if (v.roundResult) btns += `<button class="gold" data-a="show-result">Uitslag</button>`;
  const legal = new Set(v.legal || []);
  const hand = sortHand(v.hand);
  const W = Math.min(560, window.innerWidth) - 16, cw = 64;
  const step = hand.length > 1 ? Math.min(cw + 6, (W - cw) / (hand.length - 1)) : cw;
  const handHTML = hand.map(id => cardHTML(id, (myTurn ? (legal.has(id) ? 'can ' : 'dim ') : '') + (id === v.drawn ? 'new' : ''))).join('');
  const lastLog = v.log.length ? v.log[v.log.length - 1] : '';
  return `<div class="game">
    <div class="top"><button class="ghost" data-a="menu">☰</button><div class="log" data-a="log">${esc(lastLog)}</div><span class="tag">ronde ${v.round}</span></div>
    <div class="opps">${opps}</div>
    <div class="felt"><div class="dir" title="richting">${dirTxt}</div>${deck}${disc}</div>
    ${v.pending ? `<div class="pendbar">+${v.pending} pakken</div>` : ''}
    <div class="turnmsg">${msg}</div>
    <div class="actions">${btns}</div>
    <div class="handbar"><span>${esc(me.name)} · 🏆 ${me.wins}${me.called && me.count === 1 ? ' · laatste kaart' : ''}</span><span><button class="small ghost" data-a="sort">${S.sort === 'suit' ? 'op kleur' : 'op waarde'}</button> ${v.hand.length} kaarten</span></div>
    <div class="hand" style="--ov:${(step - cw).toFixed(1)}px">${handHTML || '<div class="hint">Geen kaarten meer</div>'}</div>
  </div>`;
}
function roundHTML() {
  const v = S.view, r = v.roundResult;
  const isHost = S.session && S.session.role !== 'client';
  const rows = v.players.map((p, i) => `<tr class="${(v.gameOver ? (v.winners || []).includes(i) : r.winner === i) ? 'win' : ''}"><td>${esc(p.name)}</td><td>${r.left[i]}</td><td>${p.wins}</td></tr>`).join('');
  const title = v.players[r.winner].name + ' is als eerste alle kaarten kwijt!';
  let foot;
  if (v.gameOver) {
    const w = (v.winners || []).map(i => v.players[i].name).join(' en ');
    foot = `<p style="font-size:18px">🏆 <b>${esc(w)}</b> wint het spel!</p>` +
      (isHost ? `<button class="gold" data-a="new-game">Nieuw spel</button>` : '') + `<button class="ghost" data-a="dismiss-round">Tafel bekijken</button><button class="ghost" data-a="to-menu">Naar het menu</button>`;
  } else {
    foot = isHost ? `<button class="gold" data-a="next-round">Volgende ronde</button><button class="ghost" data-a="dismiss-round">Tafel bekijken</button>` : `<p class="hint">Wachten tot de host de volgende ronde start…</p><button class="ghost" data-a="dismiss-round">Tafel bekijken</button>`;
  }
  return `<div class="overlay"><div class="dialog"><h2>${esc(title)}</h2>
    <table class="score"><tr><th>Speler</th><th>Kaarten over</th><th>Gewonnen</th></tr>${rows}</table>
    ${foot}</div></div>`;
}
function suitHTML() {
  return `<div class="overlay"><div class="dialog" data-stop="1"><h2>Welke kleur vraag je?</h2>
    <div class="suitpick">${[0, 1, 2, 3].map(s => `<button data-a="suit" data-s="${s}" class="${s === 1 || s === 2 ? 'red' : ''}">${E.SUIT_SYM[s]}<span>${E.SUIT_NAME[s]}</span></button>`).join('')}</div>
    <button class="ghost" data-a="close-ov">Annuleren</button></div></div>`;
}
function scrollLogEnd() { setTimeout(() => { const l = document.getElementById('loglist'); if (l) l.scrollTop = l.scrollHeight; }, 0); }
function overlayHTML() {
  const o = S.overlay;
  if (o === 'suit') return suitHTML();
  if (o === 'menu') {
    const isHost = S.session && S.session.role === 'host';
    let players = '';
    if (isHost && S.session.host.game) {
      const h = S.session.host;
      players = `<div class="box"><b>Spelers</b><div class="plist" style="margin-top:8px">${h.players.map((p, i) => i === 0 ? '' : `<div class="p"><span class="n">${esc(p.name)}</span>
        ${p.type === 'cpu' && !p.takenOver ? '<span class="tag">computer</span>' : `<span class="tag ${p.conn ? 'on' : 'off'}">${p.conn ? 'verbonden' : 'weg'}</span>
        <button class="small ${p.takenOver ? 'gold' : 'ghost'}" data-a="takeover" data-i="${i}">${p.takenOver ? 'Computer speelt' : 'Laat computer spelen'}</button>`}</div>`).join('')}</div></div>`;
    }
    const rc = (S.room && S.session && S.session.role === 'host') ? S.room.code : (S.lobby && S.lobby.code);
    const code = rc ? `<p class="hint">Speelruimte: <b>${esc(rc)}</b>${isHost && S.room && S.room.lan ? ' · wifi: <b>' + esc(S.room.lan) + '</b>' : ''}</p>` : '';
    return `<div class="overlay" data-a="close-ov"><div class="dialog" data-stop="1"><h2>Menu</h2>${code}
      <button data-a="go-rules-ov">Spelregels</button>
      <button data-a="log">Logboek</button>
      ${players}
      <button class="ghost" data-a="quit">${S.session && S.session.role === 'host' ? 'Speelruimte sluiten' : (S.session && S.session.role === 'client' ? 'Spel verlaten' : 'Stoppen')}</button>
      <button class="gold" data-a="close-ov">Verder spelen</button></div></div>`;
  }
  if (o === 'log') {
    const host = S.session && S.session.host && S.session.host.game;
    const log = host ? host.log : (S.fullLog && S.fullLog.length >= (S.view ? S.view.log.length : 0) ? S.fullLog : (S.view ? S.view.log : []));
    const html = log.map(l => /^Ronde \d/.test(l) ? `<div class="lr">${esc(l)}</div>` : `<div>${esc(l)}</div>`).join('');
    return `<div class="overlay" data-a="close-ov"><div class="dialog logdlg" data-stop="1"><h2>Logboek</h2><div class="loglist" id="loglist">${html || '<div class="hint">Nog niets gebeurd.</div>'}</div><button class="gold" data-a="close-ov">Sluiten</button></div></div>`;
  }
  if (o === 'rules') return `<div class="overlay" data-a="close-ov"><div class="dialog" data-stop="1">${RULES}<button class="gold" data-a="close-ov">Sluiten</button></div></div>`;
  if (o === 'confirm-quit') {
    return `<div class="overlay"><div class="dialog"><h2>Zeker weten?</h2><p class="hint">${S.session && S.session.role === 'host' ? 'Als je de speelruimte sluit, stopt het spel voor iedereen.' : 'Je kunt later opnieuw meedoen zolang het spel loopt.'}</p>
      <button class="gold" data-a="quit-yes">Ja, stoppen</button><button class="ghost" data-a="close-ov">Nee</button></div></div>`;
  }
  return '';
}
const RULES = `<div class="rules"><h2 style="color:var(--gold);font-family:Georgia,serif;font-weight:normal;margin:0">Spelregels</h2>
<h3>Doel</h3><p>Wie als eerste al zijn kaarten kwijt is, wint de ronde. Wie als eerste het ingestelde aantal rondes wint (3, 5 of 10), wint het spel.</p>
<h3>Kaarten</h3><p>Een spel van 52 kaarten met 2 jokers, voor 2 tot 6 spelers. Iedereen krijgt 7 kaarten (of 5, instelbaar). Eén kaart gaat open op de aflegstapel; de rest is de pakstapel.</p>
<h3>Je beurt</h3><p>Leg een kaart op de aflegstapel van <b>dezelfde kleur of dezelfde waarde</b>. Kun of wil je niet, dan pak je een kaart. Past die, dan mag je hem meteen spelen; anders is je beurt voorbij.</p>
<h3>Pestkaarten</h3><p><b>2:</b> de volgende speler pakt 2 kaarten.<br><b>Joker:</b> mag op alles; de volgende pakt 5 kaarten. Daarna mag er weer alles.<br><b>7:</b> je mag nog een keer.<br><b>8:</b> de volgende speler slaat een beurt over.<br><b>Boer:</b> mag op alles (behalve bij pakken); je kiest welke kleur er gespeeld moet worden.<br><b>Aas:</b> de speelrichting draait om.<br>Met <b>stapelen</b> aan mag je op een 2 of joker een 2 of joker leggen; de volgende pakt dan alles bij elkaar.</p>
<h3>Laatste kaart</h3><p>Heb je na je zet nog één kaart, dan moet je <b>"Laatste kaart!"</b> roepen: tik eerst op die knop en speel dan je kaart. Vergeet je het, dan pak je 2 strafkaarten.</p>
<h3>Uitgaan</h3><p>Standaard mag je niet uitgaan met een pestkaart (2, 7, 8, boer, aas of joker): dan moet je pakken. In de instellingen kun je dit toestaan.</p>
<h3>Bediening</h3><p>Tik op een kaart om hem te spelen; kaarten die niet passen zijn grijs. Tik op de stapel om te pakken. Pestkaarten hebben een gekleurde rand.</p></div>`;
function rulesHTML() { return `<div class="screen">${RULES}<button class="gold" data-a="home">Terug</button></div>`; }

// =====================================================================
//  QR-code
// =====================================================================
function drawQR(el, text) {
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(text); qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { el.textContent = ''; }
}

// =====================================================================
//  Bediening
// =====================================================================
async function doAct(a) {
  if (S.busy) return false;
  S.busy = true;
  const err = await S.session.act(a);
  S.busy = false;
  if (err) { toast(err); return false; }
  return true;
}
app.addEventListener('input', e => {
  if (e.target.id === 'name') S.name = e.target.value;
  if (e.target.id === 'code') S.joinCode = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (e.target.id === 'lan') S.lanAddr = e.target.value.trim();
});
app.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  if (el.dataset.a === 'close-ov' && e.target.closest('[data-stop]') && !e.target.closest('button')) return;
  const a = el.dataset.a, v = S.view;
  switch (a) {
    case 'home': S.screen = 'home'; break;
    case 'go-solo': saveName(); S.screen = 'solo'; break;
    case 'go-join': saveName(); S.screen = 'join'; break;
    case 'go-rules': S.screen = 'rules'; break;
    case 'go-rules-ov': S.overlay = 'rules'; break;
    case 'seg': {
      const [obj, k] = el.dataset.k.split('.');
      const val = isNaN(+el.dataset.v) ? el.dataset.v : +el.dataset.v;
      S[obj][k] = val;
      break;
    }
    case 'start-solo': startSolo(); return;
    case 'resume-solo': resumeSaved('ps-solo'); return;
    case 'resume-host': resumeSaved('ps-host'); return;
    case 'rejoin': { const c = LS.get('ps-client'); if (c) joinRoom(c.mode, c.target); return; }
    case 'host': LS.del('ps-host'); openRoom(null); return;
    case 'join-net':
      if (S.joinCode.length !== 6) { toast('Een code heeft 6 tekens.'); return; }
      joinRoom('internet', S.joinCode); return;
    case 'join-lan': {
      let t = S.lanAddr.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!t) { toast('Typ het adres dat de host laat zien.'); return; }
      if (!/:\d+$/.test(t)) t += ':8765';
      LS.set('ps-lan', t);
      joinRoom('lan', 'ws://' + t + '/ws'); return;
    }
    case 'add-cpu': { const err = S.session.host.addCpu(S.hostSet.level); if (err) toast(err); return; }
    case 'kick': S.session.host.removePlayer(el.dataset.pid); return;
    case 'start-host': { LS.set('ps-host-set', S.hostSet); const err = S.session.host.start(gameSettings(S.hostSet)); if (err) toast(err); return; }
    case 'save-base': { const b = (document.getElementById('base').value || '').trim(); if (b) { S.base = b; LS.set('ps-base', b); } break; }
    case 'leave': case 'leave-host': leaveSession(true); return;
    case 'menu': S.overlay = 'menu'; break;
    case 'log': S.overlay = 'log'; if (S.session && S.session.getLog) S.session.getLog(); render(); scrollLogEnd(); return;
    case 'close-ov': S.overlay = null; S.pendingWild = null; break;
    case 'quit': S.overlay = 'confirm-quit'; break;
    case 'quit-yes': leaveSession(true); return;
    case 'takeover': { const i = +el.dataset.i; const p = S.session.host.players[i]; S.session.host.takeOver(i, !p.takenOver); break; }
    case 'sort': S.sort = S.sort === 'suit' ? 'rank' : 'suit'; LS.set('ps-sort', S.sort); break;
    case 'deck': if (v && v.turn === v.you && !v.roundResult) { if (v.phase === 'drawn') { toast('Je hebt al gepakt: speel de kaart of pas.'); return; } await doAct({ type: 'draw' }); } return;
    case 'pass': await doAct({ type: 'pass' }); return;
    case 'lastcall': S.lastCall = !S.lastCall; break;
    case 'suit': { const P = S.pendingWild; S.overlay = null; S.pendingWild = null; if (P != null) await playCard(P, +el.dataset.s); render(); return; }
    case 'next-round': S.session.nextRound(); return;
    case 'new-game': S.dismissedRound = 0; S.session.newGame(); return;
    case 'dismiss-round': S.dismissedRound = v.round; break;
    case 'show-result': S.dismissedRound = 0; break;
    case 'to-menu': leaveSession(true); return;
  }
  render();
});
// kaart spelen door erop te tikken
async function playCard(id, suit) {
  const v = S.view;
  const a = { type: 'play', card: id };
  if (suit != null) a.suit = suit;
  if (v.hand.length === 2) a.last = !!S.lastCall;
  const okk = await doAct(a);
  if (okk) S.lastCall = false;
  return okk;
}
app.addEventListener('click', async e => {
  const c = e.target.closest('.hand .card');
  if (!c) return;
  const v = S.view; if (!v || v.roundResult) return;
  if (v.turn !== v.you) { toast('Je bent niet aan de beurt.'); return; }
  const id = +c.dataset.id;
  if (!(v.legal || []).includes(id)) {
    if (v.pending) toast(v.settings.stack ? 'Je moet pakken, of er een 2 of joker op leggen.' : 'Je moet ' + v.pending + ' kaarten pakken.');
    else if (v.phase === 'drawn') toast('Je mag alleen de gepakte kaart spelen, of passen.');
    else if (!v.settings.finishOnPest && v.hand.length === 1 && E.isPest(id)) toast('Met een pestkaart mag je niet uitgaan. Pak een kaart.');
    else toast('Die kaart past niet: speel ' + (v.wild ? 'iets anders' : E.SUIT_NAME[v.suit]) + ' of dezelfde waarde.');
    return;
  }
  if (E.effect(id) === 'wild') { S.pendingWild = id; S.overlay = 'suit'; render(); return; }
  await playCard(id);
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') return;      // toetsenbord open: niets doen
    if (S.screen === 'game') render();
  }, 150);
});

// Android terugknop
window.__terug = function () {
  if (S.toast) { S.toast = null; render(); return true; }
  if (S.overlay) { S.overlay = null; render(); return true; }
  if (S.screen === 'game') { S.overlay = 'menu'; render(); return true; }
  if (S.screen === 'lobby') { S.overlay = null; leaveSession(true); return true; }
  if (S.screen !== 'home') { S.screen = 'home'; render(); return true; }
  return false;
};

// =====================================================================
//  Start: link met code? pagina van de host op het thuisnetwerk?
// =====================================================================
function boot() {
  const h = location.hash || '';
  const m = h.match(/join=([A-Za-z0-9]{6})/);
  if (location.protocol === 'http:' && /lan/.test(h) && !isApp) {
    // geopend vanaf de telefoon van de host (thuisnetwerk)
    S.lanAddr = location.host;
    if (S.name) { render(); joinRoom('lan', 'ws://' + location.host + '/ws'); return; }
    S.screen = 'join'; render();
    return;
  }
  if (m) { S.joinCode = m[1].toUpperCase(); S.screen = 'join'; }
  render();
}
window.PS = { S, render, toast };   // voor testen
boot();
})();

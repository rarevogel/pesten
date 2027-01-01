// =====================================================================
//  Pesten - verbindingen
//  * MQTT over WebSocket (internet): via een gratis openbare broker
//  * WebSocket naar de telefoon die host is (thuisnetwerk)
//  Alle berichten zijn JSON-objecten.
// =====================================================================
(function (root) {
'use strict';

const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const TOPIC = 'rarevogel/pesten/v1/';

// ---------------- minimale MQTT 3.1.1-client (QoS 0) ----------------
const enc = new TextEncoder(), dec = new TextDecoder();
function varint(n) { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0); return out; }
function str(s) { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
function packet(type, body) { return new Uint8Array([type, ...varint(body.length), ...body]); }

class Mqtt {
  constructor(url, clientId) {
    this.url = url; this.clientId = clientId;
    this.handlers = {}; this.buf = new Uint8Array(0); this.pid = 1; this.subs = [];
    this.onStatus = () => {}; this.onMessage = () => {};
  }
  connect(timeout) {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = e => { if (!done) { done = true; try { this.ws && this.ws.close(); } catch (x) {} reject(e); } };
      const t = setTimeout(() => fail(new Error('timeout')), timeout || 6000);
      try { this.ws = new WebSocket(this.url, ['mqtt']); } catch (e) { clearTimeout(t); return fail(e); }
      this.ws.binaryType = 'arraybuffer';
      this.ws.onopen = () => {
        const body = [...str('MQTT'), 4, 0x02, 0, 45, ...str(this.clientId)];
        this.ws.send(packet(0x10, body));
      };
      this.ws.onerror = () => fail(new Error('verbinding mislukt'));
      this.ws.onclose = () => { clearTimeout(this.ping); if (!done) fail(new Error('gesloten')); else this.onStatus('closed'); };
      this.ws.onmessage = ev => {
        const d = new Uint8Array(ev.data);
        const b = new Uint8Array(this.buf.length + d.length); b.set(this.buf); b.set(d, this.buf.length); this.buf = b;
        this.parse(() => { if (!done) { done = true; clearTimeout(t); this.startPing(); resolve(); } });
      };
    });
  }
  startPing() { clearInterval(this.ping); this.ping = setInterval(() => { try { this.ws.send(new Uint8Array([0xC0, 0])); } catch (e) {} }, 20000); }
  parse(onConnack) {
    for (;;) {
      if (this.buf.length < 2) return;
      let mult = 1, len = 0, i = 1, b;
      do { if (i >= this.buf.length) return; b = this.buf[i++]; len += (b & 127) * mult; mult *= 128; } while (b & 128);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] >> 4, body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      if (type === 2) { if (body[1] === 0) onConnack(); else this.ws.close(); }
      else if (type === 3) {
        const tl = (body[0] << 8) | body[1];
        const topic = dec.decode(body.slice(2, 2 + tl));
        const payload = dec.decode(body.slice(2 + tl));
        try { this.onMessage(topic, JSON.parse(payload)); } catch (e) { console.warn('bericht', e); }
      }
    }
  }
  subscribe(topic) {
    const id = this.pid++;
    this.ws.send(packet(0x82, [id >> 8, id & 255, ...str(topic), 0]));
  }
  publish(topic, obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(packet(0x30, [...str(topic), ...enc.encode(JSON.stringify(obj))]));
    return true;
  }
  close() { clearInterval(this.ping); try { this.ws.send(new Uint8Array([0xE0, 0])); this.ws.close(); } catch (e) {} }
}

async function mqttConnect(clientId, onStatus) {
  let lastErr;
  for (const url of BROKERS) {
    const m = new Mqtt(url, clientId);
    try { onStatus && onStatus('verbinden met ' + url.split('/')[2].split(':')[0] + '…'); await m.connect(); m.url = url; return m; }
    catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('geen broker bereikbaar');
}

// ---------------- host-kant: verzamelt alle verbindingen ----------------
//  host.onMessage(connId, obj), host.onClose(connId); send(connId, obj)
class HostNet {
  constructor(code) {
    this.code = code; this.onMessage = () => {}; this.onClose = () => {}; this.onStatus = () => {};
    this.mqtt = null; this.lan = null;
  }
  async startInternet() {
    this.mqtt = await mqttConnect('ps-h-' + this.code + '-' + Math.random().toString(36).slice(2, 7), s => this.onStatus(s));
    this.mqtt.subscribe(TOPIC + this.code + '/h');
    this.mqtt.onMessage = (topic, obj) => { if (obj && obj.pid) this.onMessage('m:' + obj.pid, obj); };
    this.mqtt.onStatus = s => { if (s === 'closed') this.reconnectInternet(); };
    return this.mqtt.url;
  }
  async reconnectInternet() {
    this.onStatus('internetverbinding verbroken, opnieuw verbinden…');
    for (let i = 0; i < 100; i++) {
      await new Promise(r => setTimeout(r, Math.min(15000, 1000 * (i + 1))));
      try { await this.startInternet(); this.onStatus(''); this.onReconnect && this.onReconnect(); return; } catch (e) {}
    }
  }
  startLan() {
    // alleen in de Android-app: de app start een kleine webserver + WebSocket
    if (!root.AndroidHost) return null;
    root.__lan = {
      onOpen: id => {},
      onMessage: (id, text) => { try { this.onMessage('w:' + id, JSON.parse(text)); } catch (e) {} },
      onClose: id => this.onClose('w:' + id),
    };
    const addr = root.AndroidHost.startServer();
    this.lan = addr || null;
    return this.lan;
  }
  send(connId, obj) {
    if (!connId) return;
    if (connId.startsWith('m:') && this.mqtt) this.mqtt.publish(TOPIC + this.code + '/c/' + connId.slice(2), obj);
    else if (connId.startsWith('w:') && root.AndroidHost) root.AndroidHost.send(connId.slice(2), JSON.stringify(obj));
  }
  stop() {
    if (this.mqtt) this.mqtt.close();
    if (this.lan && root.AndroidHost) root.AndroidHost.stopServer();
  }
}

// ---------------- speler-kant ----------------
class ClientNet {
  constructor(pid) { this.pid = pid; this.onMessage = () => {}; this.onStatus = () => {}; this.closed = false; }
  async connectInternet(code) {
    this.mode = 'internet'; this.code = code;
    this.mqtt = await mqttConnect('ps-c-' + this.pid.slice(0, 8) + '-' + Math.random().toString(36).slice(2, 6), s => this.onStatus(s));
    this.mqtt.subscribe(TOPIC + code + '/c/' + this.pid);
    this.mqtt.onMessage = (topic, obj) => this.onMessage(obj);
    this.mqtt.onStatus = s => { if (s === 'closed' && !this.closed) this.retry(); };
  }
  connectLan(url) {
    this.mode = 'lan'; this.url = url;
    return new Promise((resolve, reject) => {
      let ok = false;
      const ws = new WebSocket(url);
      const t = setTimeout(() => { if (!ok) { try { ws.close(); } catch (e) {} reject(new Error('geen antwoord')); } }, 6000);
      ws.onopen = () => { ok = true; clearTimeout(t); this.ws = ws; resolve(); };
      ws.onerror = () => { if (!ok) { clearTimeout(t); reject(new Error('verbinding mislukt')); } };
      ws.onmessage = ev => { try { this.onMessage(JSON.parse(ev.data)); } catch (e) {} };
      ws.onclose = () => { if (ok && !this.closed) this.retry(); };
    });
  }
  async retry() {
    this.onStatus('verbinding verbroken, opnieuw verbinden…');
    for (let i = 0; i < 200 && !this.closed; i++) {
      await new Promise(r => setTimeout(r, Math.min(10000, 1000 * (i + 1))));
      try {
        if (this.mode === 'internet') await this.connectInternet(this.code); else await this.connectLan(this.url);
        this.onStatus(''); this.onReconnect && this.onReconnect(); return;
      } catch (e) {}
    }
  }
  send(obj) {
    obj.pid = this.pid;
    if (this.mode === 'internet') return this.mqtt && this.mqtt.publish(TOPIC + this.code + '/h', obj);
    if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
    return false;
  }
  close() { this.closed = true; if (this.mqtt) this.mqtt.close(); if (this.ws) try { this.ws.close(); } catch (e) {} }
}

const Net = { Mqtt, HostNet, ClientNet, BROKERS, TOPIC };
if (typeof module !== 'undefined') module.exports = Net; else root.Net = Net;
})(this);

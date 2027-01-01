import asyncio
from playwright.async_api import async_playwright
SHIM = """
(() => {
  let ws, queue = [];
  function open() {
    ws = new WebSocket('ws://127.0.0.1:8799/ws');
    ws.onopen = () => { queue.forEach(m => ws.send(m)); queue = []; };
    ws.onmessage = ev => { const m = JSON.parse(ev.data); const L = window.__lan; if (!L) return;
      if (m.ev === 'open') L.onOpen(m.id); else if (m.ev === 'msg') L.onMessage(m.id, m.text); else L.onClose(m.id); };
  }
  window.AndroidHost = {
    startServer() { open(); return '127.0.0.1:8765'; },
    send(id, text) { const m = id + '|' + text; if (ws && ws.readyState === 1) ws.send(m); else queue.push(m); },
    stopServer() {}, keepScreenOn() {},
  };
})();
"""
BLOCK = "Net.BROKERS.splice(0, Net.BROKERS.length, 'ws://127.0.0.1:1/none');"   # geen internet in deze test
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        hc = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        await hc.add_init_script(SHIM)
        host = await hc.new_page(); errs = []
        host.on('pageerror', lambda e: errs.append('host ' + str(e)))
        await host.goto('file:///home/claude/pesten/dist/index.html')
        await host.evaluate(BLOCK)
        await host.fill('#name', 'André')
        await host.click('text=Speelruimte starten')
        await host.wait_for_timeout(1500)
        await host.screenshot(path='test/shots/20-host-lan.png', full_page=True)
        clients = []
        for nm in ['Oma', 'Kees']:
            cc = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            c = await cc.new_page()
            c.on('pageerror', lambda e: errs.append('client ' + str(e)))
            await c.goto('http://127.0.0.1:8765/#lan')
            await c.fill('#name', nm)
            await c.click('text=Verbinden via wifi')
            clients.append(c)
        await host.wait_for_function("PS.S.lobby && PS.S.lobby.players.length === 3", timeout=15000)
        await clients[0].wait_for_timeout(500)
        await clients[0].screenshot(path='test/shots/21-client-lan-lobby.png')
        await host.click('text=Start spel')
        for c in clients: await c.wait_for_function("PS.S.view", timeout=15000)
        rounds = 0
        for step in range(3000):
            st = await host.evaluate('''async () => { const S = PS.S, v = S.view, h = S.session.host;
              if (v.gameOver) return 'over';
              if (v.roundResult) { h.nextRound(); return 'round'; }
              if (v.turn === v.you && !S.busy) { const e = await S.session.act(AI.next(h.game, v.you)); if (e) return 'err:' + e; }
              return 'ok'; }''')
            if st == 'round': rounds += 1
            for c in clients:
                await c.evaluate('''async () => { const S = PS.S, v = S.view; if (!v || v.roundResult || v.turn !== v.you || S.busy) return;
                  if (v.legal.length) { const c = v.legal[0]; const a = {type:'play', card: c, last: v.hand.length === 2}; if (Engine.effect(c) === 'wild') a.suit = 1; await S.session.act(a); }
                  else await S.session.act({type: v.phase === 'drawn' ? 'pass' : 'draw'}); }''')
            if st == 'over' or st.startswith('err'): print(st, 'rondes', rounds); break
            await host.wait_for_timeout(10)
        await clients[1].wait_for_timeout(500)
        await clients[1].screenshot(path='test/shots/22-client-lan-end.png')
        print('host totals', await host.evaluate('JSON.stringify(PS.S.view.players.map(p=>p.total))'))
        print('client totals', [await c.evaluate('JSON.stringify(PS.S.view.players.map(p=>p.total))') for c in clients])
        print('errors', errs)
        await b.close()
asyncio.run(main())

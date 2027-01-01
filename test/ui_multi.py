import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/pesten/dist/index.html'
PATCH = "Net.BROKERS.splice(0, Net.BROKERS.length, 'ws://127.0.0.1:9001/mqtt');"
async def page(b, name):
    ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    pg = await ctx.new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    await pg.goto(URL); await pg.evaluate(PATCH); await pg.fill('#name', name)
    return pg
async def step(pg):
    st = await pg.evaluate('''() => { const v = PS.S.view; if (!v) return 'none'; if (v.gameOver) return 'over'; if (v.roundResult) return 'round'; if (v.turn !== v.you || PS.S.busy) return 'wait'; if (PS.S.overlay === 'suit') return 'suit'; return v.legal.length ? 'play' : (v.phase === 'drawn' ? 'pass' : 'draw'); }''')
    if st == 'suit': await pg.click('[data-a="suit"][data-s="0"]')
    elif st == 'play':
        v = await pg.evaluate('({legal: PS.S.view.legal, n: PS.S.view.hand.length})')
        if v['n'] == 2 and not await pg.evaluate('PS.S.lastCall'): await pg.click('[data-a="lastcall"]')
        await pg.click(f'.hand .card[data-id="{v["legal"][-1]}"]', position={'x': 5, 'y': 40})
    elif st == 'draw': await pg.click('[data-a="deck"]')
    elif st == 'pass': await pg.click('[data-a="pass"]')
    return st
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        host = await page(b, 'André')
        await host.click('text=Speelruimte starten')
        await host.wait_for_function("PS.S.room && PS.S.room.internet.startsWith('verbonden')", timeout=15000)
        code = await host.evaluate('PS.S.room.code'); print('code', code)
        clients = []
        for nm in ['Oma', 'Kees']:
            c = await page(b, nm)
            await c.click('text=Meedoen'); await c.fill('#code', code); await c.click('[data-a="join-net"]')
            clients.append(c)
        await host.wait_for_function("PS.S.lobby && PS.S.lobby.players.length === 3", timeout=15000)
        await host.click('[data-a="add-cpu"]')
        await host.click('[data-k="hostSet.targetWins"][data-v="3"]')
        await host.click('[data-a="start-host"]')
        await host.evaluate('PS.S.session.host.opts.fast = true')
        rounds = 0
        for i in range(3000):
            await asyncio.sleep(0.03)
            sts = [await step(pg) for pg in [host] + clients]
            if sts[0] == 'over': break
            if sts[0] == 'round':
                rounds += 1
                if rounds == 2:   # client herlaadt en doet weer mee
                    await clients[0].reload(); await clients[0].evaluate(PATCH)
                    await clients[0].click('[data-a="rejoin"]'); await asyncio.sleep(1.5)
                await host.click('[data-a="next-round"]')
        tot_h = await host.evaluate('JSON.stringify(PS.S.view.players.map(p => p.total))')
        tot_c = [await c.evaluate('JSON.stringify(PS.S.view.players.map(p => p.total))') for c in clients]
        print('rondes', rounds, 'host', tot_h, 'clients', tot_c)
        if await clients[1].query_selector('[data-a="dismiss-round"]'): await clients[1].click('[data-a="dismiss-round"]')
        await clients[1].click('[data-a="log"]'); await asyncio.sleep(1.5)
        print('client logboek', await clients[1].evaluate('document.getElementById("loglist").children.length'), 'host', await host.evaluate('PS.S.session.host.game.log.length'))
        print('errors', host.errs, [c.errs for c in clients])
        await b.close()
asyncio.run(main())

import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file:///home/claude/pesten/dist/index.html')
        await pg.screenshot(path='test/shots/01-home.png')
        await pg.fill('#name', 'André')
        await pg.click('text=Tegen de computer'); await pg.click('[data-k="solo.cpus"][data-v="3"]'); await pg.click('[data-k="solo.targetWins"][data-v="3"]')
        await pg.screenshot(path='test/shots/00-setup.png')
        await pg.click('text=Start')
        await pg.evaluate('() => { PS.S.session.host.opts.fast = true; }')
        rounds = 0; acts = {}; shot = 0
        for step in range(6000):
            await pg.wait_for_timeout(15)
            st = await pg.evaluate('''() => { const v = PS.S.view; if (!v) return 'none';
               if (v.gameOver) return 'over'; if (v.roundResult) return 'round';
               if (v.turn !== v.you || PS.S.busy) return 'wait'; if (PS.S.overlay === 'suit') return 'suit'; return v.legal.length ? 'play' : (v.phase === 'drawn' ? 'pass' : 'draw'); }''')
            acts[st] = acts.get(st, 0) + 1
            if st == 'over': break
            if st == 'round':
                rounds += 1
                if rounds == 1: await pg.screenshot(path='test/shots/03-round.png')
                await pg.click('[data-a="next-round"]'); continue
            if st == 'suit':
                await pg.screenshot(path='test/shots/04-suit.png'); await pg.click('[data-a="suit"][data-s="1"]'); continue
            if st == 'play':
                if shot == 0 and step > 30: await pg.screenshot(path='test/shots/02-play.png'); shot = 1
                v = await pg.evaluate('({legal: PS.S.view.legal, n: PS.S.view.hand.length})')
                if v['n'] == 2 and not await pg.evaluate('PS.S.lastCall'): await pg.click('[data-a="lastcall"]')
                await pg.click(f'.hand .card[data-id="{v["legal"][0]}"]', position={'x': 5, 'y': 40})
            elif st == 'draw': await pg.click('[data-a="deck"]')
            elif st == 'pass': await pg.click('[data-a="pass"]')
        v = await pg.evaluate('({round: PS.S.view.round, wins: PS.S.view.players.map(p => p.wins), winners: PS.S.view.winners})')
        print('rondes', rounds, v, acts)
        print('errors', errs)
        await b.close()
asyncio.run(main())

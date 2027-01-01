"""App-icoon: een 8, een 2 en een joker (pestkaarten) als adaptive icon."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
SS = 4                       # supersampling
N = 432                      # 108 dp bij xxxhdpi
def font(sz, bold=True):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
def sym_font(sz):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
def card(w, h, spec, mono=False):
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = w // 9
    rank, suit = spec
    d.rounded_rectangle([0, 0, w - 1, h - 1], r, fill=(255, 255, 255, 255) if mono else ((255, 247, 224, 255) if rank == 'J' else (251, 250, 244, 255)), outline=None if mono else (40, 40, 40, 80), width=SS * 2)
    if mono: return im
    if rank == 'J':
        purple = (107, 46, 168, 255)
        d.text((w * 0.5, h * 0.46), '★', font=sym_font(int(h * 0.5)), fill=purple, anchor='mm')
        d.text((w * 0.5, h * 0.82), 'JOKER', font=font(int(h * 0.11)), fill=purple, anchor='mm')
        return im
    col = (200, 40, 58, 255) if suit in '♥♦' else (27, 27, 34, 255)
    d.text((w * 0.12, h * 0.05), rank, font=font(int(h * 0.2)), fill=col)
    d.text((w * 0.13, h * 0.24), suit, font=sym_font(int(h * 0.16)), fill=col)
    d.text((w * 0.55, h * 0.6), suit, font=sym_font(int(h * 0.46)), fill=col, anchor='mm')
    return im
def compose(mono=False):
    S = N * SS
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    cw, ch = int(S * 0.30), int(S * 0.43)
    for spec, ang, dx, dy in [(('8', '♣'), 20, -0.11, 0.025), (('2', '♥'), 0, 0.0, -0.01), (('J', ''), -20, 0.11, 0.025)]:
        c = card(cw, ch, spec, mono).rotate(ang, resample=Image.BICUBIC, expand=True)
        x, y = int(S / 2 + dx * S - c.width / 2), int(S / 2 + dy * S - c.height / 2)
        if not mono:
            sh = Image.new('RGBA', c.size, (0, 0, 0, 0))
            sh.putalpha(c.split()[3].point(lambda a: a * 0.45))
            sh = sh.filter(ImageFilter.GaussianBlur(SS * 6))
            im.alpha_composite(sh, (x + SS * 4, y + SS * 8))
        im.alpha_composite(c, (x, y))
    return im.resize((N, N), Image.LANCZOS)
res = 'android/app/src/main/res'
fg = compose(); mono = compose(True)
for dens, scale in [('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)]:
    n = int(108 * scale)
    fg.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{dens}/ic_launcher_foreground.png')
    mono.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{dens}/ic_launcher_monochrome.png')
    # oud formaat (48 dp): rond groen vlak met de kaarten
    m = int(48 * scale); big = m * 4
    leg = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(leg).ellipse([0, 0, big - 1, big - 1], fill=(90, 22, 34, 255))
    f2 = fg.resize((int(big * 108 / 72), int(big * 108 / 72)), Image.LANCZOS)
    leg.alpha_composite(f2, ((big - f2.width) // 2, (big - f2.height) // 2))
    leg.resize((m, m), Image.LANCZOS).save(f'{res}/mipmap-{dens}/ic_launcher.png')
# voorbeeld voor de README
prev = Image.new('RGBA', (N, N), (90, 22, 34, 255)); prev.alpha_composite(fg)
mask = Image.new('L', (N, N), 0); ImageDraw.Draw(mask).ellipse([0, 0, N - 1, N - 1], fill=255)
out = Image.new('RGBA', (N, N), (0, 0, 0, 0)); out.paste(prev, (0, 0), mask); out.save('icon-preview.png')
print('ok')

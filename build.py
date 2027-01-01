#!/usr/bin/env python3
"""Bouwt web/index.html (alles in één bestand) en kopieert die naar de Android-assets."""
import os, shutil
here = os.path.dirname(os.path.abspath(__file__))
w = os.path.join(here, 'web')
parts = ['vendor/qrcode.js', 'js/engine.js', 'js/ai.js', 'js/net.js', 'js/host.js', 'js/ui.js']
js = '\n'.join(open(os.path.join(w, p), encoding='utf-8').read() for p in parts)
js = js.replace('</script', '<\\/script')
tpl = open(os.path.join(w, 'template.html'), encoding='utf-8').read()
out = tpl.replace('/*@JS@*/', js)
os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
open(os.path.join(here, 'dist', 'index.html'), 'w', encoding='utf-8').write(out)
a = os.path.join(here, 'android', 'app', 'src', 'main', 'assets')
if os.path.isdir(os.path.dirname(a)):
    os.makedirs(a, exist_ok=True)
    shutil.copy(os.path.join(here, 'dist', 'index.html'), os.path.join(a, 'index.html'))
print('dist/index.html', len(out), 'bytes')

#!/usr/bin/env python3
"""Select-screen portraits for out/art/portraits_4x (the fallback when img/Portraits is not supplied).

KI1: kinst/assets/hud_boot/NN_44x46.png (NN = 01..11) -> ki1_NN.png
KI2: kinst2/assets/boot/NN_64x576.png (NN = 12..22), a strip of 9 64x64 frames -> ki2_NN_f0..f8.png (+ ki2_NN.png)
Every frame is enlarged 4x with Lanczos (the project's own set was made with an AI upscaler; this needs no GPU).
  python build-portraits.py <ki-arcade/out/art>
"""
import os, sys
from PIL import Image

ART = sys.argv[1]
OUT = os.path.join(ART, 'portraits_4x')
os.makedirs(OUT, exist_ok=True)

def up(im):
    return im.resize((im.width * 4, im.height * 4), Image.LANCZOS)

n = 0
for i in range(1, 12):
    src = os.path.join(ART, 'kinst', 'assets', 'hud_boot', '%02d_44x46.png' % i)
    up(Image.open(src).convert('RGBA')).save(os.path.join(OUT, 'ki1_%02d.png' % i)); n += 1
for i in range(12, 23):
    strip = Image.open(os.path.join(ART, 'kinst2', 'assets', 'boot', '%02d_64x576.png' % i)).convert('RGBA')
    up(strip).save(os.path.join(OUT, 'ki2_%02d.png' % i)); n += 1
    for f in range(9):
        up(strip.crop((0, f * 64, 64, f * 64 + 64))).save(os.path.join(OUT, 'ki2_%02d_f%d.png' % (i, f))); n += 1
print('portraits:', n, 'files in', OUT)

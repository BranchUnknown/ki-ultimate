# Run from ki-ultimate: python tools/ki1-select-sheets.py
# Build img/ki1-select/<group>.png: the KI1 select screen's rotating fighters (boot hud groups, 20 frames = one full turn).
# The arcade frames change height through the turn (the figure's top rises and falls up to 8 px), which reads as bobbing
# on the big menu art (user: remove it, 2026-11-13). So each frame is scaled uniformly to the turn's median height, its
# feet put on one baseline, and centred horizontally on its anchor (index.json x), then packed side by side with gutters.
# Only the KI1-only fighters the main-menu dossier needs (js/ui/menu-dossier.js): 27 Thunder, 33 Cinder, 37 Riptor, 43 Eyedol.
from PIL import Image;import json,statistics
src='../ki-arcade/out/art/kinst/assets/hud_boot';out='img/ki1-select'
idx={a['index']:a for a in json.load(open(src+'/index.json'))['assets']}
P=6;meta=[]
for g in (27,33,37,43):
  fr=idx[g]['frames'];parts=[]
  for f in fr:
    im=Image.open(src+'/'+f['file']).convert('RGBA');b=im.getchannel('A').point(lambda a:255 if a>40 else 0).getbbox()
    parts.append((im.crop(b),f['x']-b[0]))           # opaque part, anchor x within it
  H0=statistics.median(p.height for p,_ in parts);scaled=[]
  for p,ax in parts:
    k=H0/p.height;scaled.append((p.resize((max(1,round(p.width*k)),round(H0)),Image.LANCZOS),ax*k))
  left=max(ax for _,ax in scaled);right=max(p.width-ax for p,ax in scaled)
  W=round(left+right)+2*P;H=round(H0)+2*P;sheet=Image.new('RGBA',(W*len(fr),H),(0,0,0,0))
  for i,(p,ax) in enumerate(scaled):sheet.alpha_composite(p,(i*W+P+round(left-ax),H-P-p.height))
  sheet.save(f'{out}/{g}.png',optimize=True);meta.append([g,W,H,len(fr)])
print(json.dumps(meta).replace(' ',''))

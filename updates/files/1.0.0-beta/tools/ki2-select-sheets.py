# Run from ki-ultimate: python tools/ki2-select-sheets.py
# Rebuild img/ki2-select/<group>.png: register every frame of a KI2 boot select animation on its lower body (the feet stay
# planted), relative to the middle frame, so only the breathing motion remains; pack into a sheet with gutters.
from PIL import Image;import json,numpy as np,sys
src='../ki-arcade/out/art/kinst2/assets/boot';out='img/ki2-select'
idx={a['index']:a for a in json.load(open(src+'/index.json'))['assets']}
P=8;meta=[]
for g in range(51,72,2):
  fr=idx[g]['frames'];A=[np.asarray(Image.open(src+'/'+f['file']).convert('RGBA')).astype(float) for f in fr]
  H=max(a.shape[0] for a in A)+2*P;W=max(a.shape[1] for a in A)+2*P
  def canvas(a,dx,dy):c=np.zeros((H,W,4));c[P+dy:P+dy+a.shape[0],P+dx:P+dx+a.shape[1]]=a;return c
  ref=canvas(A[5],0,0);lo=int(H*0.6);shifts=[]
  for a in A:
    best=min(((np.abs(canvas(a,dx,dy)[lo:]-ref[lo:]).mean(),dx,dy) for dx in range(-6,7) for dy in range(-6,7)));shifts.append(best[1:])
  frames=[canvas(a,dx,dy) for a,(dx,dy) in zip(A,shifts)]
  res=[round(np.abs(frames[k+1]-frames[k])[...,:3].mean(),1) for k in range(9)]
  sheet=np.concatenate(frames,axis=1).clip(0,255).astype(np.uint8);Image.fromarray(sheet,'RGBA').save(f'{out}/{g}.png',optimize=True)
  meta.append([g,W,H]);print(g,shifts,res,file=sys.stderr)
print(json.dumps(meta).replace(' ',''))

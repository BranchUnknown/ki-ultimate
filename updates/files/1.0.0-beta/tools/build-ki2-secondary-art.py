"""Decode KI2's real 200-entry secondary pointer tables, including chunks omitted by linear dumps."""
from pathlib import Path
import sys,os,struct,json
root=Path(__file__).resolve().parents[1];arcade=root.parent/'ki-arcade';os.chdir(arcade);sys.path.insert(0,str(arcade/'tools'));sys.argv=['artdump.py','kinst2'];import artdump as art
p=root/'js/engine/gen/ki2-stream-art.js';meta=json.loads(p.read_text().split('globalThis.KINativeKI2StreamArt=',1)[1].strip().rstrip(';'));out=root/'assets/native-ki2-streams';tables={};chunks={};count=0
for t in range(1,12):
 lba=struct.unpack_from('<I',art.prog,0x880162d0-art.B+12*(t-1))[0];data=art.disk.read(lba,0x1500);table=art.disk.read(lba+0x1504,4);offsets=[struct.unpack_from('<I',table,800+n*4)[0]-0x880d8000 for n in range(200)];tables[str(t)]=offsets;chunks[str(t)]={}
 for co in sorted(set(offsets)):
  aid,n,size=struct.unpack_from('<HHI',data,co);assert n<=400 and size>8+4*n,(t,co,aid,n,size);frames=[]
  for index in range(n):
   rel=struct.unpack_from('<I',data,co+8+index*4)[0];off=co+rel
   if rel>=size-16 or off>=len(data)-64:frames.append({'empty':True,'offset':0x50000000+lba*512+off});continue
   name='f%d-%x.png'%(lba,off)
   try:
    info,encoded=art.decode_frame(data,off,[(i*2,0,0) for i in range(128)]);raw=bytearray(len(encoded));pal=art.palette(art.costume_palette(t,0));preview=bytearray(len(encoded))
    for i in range(0,len(raw),4):raw[i:i+4]=bytes((encoded[i],encoded[i+3],0,255));preview[i:i+4]=bytes((*pal[encoded[i]//2],encoded[i+3]))
    info['colorIndexed']=True;info['previewPalette']=art.costume_palette(t,0)
   except (ValueError,IndexError,struct.error):
    info,preview,idx=art.decode_additive(data,off,art.default_ramp(t));raw=bytearray(len(idx)*4)
    for i,v in enumerate(idx):raw[i*4:i*4+4]=bytes((v,0,0,255 if v else 0))
    info['indexedRamp']=True
   if not (out/name).exists():art.png(str(out/name),info['w'],info['h'],raw);count+=1
   previewName=('preview-p'+str(info['previewPalette'])+'-' if 'previewPalette' in info else 'preview-r'+str(art.default_ramp(t))+'-')+name
   if not (out/previewName).exists():art.png(str(out/previewName),info['w'],info['h'],preview)
   info.update(file=name,asset='assets/native-ki2-streams/'+name,previewAsset='assets/native-ki2-streams/'+previewName,sourceScale=1,offset=0x50000000+lba*512+off);frames.append(info)
  chunks[str(t)][str(co)]=frames
meta['secondaryTables']=tables;meta['residentSecondary']=chunks;p.write_text('// Generated from the arcade disk by build-ki2-stream-art.py, build-ki2-stream-dependencies.py and build-ki2-secondary-art.py.\nglobalThis.KINativeKI2StreamArt='+json.dumps(meta,separators=(',',':'))+';\n')
print('Decoded 2200 secondary pointer bindings; '+str(count)+' additional unique native overlay frames')

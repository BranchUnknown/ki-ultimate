"""Palette-indexed KI2 streamed chunks from the arcade disk, with immutable source headers.
Normal indices use R=index*2, G=coverage, A=255, so texture upload cannot corrupt edge indices.
"""
from pathlib import Path
import sys,os,struct,json,importlib.util
root=Path(__file__).resolve().parents[1];arcade=root.parent/'ki-arcade';os.chdir(arcade);sys.path.insert(0,str(arcade/'tools'));sys.argv=['artdump.py','kinst2'];import artdump as art
out=root/'assets/native-ki2-streams';out.mkdir(parents=True,exist_ok=True);banks={};written=set();palette=[]
for row in range(128):
 colors=[art.rgb555(struct.unpack_from('<H',art.PALBANK,row*256+i*2)[0]) for i in range(128)]
 for col in range(160):palette.extend((*colors[max(0,min(127,col-31))],255))
art.png(str(out/'palettes.png'),160,128,bytes(palette))
for t in range(1,12):
 for effect in range(13):
  table=0x880164d8+effect*0x58;lba,sectors=struct.unpack_from('<IH',art.prog,table-art.B+(t-1)*8)
  if not sectors:continue
  data=art.disk.read(lba,sectors);sections=[]
  for section,(chunk,aid,offsets,size) in enumerate(art.chunks(data)):
   frames=[]
   for index,rel in enumerate(offsets):
    off=chunk+rel
    if rel>=size-16 or off>=len(data)-64:frames.append({'empty':True,'offset':0x50000000+lba*512+off});continue
    name='f%d-%x.png'%(lba,off);asset='assets/native-ki2-streams/'+name
    try:
     info,encoded=art.decode_frame(data,off,[(i*2,0,0) for i in range(128)])
     raw=bytearray(len(encoded))
     for p in range(0,len(raw),4):raw[p:p+4]=bytes((encoded[p],encoded[p+3],0,255))
     info['colorIndexed']=True
     pal=86 if t==5 and effect==5 else art.costume_palette(t,0)
     info['previewPalette']=pal
     colors=[art.rgb555(struct.unpack_from('<H',art.PALBANK,pal*256+i*2)[0]) for i in range(128)]
     preview=bytearray(len(raw))
     for p in range(0,len(raw),4):preview[p:p+4]=bytes((*colors[raw[p]//2],raw[p+1]))
    except (ValueError,IndexError,struct.error):
     info,preview,indices=art.decode_additive(data,off,art.default_ramp(t));raw=bytearray(len(indices)*4)
     for i,v in enumerate(indices):raw[i*4:i*4+4]=bytes((v,0,0,255 if v else 0))
     info['indexedRamp']=True
    if name not in written:
     art.png(str(out/name),info['w'],info['h'],raw);written.add(name)
    previewName=('preview-p'+str(info['previewPalette'])+'-' if 'previewPalette' in info else 'preview-r'+str(art.default_ramp(t))+'-')+name
    if not (out/previewName).exists():art.png(str(out/previewName),info['w'],info['h'],preview)
    info.update(file=name,asset=asset,previewAsset='assets/native-ki2-streams/'+previewName,sourceScale=1,offset=0x50000000+lba*512+off)
    frames.append(info)
   sections.append({'id':aid,'section':section,'frames':frames})
  banks[str(t)+':'+str(effect)]={'type':t,'effect':effect,'lba':lba,'sectors':sectors,'sections':sections}
# Read the real handler pointer lists, rather than assuming opcode names from old disassemblies.
ptr=lambda a:struct.unpack_from('<I',art.prog,a-art.B)[0]
win=[(ptr(0x880163b4+i*4)-0x880164d8)//0x58 for i in range(1)]
fx=[(ptr(0x8800c37c+i*4)-0x880164d8)//0x58 for i in range(5)]
meta={'banks':banks,'winTables':win,'fxTables':fx,'paletteAsset':'assets/native-ki2-streams/palettes.png'}
(root/'js/engine/gen/ki2-stream-art.js').write_text('// Generated from kinst2_l14.bin and disk/kinst2.raw by tools/build-ki2-stream-art.py.\nglobalThis.KINativeKI2StreamArt='+json.dumps(meta,separators=(',',':'))+';\n')
print('Decoded '+str(len(banks))+' KI2 stream banks, '+str(len(written))+' unique indexed frames plus previews; table selectors '+str(fx))

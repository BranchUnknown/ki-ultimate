"""Build indexed compressed-image bundles so each fighter art folder needs one HTTP request."""
from pathlib import Path
import argparse,json,struct,time
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parents[2]/'ki-arcade'/'out'/'art'
def build(meta):
 directory=meta.parent;high='_4x' in directory.parent.name
 data=json.loads(meta.read_text(encoding='utf-8-sig'));files={}
 for animation in data['anims']:
  for frame in animation['frames']:
   if not frame or not frame.get('file') or not frame.get('w'):continue
   original=frame['file'];preferred=str(Path(original).with_suffix('.webp')) if high else original
   candidate=directory/preferred
   if not candidate.is_file():candidate=directory/original
   if candidate.is_file():files[candidate.relative_to(directory).as_posix()]=candidate
 target=directory/'textures.kipack'
 newest=max([meta.stat().st_mtime]+[p.stat().st_mtime for p in files.values()])
 if target.is_file() and target.stat().st_mtime>=newest:return 0,0
 entries={};offset=0
 for name,path in sorted(files.items()):
  size=path.stat().st_size;entries[name]=[offset,size,'image/webp' if name.endswith('.webp') else 'image/png'];offset+=size
 header=json.dumps(entries,separators=(',',':')).encode();temp=target.with_suffix('.kipack.tmp')
 with temp.open('wb') as out:
  out.write(b'KITP'+struct.pack('<I',len(header))+header)
  for name in sorted(entries):out.write(files[name].read_bytes())
 temp.replace(target);return len(files),target.stat().st_size
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--base-only',action='store_true');parser.add_argument('--workers',type=int,default=4);args=parser.parse_args()
 metas=sorted(ROOT.glob('kinst*/fighters*/*/meta.json'))
 metas=[p for p in metas if p.parent.parent.name!='fighters_v2' and (not args.base_only or p.parent.parent.name in ('fighters','fighters_4x'))]
 start=time.perf_counter();count=total=0
 with ThreadPoolExecutor(max_workers=args.workers) as pool:
  for n,(frames,size) in enumerate(pool.map(build,metas),1):
   count+=frames;total+=size
   if n%22==0 or n==len(metas):print(f'{n}/{len(metas)} bundles checked; {count} images packed; {total/1048576:.1f} MB written',flush=True)
 print(f'Done in {time.perf_counter()-start:.1f}s',flush=True)

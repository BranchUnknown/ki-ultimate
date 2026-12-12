# Video Test thumbnails (Ultratech Labs / Developer > Videos): for each KI1 clip and KI2 movie, the first frame of its
# disk stream that is not black (fades start black), from the exported stills (tools/build-media-frames.js).
# Writes assets/stills/video-thumbs.json: {ki1: [path or null] x 99, ki2: [path or null] x 31}, paths relative to the site.
#   KI1 clip n -> stream u16 at 0x8803DC12 + 28n (the FMV directory: the halfword just before entry n at 0x8803DC18 + 28n); streams are media/NN or format-3 stills
#   table-NN.png. KI2 movie n -> file byte at 0x8803B7F4 + 16n; test slot 30 plays the unreferenced file 2.
import json, os
from PIL import Image, ImageStat
here = os.path.dirname(os.path.abspath(__file__))
site = os.path.normpath(os.path.join(here, '..'))
arcade = os.path.normpath(os.path.join(site, '..', 'ki-arcade', 'out'))
stills = os.path.join(site, 'assets', 'stills')

def first_visible(game, stream):
    d = os.path.join(stills, 'ki%d' % game, 'media', '%02d' % stream)
    if os.path.isdir(d):
        frames = json.load(open(os.path.join(d, 'manifest.json')))['frames']
        pick = frames[0]['file']
        for f in frames:
            im = Image.open(os.path.join(d, f['file'])).convert('L')
            if ImageStat.Stat(im).mean[0] > 12: pick = f['file']; break
        return 'assets/stills/ki%d/media/%02d/%s' % (game, stream, pick)
    p = os.path.join(stills, 'ki%d' % game, 'table-%d.png' % stream)
    return 'assets/stills/ki%d/table-%d.png' % (game, stream) if os.path.exists(p) else None

ki1 = open(os.path.join(arcade, 'kinst_l15d.bin'), 'rb').read()
ki2 = open(os.path.join(arcade, 'kinst2_l14.bin'), 'rb').read()
u16 = lambda b, a: b[a - 0x88000000] | b[a - 0x88000000 + 1] << 8
out = {
    'ki1': [first_visible(1, u16(ki1, 0x8803DC12 + 28 * n)) for n in range(99)],
    'ki2': [first_visible(2, 2 if n == 30 else ki2[0x8803B7F4 + 16 * n - 0x88000000]) for n in range(31)],
}
json.dump(out, open(os.path.join(stills, 'video-thumbs.json'), 'w'), indent=1)
print('ki1', sum(x is not None for x in out['ki1']), '/ 99; ki2', sum(x is not None for x in out['ki2']), '/ 31')

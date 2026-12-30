#!/usr/bin/env python3
"""DCS track index for the game's sound player: out/dcs/<game>/catalog.txt (DCS Explorer --tracks) ->
out/dcs/<game>/tracks.json = { "<command hex>": [channel, type, loop, ms] } for every track with a rendered WAV
(tracks/track__<command>.wav). Type 1 = play (2 = defer etc. are control tracks without audio of their own).

  python tools/dcs_index.py kinst kinst2
"""
import sys, os, re, json, tempfile
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
for g in sys.argv[1:] or ['kinst', 'kinst2']:
    d = os.path.join(R, 'out', 'dcs', g); out = {}
    on = False
    for l in open(os.path.join(d, 'catalog.txt'), encoding='utf-8', errors='replace'):
        if l.startswith('----- Track index'): on = True; continue
        if not on: continue
        m = re.match(r'([0-9a-f]{2}) ([0-9a-f]{2})\s+(\d+)\s+(\d+) (\w+)\s+([\d.]+)ms(\(loop\))?', l)
        if not m: continue
        cmd = m.group(1) + m.group(2)
        if not os.path.exists(os.path.join(d, 'tracks', 'track__' + cmd + '.wav')): continue
        out[cmd] = [int(m.group(3)), int(m.group(4)), 1 if m.group(7) else 0, float(m.group(6))]
    # loop start of looping tracks (5th field, ms): the rendered WAV is the intro + one pass of the track
    # program's Loop { } body, so a player loops from the end of the intro. From DCS Explorer --programs
    # (programs.txt): the Wait(n) frames (7.68 ms each) before the Loop.
    pf = os.path.join(d, 'programs.txt'); bad = 0; nl = 0
    if os.path.exists(pf):
        cur = None; pre = 0; body = 0; inloop = False; ended = False
        def done():
            global bad, nl
            # a Loop { } whose body reaches End (KI1 $001A, the Colosseum ending: one pass, then a fade) never repeats
            if cur and cur in out and ended: out[cur][2] = 0; return
            if cur and cur in out and out[cur][2] and inloop:
                out[cur].append(round(pre * 7.68, 2)); nl += 1
                if abs((pre + body) * 7.68 - out[cur][3]) > 8: bad += 1
        for l in open(pf, encoding='utf-8', errors='replace'):
            m = re.match(r'Track \$([0-9a-f]{4}) ', l)
            if m: done(); cur = m.group(1); pre = 0; body = 0; inloop = False; ended = False; continue
            code = l.split('//')[0]
            waits = [int(x) for x in re.findall(r'Wait\((\d+)\)', code)]
            if 'Loop {' in code:
                k = code.index('Loop {'); pre += sum(int(x) for x in re.findall(r'Wait\((\d+)\)', code[:k])); inloop = True; continue
            if inloop and re.match(r'\s*}\s*$', code): inloop = 'closed'
            if inloop is True and re.search(r'(^|\s)End;', code): ended = True
            if inloop: body += sum(waits)
            else: pre += sum(waits)
        done()
        print(g, nl, 'loop points,', bad, 'not matching the rendered length')
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=d, prefix='tracks-', suffix='.tmp', delete=False) as temp:
            temp_path = temp.name
            json.dump(out, temp)
        os.replace(temp_path, os.path.join(d, 'tracks.json'))
    finally:
        if temp_path is not None and os.path.exists(temp_path):
            os.unlink(temp_path)
    print(g, len(out), 'tracks')

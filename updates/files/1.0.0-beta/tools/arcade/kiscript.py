#!/usr/bin/env python3
"""Arcade KI1 v1.5d fighter-script disassembler.

VM ($88006670 ScriptRun, dispatch $880067A8): a script is a stream of 2-byte steps
    (frame, dur)   frame != 0: show frame `frame` for `dur` ticks (dur << 16 / anim rate +$42)
    (0, cmd)       command cmd (jump table $88033900, 88 entries), operands follow
Operand formats were measured by running every handler in the emulator (out/vm_lengths.js):
    'P' = 32-bit pointer at the next 4-aligned address.
Usage: kiscript.py [type ...]      (type 1 Jago .. 11 Eyedol)   -> stdout
"""
import sys, re

B = 0x88000000
GAME = 'kinst'
if len(sys.argv) > 1 and sys.argv[1] in ('kinst', 'kinst2'): GAME = sys.argv.pop(1)
D = open({'kinst': 'out/kinst_l15d.bin', 'kinst2': 'out/kinst2_l14.bin'}[GAME], 'rb').read()
CHARS = {'kinst': ['?', 'Jago', 'TJ Combo', 'Spinal', 'Thunder', 'Glacius', 'Fulgore', 'Cinder', 'Sabrewulf', 'Orchid',
                   'Riptor', 'Eyedol'],
         'kinst2': ['?', 'Jago', 'Combo', 'Spinal', 'Tusk', 'Glacius', 'Fulgore', 'Kim Wu', 'Sabrewulf', 'Orchid',
                    'Maya', 'Gargos']}[GAME]
# per-character table bases (u32 per type at base + 4*type); KI2 bases found by the code that uses them
TB = {'kinst': {'idle': 0x88033A5C, 'walk': 0x88033A88, 'moves': 0x88033AE0, 'reactions': 0x88033B0C,
                'hitrecs': 0x88033BE8, 'landing': 0x88033C6C, 'idlecycle': 0x88033C98, 'blocks': 0x88033CEC,
                'cancels': 0x88033D44, 'sounds': 0x88033D70, 'land2': 0x88033C40},
      'kinst2': {'idle': 0x8802FC3C, 'walk': 0x8802FC68, 'moves': 0x8802FCC0, 'reactions': 0x8802FCEC,
                 'hitrecs': 0x8802FDC8, 'landing': 0x8802FE4C, 'idlecycle': 0x8802FE78, 'blocks': 0x8802FED0,
                 'cancels': 0x8802FF28, 'sounds': 0x8802FF54, 'land2': 0x8802FE20}}[GAME]
BLOCK_END = {'kinst': 0x8807E70C, 'kinst2': 0x8808FFE0}[GAME]

def b(a):
    o = a - B
    return D[o] if 0 <= o < len(D) else None
def w32(a):
    o = a - B
    return int.from_bytes(D[o:o + 4], 'little') if 0 <= o < len(D) - 3 else None
def s8(v): return v - 256 if v >= 128 else v

# name, operand format (b u8, s s8, h u16, H s16, x pad byte, P aligned ptr), flow
# flow: None = continues, 'end' = script stops / leaves, 'goto' = unconditional branch, 'br' = conditional branch
CMDS = {
    0x00: ('END_MOVE', '', 'end'),
    0x01: ('SET_FIELD16', 'bb', None),          # u16 field[off] = val (byte)
    0x02: ('SET_VY_IF_LOW', 'H', None),          # if height(+98) < 1.0: vy(+10) = v
    0x03: ('IDLE_LOOP', '', 'end'),
    0x04: ('HITBOX', 'bbssssssss', None),        # life, hit record, 4 x (x,y)
    0x05: ('IF_HELD_GOTO', 'bxP', 'br'),         # held & mask
    0x06: ('SET_INPUT_MASK', 'h', None),         # +50 and +52
    0x07: ('GOTO', 'P', 'goto'),
    0x08: ('THREAT_RANGE', 'bb', None),          # dist ($FF = 300), block type
    0x09: ('HOLD_WHILE_BACK', '', None),         # rewinds one step while back is held
    0x0A: ('ON_BUTTON_CHAIN', 'hP', None),       # +60 = mask, +64 = script
    0x0B: ('LOOP_BACK_UNTIL_LAND', 'bb', None),
    0x0C: ('CLR_CHAIN_GOTO', 'P', 'goto'),
    0x0D: ('IF_HELD_GOTO2', 'bxP', 'br'),
    0x0E: ('SET_VY', 'H', None),
    0x0F: ('HALVE_VX', '', None),
    0x10: ('DRAW_IN_FRONT', 'bx', None),
    0x11: ('SET_VX', 'H', None),
    0x12: ('SET_FIELD8', 'bb', None),
    0x13: ('FACE_OPPONENT', '', None),
    0x14: ('END_SCRIPT', '', 'end'),
    0x15: ('SPAWN', 'ssssbb', None),
    0x16: ('CHECK_KO', '', None),
    0x17: ('COMBO_FINISHED', '', None),
    0x18: ('IF_CONNECTED_GOTO', 'P', 'br'),
    0x19: ('COMBO_BUDGET_CHECK', 'P', 'br'),     # combo damage +92 >= 300: end combo, goto
    0x1A: ('IF_COMBO_DMG_GE70_GOTO', 'P', 'br'),
    0x1B: ('SET_ANIM_RATE', 'ss', None),         # +40/+42 = +4C/+4E + d
    0x1C: ('ADD_ANIM_RATE', 'ss', None),
    0x1D: ('IF_CONTACT_SET_ANIM_RATE', 'ss', None),
    0x1E: ('IF_CONTACT_ADD_ANIM_RATE', 'ss', None),
    0x1F: ('SET_ANIM_RATE_BOTH', 'ss', None),
    0x20: ('IF_CONTACT_SET_ANIM_RATE_BOTH', 'ss', None),
    0x21: ('SET_94', 'bx', None),                # +94 (move group?)
    0x22: ('CANCEL_OFF', '', None),
    0x23: ('POS_REL_OPPONENT', 'sx', None),
    0x24: ('SET_INVULN', 'bx', None),            # +A4
    0x25: ('SCREEN_SHAKE', 'bx', None),
    0x26: ('REPEAT_PREV_IF', '', None),
    0x27: ('END_MOVE_IF_A6_CLEAR', '', None),
    0x28: ('SET_INPUT_MASK2', 'H', None),        # +52
    0x29: ('CANCEL_WINDOW', 'bx', None),         # +A8 = cancel class, all buttons; not while morphed / in an Ultra
    0x2A: ('ON_HIT_GOTO', 'P', 'br'),            # +B0
    0x2B: ('SET_FIELD_OPP', 'bb', None),
    0x2C: ('SFX_SELF', 'h', None),
    0x2D: ('SOUND', 'h', None),
    0x2E: ('KILL_PROJ_UNLESS_HELD', 'bx', None),
    0x2F: ('ADD_FIELD_SELF', 'bs', None),
    0x30: ('SFX_OPP', 'h', None),
    0x31: ('IF_DEAD_GOTO', 'P', 'br'),
    0x32: ('IF_DEAD_GOTO_B', 'P', 'br'),
    0x33: ('VOICE_BOTH', 'h', None),
    0x34: ('INC_BB', 'xx', None),
    0x35: ('MORPH_INTO_OPPONENT', 'bx', None),
    0x36: ('UNMORPH_START_MOVE', 'bx', 'end'),
    0x37: ('SNAP_TO_GROUND', '', None),
    0x38: ('SOUND_PLAYER', 'h', None),           # +$7D0 for player 2
    0x39: ('CANCEL_WINDOW_OPP', 'bx', None),
    0x3A: ('IF_FIELD_EQ_GOTO', 'bbP', 'br'),
    0x3B: ('IF_CONTACT_GOTO', 'P', 'br'),
    0x3C: ('RANDOM_VOICE', 'bx', None),
    0x3D: ('PROJ_CHECK_3D', 'bx', None),
    0x3E: ('PROJ_SET_3E', 'bb', None),
    0x3F: ('SFX_OPP2', 'h', None),
    0x40: ('SPAWN_SPARK', 'bbbx', None),
    0x41: ('SOUND_ONCE', 'h', None),
    0x42: ('BONUS_50000', '', None),
    0x43: ('FX_SELF', 'bx', None),
    0x44: ('FX_OPP', 'bx', None),
    0x45: ('WAIT_F0_SELF', '', None),
    0x46: ('WAIT_F0_OPP', '', None),
    0x47: ('SET_GLOBAL_8528', 'bbh', None),
    0x48: ('SPAWN_CHILD', 'bbbbbb', None),
    0x49: ('FINISHER', 'bx', None),
    0x4A: ('ULTRA', '', None),
    0x4B: ('SET_END_TIMER', 'bx', None),
    0x4C: ('IF_NOT_DEAD_GOTO', 'P', 'br'),
    0x4D: ('FACE_OPPONENT_B', 'xx', None),
    0x4E: ('SET_A578', 'bx', None),
    0x4F: ('CPU_HEAL', 'H', None),
    0x50: ('OPP_8070', 'xx', None),
    0x51: ('SPLIT_CLONE', 'H', None),
    0x52: ('SET_FLAG_8574', 'xx', None),
    0x53: ('IF_DEAD_GOTO_C', 'P', 'br'),
    0x54: ('WAIT_CLOSE_DESCENT', 'bb', None),
    0x55: ('IF_CONNECTED_CANCEL_WINDOW', 'bx', None),
    0x56: ('IF_CONTACT_CANCEL_WINDOW', 'bx', None),
    0x57: ('TWEEN_VX', 'HHbx', None),
}

if GAME == 'kinst2':
    # KI2 keeps KI1's 88 commands (same operand lengths, measured) and adds $58-$A7; formats for the new ones are
    # derived from out/kinst2/vm_lengths.txt (name = CMD_xx until each handler is read)
    for l in open('out/kinst2/vm_lengths.txt'):
        c, r = l.split(None, 1); c = int(c, 16)
        if c < 0x58: continue
        a0, a2 = [x.strip() for x in r.split('|')]
        if a0 == 'END' or (a0.startswith('len -') and a2.startswith('len -')): CMDS[c] = ('CMD_%02X' % c, '', 'end')
        elif a0 == 'GOTO': CMDS[c] = ('CMD_%02X_GOTO' % c, 'P', 'br')
        elif (a0, a2) == ('len 8', 'len 6'): CMDS[c] = ('CMD_%02X_IF' % c, 'P', 'br')
        elif (a0, a2) == ('len 8', 'len 10'): CMDS[c] = ('CMD_%02X_IF' % c, 'bxP', 'br')
        elif a0 == a2 and a0.startswith('len '):
            n = int(a0[4:]) - 2; CMDS[c] = ('CMD_%02X' % c, 'b' * n, None)
        else: CMDS[c] = ('CMD_%02X' % c, '', 'end')
    # names from reading the handlers ($8800A5DC..); xf = extension block below the fighter struct (fp - $200 + off)
    K2 = {0x58: ('SET_XFIELD16', 'bb'), 0x59: ('SET_XFIELD8', 'bb'), 0x5A: ('ADD_XFIELD8', 'bs'),
          0x5B: ('THROW_RELEASE_REACT', 'bx'), 0x5C: ('THROW_HOLD_POS', 'bb'), 0x5D: ('CALL', 'P', None), 0x5E: ('RETURN', '', 'end'),
          0x5F: ('IF_OPP_JUGGLED_LOW_GOTO', 'P', 'br'), 0x60: ('SET_INPUT_MASK_A', 'h'), 0x61: ('SET_INPUT_MASK_B', 'h'),
          0x62: ('SET_FIELD84', 'h'), 0x63: ('SET_FIELD86', 'h'), 0x64: ('IF_FAR_GOTO', 'bxP', 'br'), 0x65: ('JUMP_ARC_TO_OPP', 'bbbx'),
          0x66: ('SET_X1DC', 'h'), 0x67: ('SET_XFIELD_OPP', 'bb'), 0x68: ('IF_X1F3_OPP_LOW_GOTO', 'P', 'br'),
          0x69: ('SET_GRAB', 'bx'), 0x6A: ('REQUIRE_GRAB', '', None), 0x6B: ('APPLY_DAMAGE_SCALED', 'bx'),
          0x71: ('DEC_X1CC', '', None), 0x72: ('SET_7A90', 'bb'), 0x75: ('SET_X1F0', 'bb'), 0x76: ('OR_FIELD8', 'bb'),
          0x77: ('AND_FIELD8', 'bb'), 0x78: ('XOR_FIELD8', 'bb'), 0x7A: ('ON_HIT_GOTO_X', 'P', 'br'), 0x7B: ('SPAWN_37', 'bbbbbb'),
          0x7E: ('PIPS_TO_X1D9', 'bbbb'), 0x81: ('SPAWN_21', 'bbbb'), 0x83: ('SET_X1B4_RATE', 'bb'), 0x88: ('ONCE_FLAG_INC_PIPS', 'bb'),
          0x89: ('SPAWN_30', 'bbbb'), 0x8B: ('ADD_METER', 'sx'), 0x8C: ('SPAWN_PARTICLES', 'bb'), 0x8D: ('ADD_METER_IF_X1E2', 'sb'),
          0x8E: ('FX2_SELF', 'bb'), 0x8F: ('FX2_OPP', 'bb'), 0x90: ('SET_ANIM_RATE_ABS', 'bb'), 0x91: ('PUSH_OPPONENT', 'bb'),
          0x92: ('LAST_CHANCE_CHECK', 'P', 'br'), 0x93: ('IF_IS_TARGET_GOTO', 'P', 'br'), 0x94: ('IF_FIGHTER_IS_TARGET_GOTO', 'P', 'br'),
          0x95: ('SET_XFIELD', 'bb'), 0x96: ('LEAP_TO_OPP', 'bb'), 0x97: ('DEC_OPP_58', 'bb'), 0x98: ('ADD_FIELD16', 'bs'),
          0x99: ('IF_OPP_JUGGLED_GOTO', 'P', 'br'), 0x9A: ('SET_7A64', 'H'), 0x9B: ('SPEND_LIFE_30', '', None), 0x9C: ('GRAVITY_60', '', None),
          0x9D: ('CLR_OPP_CANCEL_IF_COMBOED', '', None), 0x9E: ('CLR_C0', '', None), 0x9F: ('SET_2E_2', '', None), 0xA0: ('CLR_84', '', None),
          0xA1: ('RESET_ANIM_RATES', 'bb'), 0xA2: ('GOTO_CHAR_SCRIPT', '', 'end'), 0xA3: ('LAST_CHANCE_CHECK2', 'P', 'br'),
          0xA4: ('KILL_OWN_PROJECTILES', 'bb'), 0xA5: ('COMBO_END_KNOCKBACK', 'bb'), 0xA6: ('CLR_OPP_CANCEL_14', 'bb'), 0xA7: ('FX_BY_OPP_TYPE', 'bb'),
          # entry points into shared handlers with a preset parameter
          0x6C: ('THREAT_RANGE_B', 'bb'), 0x79: ('THREAT_RANGE_C', 'bb'), 0x7D: ('THREAT_RANGE_D', 'bb'), 0x7C: ('SFX_SELF_B', 'h'),
          0x84: ('SPAWN_B', 'ssssbb'), 0x85: ('ADD_FIELD_OPP', 'bs'), 0x86: ('ADD_XFIELD8_OPP', 'bs'),
          0x6D: ('CANCEL_WINDOW_TIMED', 'bb'), 0x70: ('CANCEL_WINDOW_TIMED2', 'bbbb'), 0x6E: ('IF_CONNECTED_CANCEL_WINDOW2', 'bbbb'),
          0x6F: ('IF_CONTACT_CANCEL_WINDOW2', 'bbbb'), 0x73: ('IF_BLOCKED_CANCEL_WINDOW', 'bx'), 0x74: ('IF_BLOCKED_CANCEL_WINDOW2', 'bbbb'),
          0x80: ('IF_OPP_COMBOED_WAIT_DESCENT', 'bb'), 0x82: ('CANCEL_WINDOW_OPP_IF_X1F2', 'bb'), 0x8A: ('IF_OPP_JUGGLED_GOTO_B', 'P', 'br')}
    for c, v in K2.items():
        name, fmt = v[0], v[1]; flow = v[2] if len(v) > 2 else CMDS[c][2]
        # keep the measured length: only use the format if it consumes the same number of bytes
        def size(f): return sum(1 for ch in f if ch in 'bsx') + 2 * sum(1 for ch in f if ch in 'hH')
        if 'P' in fmt or size(fmt) == size(CMDS[c][1]): CMDS[c] = (name, fmt if 'P' in fmt or fmt else CMDS[c][1], flow)
        else: CMDS[c] = (name, CMDS[c][1], flow)

def decode(a):
    """-> (text, next, targets, flow) for the step at a"""
    f, x = b(a), b(a + 1)
    if f is None: return ('<out of image>', None, [], 'end')
    if f != 0:
        return ('frame %3d  x%d' % (f, x), a + 2, [], None)
    if x not in CMDS: return ('?? cmd %02X' % x, None, [], 'end')
    name, fmt, flow = CMDS[x]
    p = a + 2; ops = []; tg = []
    for c in fmt:
        if c == 'P':
            p = (p + 3) & ~3; v = w32(p); p += 4; tg.append(v); ops.append('->%08X' % (v or 0))
        elif c == 'b': ops.append('%d' % b(p)); p += 1
        elif c == 's': ops.append('%d' % s8(b(p))); p += 1
        elif c == 'x': p += 1
        elif c in 'hH':
            v = b(p) | (b(p + 1) << 8); p += 2
            ops.append(('$%04X' % v) if c == 'h' else '%d' % (v - 65536 if v >= 32768 else v))
    return ('%-24s %s' % (name, ' '.join(ops)), p, tg, flow)

def disasm(entries, lo, hi):
    """entries: list of (addr, label). Returns lines covering every reachable step."""
    todo = [a for a, _ in entries]; seen = {}; labels = {}
    for a, l in entries: labels.setdefault(a, []).append(l)
    while todo:
        a = todo.pop()
        while a is not None and a not in seen and lo <= a < hi:
            t, n, tg, flow = decode(a)
            seen[a] = (t, n)
            for g in tg:
                if g and lo <= g < hi:
                    labels.setdefault(g, []).append('L_%08X' % g)
                    todo.append(g)
            if flow in ('end', 'goto'): break
            a = n
    out = []; prev_end = None
    for a in sorted(seen):
        if prev_end is not None and a != prev_end: out.append('')
        for l in sorted(set(labels.get(a, []))): out.append('%s:' % l)
        t, n = seen[a]
        out.append('  %08X  %s' % (a, t))
        prev_end = n
    return out

def tables(t):
    """per-type pointers (bases from the code; index = type)"""
    return {k: w32(v + 4 * t) for k, v in TB.items()}

def block_range(t):
    starts = sorted(set(w32(TB['idle'] + 4 * k) for k in range(1, 12)))
    s = w32(TB['idle'] + 4 * t); i = starts.index(s)
    end = starts[i + 1] if i + 1 < len(starts) else BLOCK_END
    lo = min(v for v in tables(t).values() if v and v >= s - 0x1000) - 0x200
    return lo, end

# KI2 shares scripts across characters (e.g. Maya's reactions use code in Jago's block): pointers may go anywhere
# in the character data area. KI2 also has a per-type list of script pointers at $8802FFD8 (read by $880129F8).
AREA = {'kinst': None, 'kinst2': (0x8803D590, 0x8808FFE0)}[GAME]
EXTRA_LIST = {'kinst': None, 'kinst2': 0x8802FFD8}[GAME]

def entries_for(t):
    tb = tables(t); lo, hi = block_range(t); ent = []
    if AREA: lo, hi = AREA
    xl = w32(EXTRA_LIST + 4 * t) if EXTRA_LIST else None
    # a table ends where another per-character table (or its own block data) begins
    starts = sorted(set([v for v in tb.values() if v and v > 0] + ([xl] if xl else [])))
    def rec_table(base, name, stride=8, maxn=256):
        n = 0
        nxt = min([v for v in starts if v > base] + [base + stride * maxn])
        maxn = min(maxn, (nxt - base) // stride)
        while n < maxn:
            sp = w32(base + n * stride)
            if sp is None or not (lo <= sp < hi): break
            if not (tb['moves'] - 16 <= sp < tb['blocks'] + 0x100):   # unused ids point into the tables (TJ move 0E)
                ent.append((sp, '%s_%02X' % (name, n)))
            n += 1
        return n
    nm = rec_table(tb['moves'], 'move')
    nr = rec_table(tb['reactions'], 'react')
    nb = rec_table(tb['blocks'], 'block')
    if tb['landing'] and lo <= tb['landing'] < hi: ent.append((tb['landing'], 'landing'))
    if tb['land2'] and lo <= tb['land2'] < hi: ent.append((tb['land2'], 'land_from_jump'))   # set as script when landing (KI2 $88004A38)
    ip = tb['idle']                                     # [count] [pad x3] then u32 ptrs (see END_MOVE)
    if ip:
        cnt = b(ip)
        for k in range(cnt or 0):
            sp = w32(ip + 4 + 4 * k)
            if sp and lo <= sp < hi: ent.append((sp, 'idle_%d' % k))
    if xl:                                              # KI2: zero-terminated list of script pointers
        k = 0
        while k < 64:
            sp = w32(xl + 4 * k)
            if not sp or not (lo <= sp < hi): break
            ent.append((sp, 'xlist_%d' % k)); k += 1
    return ent, (nm, nr, nb), (lo, hi)

if __name__ == '__main__':
    types = [int(x) for x in sys.argv[1:]] or list(range(1, 12))
    for t in types:
        ent, counts, (lo, hi) = entries_for(t)
        tb = tables(t)
        print('=' * 78); print('type %d %s   block %08X-%08X   moves %d reactions %d blocks %d' % ((t, CHARS[t], lo, hi) + counts))
        print('  tables: ' + ' '.join('%s=%08X' % (k, v or 0) for k, v in tb.items()))
        mt = tb['moves']
        for n in range(counts[0]):
            e = mt + 8 * n
            print('  move %02X  script %08X  anim %02X voice %02X flags %02X class %02X' % (n, w32(e), b(e + 4), b(e + 5), b(e + 6), b(e + 7)))
        print('\n'.join(disasm(ent, lo, hi)))

#!/usr/bin/env python3
"""ARIA-LIVE-1 — sculpts Aria's storybook cast and writes public/aria-live/<id>.bin.

Every shape is a distance field: soft joins, carved strands and folds come from the maths, and the soft shadows are
baked into the colours, so a phone only has to draw plain triangles. All original designs.
Run: pip install numpy scikit-image fast-simplification && python3 scripts/aria-live/sculpt.py [id ...]"""
import json, struct, sys, os
import numpy as np
from skimage.measure import marching_cubes
from scipy.interpolate import PchipInterpolator
import fast_simplification as fs

OUT = os.path.join(os.path.dirname(__file__), '../../public/aria-live/')
V = lambda *a: np.array(a, float)
ln = lambda p: np.sqrt((p * p).sum(1))
def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
smax = lambda a, b, k: -smin(-a, -b, k)
def many(f, k):
    d = f[0]
    for g in f[1:]: d = smin(d, g, k)
    return d
def ell(p, c, r):
    q = p - V(*c); r = V(*r); a = ln(q / r); b = ln(q / (r * r)); return np.where(b < 1e-9, -r.min(), a * (a - 1) / np.maximum(b, 1e-9))
def cap(p, a, b, ra, rb=None):
    a, b = V(*a), V(*b); rb = ra if rb is None else rb; d = b - a; h = np.clip(((p - a) @ d) / (d @ d), 0, 1); return ln(p - a - h[:, None] * d) - (ra + (rb - ra) * h)
def tor(p, c, R, r, sx=1, sz=1, h=1):
    q = p - V(*c); a = np.sqrt((q[:, 0] / sx) ** 2 + (q[:, 2] / sz) ** 2) - R; return np.sqrt(a * a + (q[:, 1] / h) ** 2) - r
def box(p, c, b, r):
    q = np.abs(p - V(*c)) - (V(*b) - r); return ln(np.maximum(q, 0)) + np.minimum(q.max(1), 0) - r
def rot(p, c, ax, a):
    q = p - V(*c); i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[ax]; o = q.copy(); s, k = np.sin(-a), np.cos(-a); o[:, i] = q[:, i] * k - q[:, j] * s; o[:, j] = q[:, i] * s + q[:, j] * k; return o + V(*c)
def path(p, pts, k=.03):
    return many([cap(p, a[:3], b[:3], a[3], b[3]) for a, b in zip(pts, pts[1:])], k)
def bez(P, n=9):
    P = np.array(P, float); t = np.linspace(0, 1, n)[:, None]
    while len(P) > 4: break
    c = [1, 3, 3, 1]; return sum(c[i] * (1 - t) ** (3 - i) * t ** i * P[i] for i in range(4)).tolist()
def lathe(p, prof, k=.0, sz=.86):
    """a turned body: radius read from (height, radius) points, a little flatter front to back"""
    y = [a for a, _ in prof]; r = [b for _, b in prof]; R = PchipInterpolator(y, r)(np.clip(p[:, 1], y[0], y[-1])); q = np.sqrt(p[:, 0] ** 2 + (p[:, 2] / sz) ** 2)
    return np.maximum((q - R) * .8, np.maximum(y[0] - p[:, 1], p[:, 1] - y[-1]))
def star(p, c, s, ay=0, ax=0, t=.03):
    q = rot(rot(p, c, 'y', ay), c, 'x', ax) - V(*c); a = np.arctan2(q[:, 0], q[:, 1]); r = np.hypot(q[:, 0], q[:, 1]); w = s * (.72 + .28 * np.cos(5 * a)); return np.maximum((r - w) * .7, np.abs(q[:, 2]) - t)
ang = lambda p, cz=0: np.arctan2(p[:, 0], p[:, 2] - cz)

C = (0, 1.52, 0)
SKIN = dict(fair='#f6c7a4', tan='#e0a478', deep='#9a5f3f', olive='#d9a077')
hexc = lambda h: (np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255) ** 2.2

class Cast:
    def __init__(s, skin): s.S = []; s.skin = skin; s.info = {}
    def add(s, part, fn, col, lo, hi, res=.024, keep=.5, rough=.72, paint=None): s.S.append(dict(part=part, fn=fn, col=hexc(col), lo=V(*lo), hi=V(*hi), res=res, keep=keep, rough=rough, paint=paint)); return s
    def head(s, w=.66, jaw=.1, ears=True, nose=.135):
        k = hexc(s.skin)
        def f(p):
            d = many([ell(p, C, (w, .60, .58)), ell(p, (0, 1.33, .06), (w * .88 + jaw * .2, .40, .50)), ell(p, (-.32, 1.36, .30), (.26, .22, .22)), ell(p, (.32, 1.36, .30), (.26, .22, .22))], .12)
            if ears:
                for x in (-1, 1): d = smin(d, smax(ell(p, (x * (w + .03), 1.48, -.02), (.10, .155, .115)), -ell(p, (x * (w + .10), 1.48, .06), (.06, .09, .08)), .04), .04)
            return smin(d, ell(p, (0, 1.42, .62), (nose, nose * .92, nose * .9)), .05)
        def paint(p, c):
            for x in (-1, 1): c += (hexc('#ef7f6d') - c) * (np.exp(-(((p[:, 0] - x * .37) / .15) ** 2 + ((p[:, 1] - 1.35) / .11) ** 2) * 1.2) * (p[:, 2] > .2) * .42)[:, None]
            c += (hexc('#ea8468') - c) * (np.exp(-ln(p - V(0, 1.42, .72)) ** 2 / .018) * .42)[:, None]; return c
        s.face = f; s.add('head', f, s.skin, (-.95, .8, -.75), (.95, 2.25, .9), .022, .55, .55, paint); return s
    def neck(s): return s.add('body', lambda p: cap(p, (0, .95, 0), (0, 1.2, 0), .2), s.skin, (-.3, .85, -.3), (.3, 1.3, .3), .03, .4, .6)
    def arms(s, sleeve, cuff=None, glove=None, flare=.0, bare=0.):
        """Hanging straight down from the shoulder (.44,1.04,0); the engine swings them."""
        for n, x in (('armR', -1), ('armL', 1)):
            a = V(x * .44, 1.02, 0); w = a + V(x * .03, -.50, .02); m = a + (w - a) * (1 - bare)
            s.add(n, lambda p, a=a, m=m: smin(cap(p, a, m, .165, .15 + flare), ell(p, a, (.18, .17, .18)), .08) + .008 * np.sin(p[:, 1] * 34 + p[:, 0] * 9) * np.exp(-((p[:, 1] - .78) / .16) ** 2), sleeve, a - .5 - V(0, .35, 0), a + .45, .022, .4)
            if cuff: s.add(n, lambda p, m=m, a=a, w=w: tor(rot(p, m, 'z', 0), m, .125 + flare * .9, .045, h=1.5), cuff, m - .32, m + .32, .02, .4)
            if bare: s.add(n, lambda p, m=m, w=w: cap(p, m, w, .105, .09), s.skin, w - .3, m + .3, .022, .4, .58)
            h = w + V(0, -.11, .01)
            def hand(p, h=h, x=x):
                d = ell(p, h, (.115, .135, .125))
                for i in range(4): z = -.075 + i * .052; d = smin(d, cap(p, h + V(x * .02, -.07, z), h + V(-x * .055, -.135 + abs(i - 1.5) * .012, z), .042, .036), .022)
                return smin(d, cap(p, h + V(-x * .02, .0, .10), h + V(-x * .06, -.075, .155), .046, .036), .03)
            s.add(n, hand, glove or s.skin, h - .28, h + .28, .015, .35, .58)
        return s
    def legs(s, leg, shoe, sole='#2a211d'):
        for n, x in (('legR', -1), ('legL', 1)):
            s.add(n, lambda p, x=x: cap(p, (x * .2, .45, 0), (x * .2, .16, 0), .15, .13), leg, (x * .2 - .22, -.02, -.24), (x * .2 + .22, .66, .24), .026, .35)
            s.add(n, lambda p, x=x: smax(many([ell(p, (x * .21, .1, .1), (.155, .125, .21)), ell(p, (x * .2, .13, -.03), (.14, .13, .14))], .07), .035 - p[:, 1], .02), shoe, (x * .21 - .24, -.02, -.24), (x * .21 + .24, .34, .38), .02, .4, .42)
            s.add(n, lambda p, x=x: np.maximum(many([ell(p, (x * .21, .06, .1), (.165, .16, .22)), ell(p, (x * .2, .06, -.03), (.15, .16, .15))], .07), np.abs(p[:, 1] - .025) - .025), sole, (x * .21 - .24, -.03, -.26), (x * .21 + .24, .08, .4), .018, .4)
        return s
    def torso(s, col, prof=((.24, .40), (.32, .47), (.55, .50), (.85, .46), (1.05, .36), (1.14, .22)), folds=0., n=9, res=.022, edge=.05):
        def f(p):
            d = lathe(p, prof)
            if folds: d = d + folds * np.cos(ang(p) * n + .6) * np.clip((.75 - p[:, 1]) / .5, 0, 1)
            return smin(d, d, .02) - .012
        s.trunk = f; return s.add('body', f, col, (-.95, .1, -.85), (.95, 1.25, .85), res, .4)
    def belt(s, col, y=.62, R=.485, buckle='#e3b04b', h=1.9, r=.032):
        s.add('body', lambda p: tor(p, (0, y, 0), R, r, sz=.86, h=h), col, (-.7, y - .15, -.6), (.7, y + .15, .6), .017, .35, .5)
        z = R * .86 + .02; return s.add('body', lambda p: np.maximum(box(p, (0, y, z + .005), (.095, .08, .035), .02), -box(p, (0, y, z + .02), (.052, .04, .1), .012)), buckle, (-.15, y - .13, z - .1), (.15, y + .13, z + .1), .011, .5, .28)
    def knobs(s, col, pts, r=.034, rough=.3): return s.add('body', lambda p: many([ell(p, c, (r, r, r * .6)) for c in pts], .001), col, V(*np.min(pts, 0)) - .08, V(*np.max(pts, 0)) + .08, .011, .5, rough)
    def front(s, y, x=0, out=.012):
        z = np.linspace(.9, 0, 700); q = np.stack([np.full(700, x), np.full(700, y), z], 1); return float(z[np.argmax(s.trunk(q) < 0)]) + out
    def brow(s): pass

def strands(p, f, a, cz=0, tilt=0.): return a * np.abs(np.sin(ang(p, cz) * f + p[:, 1] * tilt)) ** .7

def beard(c, col, length=.62, wide=.52, curl=True, y0=1.30, grooves=13):
    tip = y0 - length
    def f(p):
        yy = np.clip((y0 + .12 - p[:, 1]) / (length + .12), 0, 1); wv = np.interp(yy, [0, .22, .5, .8, 1], [wide * .97, wide, wide * .78, wide * .40, .05]); cx = .07 * np.sin(yy * 3.1) * yy if curl else 0
        zc = np.interp(yy, [0, .25, .6, 1], [.34, .40, .43, .44]); zt = np.interp(yy, [0, .25, .7, 1], [.30, .28, .20, .05])
        d = (np.sqrt(((p[:, 0] - cx) / wv) ** 2 + ((p[:, 2] - zc) / zt) ** 2) - 1) * np.minimum(wv, zt) * .8
        d = smax(d, np.maximum(p[:, 1] - y0 - .02 - .22 * np.clip(np.abs(p[:, 0]) / wide, 0, 1) ** 3, tip - p[:, 1]), .07)
        if curl: d = smin(d, path(p, bez([(.0, tip + .12, .45, .075), (.06, tip - .02, .47, .06), (.17, tip - .03, .48, .05), (.17, tip + .06, .5, .02)])), .05)
        d = smax(d, -(ell(p, (0, y0 + .10, .66), (.17, .10, .2))), .05)
        return d + .021 * np.abs(np.sin(np.arctan2(p[:, 0] - cx, .16 + yy * .1) * grooves * .75 + np.sin(p[:, 1] * 6) * .5)) ** .8 - .012
    return c.add('head', f, col, (-.75, tip - .15, -.1), (.75, y0 + .5, .95), .0145, .33, .8)
def tache(c, col, w=.34, drop=.09, r=.085, up=0., y=1.335):
    def f(p):
        q = p.copy(); q[:, 0] = np.abs(p[:, 0]); d = path(q, bez([(.03, y, .66, r * .8), (w * .4, y + .05, .68, r * 1.12), (w * .8, y - drop * .4, .60, r * .8), (w * 1.12, y - drop + up, .52, r * .22)], 10), .03); return d + .010 * np.abs(np.sin((q[:, 1] - q[:, 0] * .35) * 42)) - .004
    return c.add('head', f, col, (-.62, y - .3, .3), (.62, y + .32, .88), .0135, .35, .8)
def hair(c, col, fn, lo=(-1, .7, -.95), hi=(1, 2.35, .8), res=.0165, g=.018, freq=15, tilt=0.):
    return c.add('head', lambda p: fn(p) + g * np.abs(np.sin(ang(p, -.05) * freq + p[:, 1] * tilt)) ** .7, col, lo, hi, res, .33, .78)
shell = lambda p, r=(.72, .67, .66), c=(0, 1.55, -.03): ell(p, c, r)
def cutface(p, d, y=1.72, w=.56, k=.05):
    """hair stops at the forehead"""
    return smax(d, -np.maximum(np.maximum(np.abs(p[:, 0]) - w, p[:, 1] - y - .10 * np.cos(p[:, 0] * 2.4)), .16 - p[:, 2]), k)

def wizard():
    c = Cast(SKIN['fair']).head(.62, ears=False, nose=.155); R, G, H = '#4a3f8f', '#e8b64c', '#d5d7e4'
    c.torso(R, ((.10, .60), (.16, .66), (.35, .58), (.62, .47), (.9, .44), (1.05, .36), (1.14, .22)), folds=.026, n=10); c.belt('#6b3f24', .60, .485)
    c.add('body', lambda p: np.maximum(lathe(p, ((.02, .70), (.17, .672), (.21, .648), (.24, .6))) + .026 * np.cos(ang(p) * 10 + .6), np.abs(p[:, 1] - .15) - .05), G, (-.95, .05, -.85), (.95, .25, .85), .02, .4, .5)
    c.legs('#3a3170', '#5a3520'); c.arms('#51459b', G, flare=.09)
    hair(c, H, lambda p: smax(many([ell(p, (0, 1.42, -.18), (.72, .66, .52)), ell(p, (-.52, 1.06, -.05), (.22, .42, .24)), ell(p, (.52, 1.06, -.05), (.22, .42, .24))], .10), -ell(p, (0, 1.42, .52), (.56, .66, .62)), .05), g=.026, freq=14, tilt=2.)
    beard(c, H, .70, .47); tache(c, '#e6e7f0', .40, .12, .095)
    sp = bez([(0, 1.93, -.03, .50), (0, 2.35, -.06, .34), (.06, 2.75, -.12, .17), (.36, 2.86, -.10, .085)], 12) + [[.47, 2.76, -.06, .055], [.50, 2.68, -.04, .04]]
    def hat(p):
        q = p - V(0, 1.86, -.02); r = np.hypot(q[:, 0], q[:, 2] * 1.04); y = q[:, 1] - .10 * np.cos(ang(p) * 2) * np.clip(r / .9, 0, 1) ** 2 + .05 * r * r; b = np.sqrt(np.maximum(r - .86, 0) ** 2 + (y / 1.) ** 2) - .042
        w = .012 * np.sin(p[:, 1] * 20 + p[:, 0] * 5) * np.clip((p[:, 1] - 2.25) * 3, 0, 1)
        return smin(b * .85, path(p, sp, .06) + w, .07)
    rr = lambda a: [(.93 * np.sin(a), 1.86, .93 * np.cos(a))]
    c.add('head', hat, '#3d3480', (-1.1, 1.62, -1.1), (1.1, 3.05, 1.1), .0235, .4, .85)
    c.add('head', lambda p: tor(rot(p, (0, 2.02, -.03), 'x', .03), (0, 2.02, -.03), .485, .05, h=1.5), G, (-.65, 1.88, -.7), (.65, 2.16, .62), .02, .4, .45)
    for x, y, z, s in ((-.17, 2.33, .33, .085), (.2, 2.24, .37, .065), (.05, 2.55, .19, .05)): c.add('head', lambda p, x=x, y=y, z=z, s=s: star(p, (x, y, z), s, x * 1.6, -.42), G, (x - .12, y - .12, z - .12), (x + .12, y + .12, z + .12), .010, .5, .35)
    # his stick: a twisted branch cupping a star
    st = [[-.50, .02, .19, .036], [-.485, .5, .19, .038], [-.51, .95, .19, .042], [-.49, 1.32, .19, .05]]
    c.add('stick', lambda p: many([path(p, st), path(p, bez([(-.49, 1.32, .19, .045), (-.68, 1.46, .19, .04), (-.66, 1.70, .19, .03), (-.55, 1.76, .19, .018)])), path(p, bez([(-.49, 1.32, .19, .045), (-.33, 1.44, .19, .035), (-.33, 1.62, .19, .028), (-.41, 1.68, .19, .016)]))], .05) + .006 * np.sin(p[:, 1] * 30 + p[:, 0] * 20), '#7a4b2b', (-.85, -.05, 0), (-.2, 1.9, .4), .017, .4, .8)
    c.add('glow', lambda p: star(p, (-.495, 1.585, .19), .125, 0, 0, .045) - .012, '#ffe07a', (-.7, 1.4, .05), (-.3, 1.78, .33), .011, .5, .3)
    c.info = dict(tall=2.95, brow='#dfe3ea', mouth='under', hat='own'); return c
def captain():
    c = Cast(SKIN['tan']).head(.63, nose=.15); N, G, B = '#22406b', '#e9b949', '#a5532c'
    c.torso(N, ((.24, .45), (.30, .51), (.55, .515), (.85, .47), (1.05, .37), (1.14, .24)), folds=.012, n=6); c.legs('#e9e4d8', '#2b2a30')
    z = [(x, y, c.front(y, x)) for x in (-.14, .14) for y in (.45, .62, .79)]; c.knobs(G, z, .038)
    c.add('body', lambda p: np.maximum(np.abs(c.trunk(p) - .005) - .012, np.maximum(np.abs(p[:, 0]) - (p[:, 1] - .74) * .52, .2 - p[:, 2])), '#f7f3ea', (-.4, .7, .1), (.4, 1.2, .7), .014, .4)
    c.add('body', lambda p: smin(tor(rot(p, (0, 1.1, .02), 'x', .15), (0, 1.1, .02), .29, .062, h=1.2), ell(p, (0, .98, .37), (.07, .055, .05)), .05), '#d8453b', (-.45, .9, -.45), (.45, 1.25, .5), .02, .4)
    c.arms(N, G); hair(c, B, lambda p: smax(shell(p, (.68, .64, .62), (0, 1.55, -.09)), -ell(p, (0, 1.36, .50), (.64, .66, .60)), .05), freq=17)
    beard(c, B, .40, .56, False, 1.30, 11); tache(c, '#b9622f', .36, .10, .09)
    def crown(p): return smax(smin(ell(p, (0, 2.10, -.05), (.76, .20, .72)), ell(p, (0, 2.12, .14), (.52, .22, .46)), .1), 1.98 - p[:, 1], .05) + .006 * np.cos(ang(p, -.05) * 16)
    c.add('head', crown, '#fbf8f0', (-.95, 1.85, -.95), (.95, 2.5, .85), .024, .4)
    c.add('head', lambda p: smax(np.abs(ell(p, (0, 1.93, -.03), (.665, .9, .625))) - .03, np.abs(p[:, 1] - 1.93) - .085, .02), N, (-.8, 1.8, -.8), (.8, 2.08, .75), .02, .4)
    c.add('head', lambda p: smax(smax(np.abs(ell(rot(p, (0, 1.86, .4), 'x', .32), (0, 1.80, .22), (.58, .09, .62))) - .022, -(p[:, 2] - .42), .03), 1.76 - p[:, 1] - (p[:, 2] - .42) * -.35, .02), '#23262e', (-.75, 1.5, .3), (.75, 2.0, 1.0), .017, .4, .25)
    c.add('head', lambda p: many([cap(p, (0, 1.86, .625), (0, 2.03, .62), .018), cap(p, (-.055, 1.99, .625), (.055, 1.99, .625), .015), path(p, [(-.075, 1.91, .62, .012), (-.05, 1.865, .632, .017), (0, 1.85, .635, .019), (.05, 1.865, .632, .017), (.075, 1.91, .62, .012)]), np.abs(ln((p - V(0, 2.05, .62)) * V(1, 1, 1)) - .022) - .011], .012), G, (-.14, 1.78, .53), (.14, 2.12, .7), .0085, .5, .28)
    c.info = dict(tall=2.45, brow=B, mouth='under'); return c
def chef():
    c = Cast(SKIN['olive']).head(.64, nose=.16); W = '#efebe3'
    c.torso(W, ((.26, .44), (.32, .52), (.52, .56), (.82, .49), (1.05, .37), (1.14, .24)), folds=.01, n=7); c.legs('#4c5a68', '#2d2b2b')
    c.knobs('#35506b', [(x, y, c.front(y, x)) for x in (-.13, .13) for y in (.56, .71, .86)], .034)
    c.add('body', lambda p: np.maximum(np.abs(c.trunk(p) - .008) - .018, np.maximum(p[:, 1] - .56 - .02 * np.cos(p[:, 0] * 9), -p[:, 2] - .1)), '#d9573f', (-.75, .2, -.2), (.75, .66, .75), .02, .4)
    c.add('body', lambda p: tor(p, (0, .55, 0), .553, .022, sz=.86, h=1.5), '#b8412d', (-.7, .45, -.6), (.7, .65, .6), .015, .4)
    c.add('body', lambda p: many([tor(rot(p, (0, 1.09, .02), 'x', .15), (0, 1.09, .02), .30, .065, h=1.15), ell(p, (0, .97, .38), (.06, .055, .05)), ell(rot(p, (-.09, .9, .4), 'z', -.5), (-.09, .9, .4), (.055, .11, .03)), ell(rot(p, (.09, .9, .4), 'z', .5), (.09, .9, .4), (.055, .11, .03))], .03), '#e8604a', (-.45, .72, -.45), (.45, 1.25, .55), .0185, .4)
    c.arms(W, '#eceae4'); K = '#33241d'
    hair(c, K, lambda p: smax(shell(p, (.68, .60, .62), (0, 1.55, -.10)), -ell(p, (0, 1.36, .46), (.68, .70, .60)), .05), freq=18, g=.012)
    tache(c, K, .40, .02, .085, .17)
    def toque(p):
        q = p - V(0, 2.38, -.03); a = np.arctan2(q[:, 0], q[:, 2]); puff = smin(ell(p, (0, 2.42, -.03), (.68, .34, .62)), ell(p, (.1, 2.62, -.05), (.48, .24, .44)), .12) + .035 * np.abs(np.cos(a * 5 + .4)) ** 2 * np.clip((2.62 - p[:, 1]) * 2.2, 0, 1); return puff
    c.add('head', toque, '#f3f0ea', (-.9, 1.95, -.9), (.9, 3.0, .85), .0235, .4, .85)
    c.add('head', lambda p: smax(np.abs(ell(p, (0, 1.95, -.03), (.60, 1.1, .565))) - .035, np.abs(p[:, 1] - 2.0) - .15, .03), '#e6e2da', (-.75, 1.78, -.75), (.75, 2.22, .7), .021, .4, .8)
    c.info = dict(tall=2.85, brow=K, mouth='under'); return c
def barista():
    c = Cast(SKIN['deep']).head(.62, nose=.115); K, A = '#2a1a18', '#2d6a4f'
    c.torso('#f3dfc1', ((.24, .38), (.32, .46), (.55, .47), (.85, .42), (1.05, .33), (1.14, .22)), folds=.01, n=7); c.legs('#3d5a80', '#f4f1ea', '#c98f4e')
    c.add('body', lambda p: np.maximum(np.abs(c.trunk(p) - .012) - .018, np.maximum(np.maximum(-p[:, 2] - .02 + 0 * p[:, 0], p[:, 1] - .98), np.where(p[:, 1] > .66, np.abs(p[:, 0]) - .25, -1))), A, (-.65, .2, -.1), (.65, 1.05, .6), .0155, .4)
    c.add('body', lambda p: np.maximum(np.abs(c.trunk(p) - .036) - .014, box(p, (0, .50, .4), (.17, .10, .4), .03)), '#3c8364', (-.25, .35, .2), (.25, .65, .62), .012, .4)
    c.add('body', lambda p: np.maximum(np.abs(c.trunk(p) - .016) - .016, np.minimum(np.abs(np.abs(p[:, 0]) - .2) - .035, 9)) + np.where((p[:, 1] < .94), .1, 0), A, (-.35, .9, -.5), (.35, 1.2, .5), .015, .4)
    c.knobs('#e3b04b', [(x, .93, c.front(.93, x, .035)) for x in (-.2, .2)], .032)
    c.arms('#f3dfc1', '#e6cda8', bare=.42)
    curls = [(np.sin(a) * .16, 2.36 + np.cos(a * 1.7) * .08, -.18 + np.cos(a) * .16) for a in np.linspace(0, 6.0, 8)]
    hair(c, K, lambda p: many([cutface(p, shell(p, (.71, .66, .66), (0, 1.58, -.07)), 1.80, .60, .06), ell(p, (-.56, 1.36, .16), (.13, .26, .16)), ell(p, (.56, 1.36, .16), (.13, .26, .16))] + [ell(p, q, (.20, .19, .19)) for q in curls] + [ell(p, (0, 2.36, -.18), (.27, .24, .26))], .05), hi=(1, 2.75, .8), g=.017, freq=20, tilt=7)
    c.add('head', lambda p: smax(np.abs(shell(p, (.735, .69, .69), (0, 1.58, -.07))) - .02, np.abs((p[:, 1] - 1.98) + (p[:, 2]) * -.12) - .065, .015), '#e8604a', (-.85, 1.75, -.9), (.85, 2.25, .75), .0155, .4)
    for x in (-1, 1): c.add('head', lambda p, x=x: np.abs(ln((p - V(x * .68, 1.24, .06)) * V(1, 1, 1)) - .055) - .016 + np.maximum(np.abs(p[:, 0] - x * .68) - .02, 0), '#e3b04b', (x * .68 - .1, 1.14, -.04), (x * .68 + .1, 1.34, .16), .010, .5, .25)
    c.info = dict(tall=2.62, brow=K, mouth='smile', lash=True); return c
def detective():
    c = Cast(SKIN['fair']).head(.61, nose=.115); T, H, B = '#c79a62', '#8a5a34', '#7c3324'
    c.torso(T, ((.17, .52), (.24, .56), (.5, .485), (.62, .46), (.85, .45), (1.05, .37), (1.14, .25)), folds=.016, n=8); c.belt('#8f6236', .60, .462, '#d9d2c4'); c.legs('#3c3a45', '#5b3522')
    for x in (-1, 1): c.add('body', lambda p, x=x: smax(np.abs(c.trunk(p) - .03) - .022, np.maximum(np.maximum((x * p[:, 0]) - .05 - (p[:, 1] - .72) * .75, .02 + (1.16 - p[:, 1]) * .02 - x * p[:, 0]), .1 - p[:, 2]), .012), '#d9ae76', (-.45, .7, .05), (.45, 1.2, .65), .0135, .4)
    c.knobs('#5b3a20', [(x, y, c.front(y, x)) for x in (-.15, .15) for y in (.42, .73)], .034)
    c.add('body', lambda p: many([tor(rot(p, (0, 1.12, 0), 'x', .12), (0, 1.12, 0), .29, .075, h=1.2)], .03) + .008 * np.sin(ang(p) * 26), '#2f7f86', (-.45, .98, -.45), (.45, 1.28, .45), .018, .4)
    c.arms(T, '#b5854e')
    hair(c, B, lambda p: cutface(p, many([shell(p, (.70, .64, .65), (0, 1.55, -.07)), ell(p, (-.50, 1.27, .0), (.22, .32, .40)), ell(p, (.50, 1.27, .0), (.22, .32, .40)), ell(p, (0, 1.25, -.32), (.52, .34, .28))], .08), 1.72, .50, .07), g=.02, freq=13, tilt=1.5)
    def fed(p):
        q = p - V(0, 1.90, -.02); r = np.hypot(q[:, 0], q[:, 2]); y = q[:, 1] - .12 * np.abs(np.sin(ang(p))) ** 2 * np.clip(r / .85, 0, 1) ** 3 + .10 * np.clip(q[:, 2], 0, 1) ** 2
        cr = smax(smin(ell(p, (0, 2.12, -.03), (.52, .42, .52)), ell(p, (0, 2.0, -.03), (.56, .2, .55)), .06), -ell(p, (0, 2.60, -.0), (.11, .16, .48)), .10); cr = smax(cr, -many([ell(p, (-.36, 2.42, .42), (.13, .17, .15)), ell(p, (.36, 2.42, .42), (.13, .17, .15))], .02), .09)
        return smin((np.sqrt(np.maximum(r - .78, 0) ** 2 + y * y) - .036) * .85, cr, .06)
    c.add('head', fed, H, (-1, 1.68, -1), (1, 2.65, 1), .0225, .4, .88)
    c.add('head', lambda p: tor(p, (0, 2.015, -.03), .545, .035, h=2.0), '#3a2417', (-.7, 1.9, -.7), (.7, 2.13, .65), .017, .4, .6)
    c.info = dict(tall=2.6, brow=B, mouth='smile', lash=True); return c
def astronaut():
    c = Cast(SKIN['olive']).head(.55, ears=False, nose=.115); W, O = '#e6e9ee', '#ef8a3c'
    c.torso(W, ((.24, .42), (.30, .49), (.55, .52), (.85, .49), (1.03, .42), (1.12, .34)), folds=.0); c.legs(W, '#5c6b7d', O)
    c.add('body', lambda p: many([tor(p, (0, .40, 0), .50, .035, sz=.87), tor(p, (0, .30, 0), .47, .03, sz=.87)], .01), '#dfe4ea', (-.7, .2, -.6), (.7, .5, .6), .02, .35)
    c.add('body', lambda p: tor(p, (0, 1.09, 0), .47, .075, sz=.95), O, (-.7, .95, -.65), (.7, 1.25, .65), .021, .4, .45)
    zf = c.front(.76, 0, 0); c.add('body', lambda p: box(p, (0, .75, zf), (.22, .135, .06), .035), '#c9d2dc', (-.3, .55, zf - .15), (.3, .95, zf + .12), .014, .4, .4)
    c.add('body', lambda p: many([ell(p, (-.12, .79, zf + .06), (.036, .036, .025))], .001), '#e2483d', (-.2, .7, zf), (0, .9, zf + .12), .009, .5, .3); c.add('body', lambda p: ell(p, (-.03, .79, zf + .06), (.036, .036, .025)), '#46b37b', (-.1, .7, zf), (.1, .9, zf + .12), .009, .5, .3)
    c.add('body', lambda p: box(p, (.11, .77, zf + .055), (.07, .055, .015), .01), '#22384f', (0, .65, zf), (.22, .9, zf + .12), .009, .5, .2); c.add('body', lambda p: box(p, (0, .665, zf + .06), (.16, .014, .012), .008), O, (-.2, .6, zf), (.2, .72, zf + .1), .008, .5, .4)
    c.add('body', lambda p: smin(box(p, (0, .75, -.52), (.36, .34, .16), .09), box(p, (0, 1.02, -.52), (.26, .1, .12), .05), .04), '#cfd7e0', (-.5, .3, -.8), (.5, 1.25, -.25), .024, .4)
    c.arms(W, O, '#5c6b7d'); K = '#3b2a22'
    hair(c, K, lambda p: smin(cutface(p, shell(p, (.60, .62, .60), (0, 1.54, -.06)), 1.76, .52, .05), path(p, bez([(-.32, 1.88, .42, .10), (-.1, 2.0, .52, .12), (.2, 1.96, .52, .10), (.42, 1.76, .42, .05)])), .06), g=.016, freq=14, tilt=3)
    O0 = (0, 1.56, .0)
    def shellh(p): return smax(np.abs(ell(p, O0, (.83, .78, .80))) - .035, -np.maximum(ell(p, (0, 1.53, .62), (.60, .55, .60)), .1 - p[:, 2]), .03)
    c.add('head', lambda p: smax(shellh(p), .98 - p[:, 1], .02), W, (-1, .85, -1), (1, 2.5, 1), .0245, .4, .35)
    def rim(p): return smax(np.abs(ell(p, (0, 1.53, .62), (.60, .55, .60))) - .045, np.abs(ell(p, O0, (.83, .78, .80))) - .06, .02)
    c.add('head', rim, O, (-.8, .85, .1), (.8, 2.25, 1.0), .0185, .4, .4)
    for x in (-1, 1): c.add('head', lambda p, x=x: smin(cap(p, (x * .80, 1.56, 0), (x * .89, 1.56, 0), .17), cap(p, (x * .9, 1.56, 0), (x * .95, 1.56, 0), .10), .02), '#c9d2dc', (x * .85 - .3, 1.3, -.3), (x * .85 + .3, 1.82, .3), .02, .4, .4)
    c.add('head', lambda p: cap(p, (.62, 2.02, -.1), (.72, 2.38, -.12), .02), '#8b98a6', (.5, 1.9, -.2), (.82, 2.45, 0), .012, .4, .3); c.add('head', lambda p: ell(p, (.725, 2.42, -.12), (.06, .06, .06)), O, (.6, 2.3, -.22), (.85, 2.52, 0), .012, .4, .3)
    c.info = dict(tall=2.5, brow=K, mouth='smile', visor=True); return c
CAST = dict(wizard=wizard, captain=captain, chef=chef, barista=barista, detective=detective, astronaut=astronaut)

def grad(f, p, e=.004):
    k = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], float); n = sum(q * f(p + q * e)[:, None] for q in k); return n / np.maximum(ln(n), 1e-9)[:, None]
def mesh(s):
    ax = [np.arange(a, b + s['res'], s['res']) for a, b in zip(s['lo'], s['hi'])]; g = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); d = np.concatenate([s['fn'](q) for q in np.array_split(g, max(1, len(g) // 400000))]).reshape([len(a) for a in ax])
    d = np.pad(d, 1, constant_values=1.); v, f, _, _ = marching_cubes(d, 0, spacing=[s['res']] * 3); v += s['lo'] - s['res']; f = f[:, ::-1]
    n0 = grad(s['fn'], v); fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); f = f if (fn * n0[f[:, 0]]).sum() > 0 else f[:, ::-1]
    return fs.simplify(v.astype('f4'), f.astype('i4'), target_reduction=1 - s['keep'] * .5)
def build(k):
    c = CAST[k](); H = dict(c.info); H['shapes'] = []; blob = b''; tris = 0
    solid = [s for s in c.S if s['part'] in ('head', 'body')]
    def D(p, part):
        us = [s for s in c.S if s['part'] == part] if part[:3] in ('arm', 'leg') else solid; d = np.full(len(p), 9.)
        for s in us:
            m = np.all((p > s['lo'] - .01) & (p < s['hi'] + .01), 1)
            if m.any(): d[m] = np.minimum(d[m], s['fn'](p[m]))
        return d
    for s in c.S:
        v, f = mesh(s); v = v.astype(float)
        if not len(f): print('EMPTY', k, s['part']); continue
        n = grad(s['fn'], v); o = np.zeros(len(v)); w = 1.
        for h in (.025, .06, .12, .22): o += w * np.clip((h - D(v + n * h, s['part'])) / h, 0, 1); w *= .72
        ao = np.clip(1 - o * .40, .16, 1); col = np.repeat(s['col'][None], len(v), 0)
        if s['paint']: col = s['paint'](v, col)
        # Shadows keep the colour of the thing they fall on, warmer, the way light goes through clay and skin.
        lum = col.mean(1, keepdims=True); warm = np.clip(col * V(1.12, .9, .86) , 0, 1); a = ao[:, None]; col = (col * a + warm * (1 - a) * a * .55) * (.94 + .06 * n[:, 1:2]); col = np.clip(col, 0, 1) ** (1 / 2.2)
        lo, hi = v.min(0), v.max(0); q = np.round((v - lo) / (hi - lo) * 65535).astype('<u2'); pad = lambda b: b + b'\0' * (-len(b) % 4)
        ix = f.astype('<u2' if len(v) < 65536 else '<u4'); d = dict(part=s['part'], rough=s['rough'], lo=[round(float(x), 4) for x in lo], hi=[round(float(x), 4) for x in hi], v=len(v), i=f.size, at=len(blob))
        blob += pad(q.tobytes()) + pad(np.round(n * 127).astype('i1').tobytes()) + pad(np.round(col * 255).astype('u1').tobytes()) + pad(ix.tobytes()); H['shapes'].append(d); tris += len(f)
    def on(x, y):
        z = np.linspace(1.0, 0, 2000); return round(float(z[np.argmax(c.face(np.stack([np.full(2000, x), np.full(2000, y), z], 1)) < 0)]), 4)
    H['eye'] = [.215, 1.545, on(.215, 1.545)]; H['brows'] = [.225, 1.735, on(.225, 1.72)]; H['lips'] = [0, 1.235, on(0, 1.235)]
    h = json.dumps(H, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); open(OUT + k + '.bin', 'wb').write(struct.pack('<I', len(h)) + h + blob); print(k, len(c.S), 'shapes', tris, 'triangles', os.path.getsize(OUT + k + '.bin') // 1024, 'KB')
if __name__ == '__main__':
    for k in sys.argv[1:] or CAST: build(k)

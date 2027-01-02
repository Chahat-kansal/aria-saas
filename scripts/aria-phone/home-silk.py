# ARIA-PHONE-GLOSS — the home screen's own paper: the same flower and ribbon as the lock screen, lit from behind and quiet enough to read over.
import numpy as np
from PIL import Image, ImageFilter
P = 'public/aria-phone/'
load = lambda n: Image.open(P + n + '.webp').convert('RGB')
arr = lambda i: np.asarray(i).astype(float) / 255
W, H = 1080, 2361
y, x = np.mgrid[0:H, 0:W]; x = x / W; y = y / H
glow = lambda cx, cy, rx, ry: np.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2))[..., None]
def save(n, a, q=86):
    a = np.clip(a * 255 + np.random.default_rng(2).normal(0, .9, a.shape), 0, 255).astype(np.uint8); Image.fromarray(a).save(P + n + '.webp', quality=q, method=6)
def lilac(name, out, base, veil, lights, keep):
    f = load(name).resize((W, H)); big = f.resize((int(W * 1.28), int(H * 1.28)), Image.LANCZOS); f = big.crop((120, 420, 120 + W, 420 + H)) # closer in: petals, not a whole flower
    a = arr(f); soft = arr(f.filter(ImageFilter.GaussianBlur(70))); edge = a - soft
    o = np.ones_like(a) * np.array(base); o = o * (1 - veil) + soft * veil + edge * keep
    for c, *g, s in lights: m = glow(*g) * s; o = o * (1 - m) + np.array(c) * m
    save(out, o)
lilac('pearl-light', 'pearl-silk-light', [.945, .925, .985], .5, [([1, 1, 1], .5, .1, .8, .16, .55), ([1, .86, .84], .95, .42, .5, .2, .55), ([.80, .74, 1], .02, .62, .55, .22, .6), ([.72, .84, 1], .9, .8, .5, .2, .45), ([1, .90, .78], .15, .98, .6, .14, .5)], .46)
lilac('pearl-dark', 'pearl-silk-dark', [.10, .09, .20], .6, [([.36, .22, .72], .05, .6, .5, .22, .45), ([.52, .26, .46], .95, .4, .45, .2, .35), ([.14, .28, .62], .9, .82, .5, .2, .4)], .34)
def green(home, lock, out, s, lights):
    a = arr(load(home).resize((W, H))); l = load(lock).resize((W, H)).transpose(Image.FLIP_LEFT_RIGHT); b = arr(l.resize((int(W * 1.2), int(H * 1.2))).crop((60, 420, 60 + W, 420 + H)).filter(ImageFilter.GaussianBlur(3)))
    m = (1 / (1 + np.exp(-(y - .60) / .07)))[..., None] * s; o = a * (1 - m) + b * m
    for c, *g, k in lights: q = glow(*g) * k; o = o * (1 - q) + np.array(c) * q
    save(out, o)
green('aqua-light', 'aqua-lock-light', 'aqua-silk-light', .26, [([1, 1, 1], .25, .3, .7, .2, .5), ([.82, .80, 1], .0, .55, .5, .16, .45)])
green('aqua-dark', 'aqua-lock-dark', 'aqua-silk-dark', .26, [([.12, .16, .42], .0, .5, .5, .18, .4)])

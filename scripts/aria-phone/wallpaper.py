# ARIA-PHONE-1: the phone's wallpapers. Three very large discs of colour, one lying over the next, lit along the edge.
# Drawn from scratch: python3 scripts/aria-phone/wallpaper.py  (needs numpy, scipy, Pillow) -> public/aria-phone/<name>-<light|dark>.webp
# White text sits on these, so the light versions stay at mid tones and no edge is paler than a white label can stand on.
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as gf
W, H = 1170, 2532
yy, xx = np.mgrid[0:H, 0:W].astype(float); u, v = xx / W, yy / W
c = lambda h: np.array([int(h[i:i+2], 16) for i in (1, 3, 5)], float) / 255
DISCS = [(1.78, 1.62, 1.42, .20), (-.55, 2.38, 1.52, .30), (1.5, 2.98, 1.48, .26)]
def make(name, top, bot, glow, edges, deeps, shade):
    t = np.clip(v / 2.16, 0, 1)[..., None]; img = c(top) * (1 - t) + c(bot) * t
    g = np.exp(-(((u - .15) / .55) ** 2 + ((v - .1) / .5) ** 2))[..., None] * .55; img = img * (1 - g) + c(glow) * g
    for (cx, cy, r, fall), edge, deep in zip(DISCS, edges, deeps):
        d = r - np.hypot(u - cx, v - cy); m = np.clip(d * W / 1.6 + .5, 0, 1)
        img *= 1 - (gf(np.clip(d * W / 60 + 1.2, 0, 1), 64) * shade * (1 - m))[..., None]
        k = np.exp(-np.clip(d, 0, 9) / fall)[..., None]; col = c(deep) * (1 - k) + c(edge) * k
        rim = np.exp(-np.clip(d, 0, 9) / .003)[..., None] * .16 * m[..., None]
        img = img * (1 - m[..., None]) + col * m[..., None]; img = img * (1 - rim) + rim
    img += np.random.default_rng(1).normal(0, .005, (H, W, 1))
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8')).save('public/aria-phone/' + name + '.webp', quality=82, method=6)
SETS = {
  'canopy':  (('#33808a', '#1a5557', '#5ea3ab', ('#d8a660', '#62ab8f', '#459080'), ('#3f8a7c', '#1b625c', '#0e4544')), ('#0d1c22', '#060d10', '#1d3b45', ('#a97d42', '#357060', '#225448'), ('#163531', '#0b2423', '#071514'))),
  'harbour': (('#3d6fa8', '#1d3f74', '#6d9bcc', ('#8fb2cf', '#5f93c4', '#4a7db6'), ('#3c73a8', '#22518c', '#14366a')), ('#0c1626', '#060b14', '#1c3152', ('#56789a', '#30588a', '#264a78'), ('#14293f', '#0c1d34', '#071221'))),
  'dusk':    (('#8a5a86', '#4b3566', '#b184a5', ('#dd9a7c', '#b0708f', '#8a5f9c'), ('#a8607e', '#6b4480', '#40305f')), ('#1c1224', '#0c0812', '#3a2542', ('#a8654c', '#713f60', '#513868'), ('#3c2034', '#26182f', '#140d1c'))),
  'slate':   (('#5d6a76', '#333d47', '#8795a1', ('#9aa6ae', '#7b8994', '#677581'), ('#5c6974', '#424e59', '#2a333c')), ('#14181c', '#090b0d', '#2a3238', ('#66727b', '#434e57', '#374149'), ('#22292e', '#171c21', '#0d1013'))),
}
for n, (light, dark) in SETS.items(): make(n + '-light', *light, .2); make(n + '-dark', *dark, .55)

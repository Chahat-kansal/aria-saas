# PHONE-PASS — put many tall screenshots side by side so they can be looked at in one go.
#   python3 scripts/phone-pass/sheet.py <out.png> <column-height> <img> [img ...]   (tall shots are cut into columns)
import sys
from PIL import Image, ImageDraw
out, H, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
cols = []
for f in files:
    im = Image.open(f).convert('RGB')
    w = 384 if im.width in (576, 384) else 900
    im = im.resize((w, round(im.height * w / im.width)))
    for y in range(0, im.height, H):
        part = im.crop((0, y, w, min(y + H, im.height)))
        if part.height > 40 or y == 0: cols.append((f.split('/')[-1] + (' +%d' % y if y else ''), part))
W = sum(c.width + 12 for _, c in cols)
sheet = Image.new('RGB', (W, H + 22), (255, 0, 255)); d = ImageDraw.Draw(sheet); x = 0
for n, c in cols:
    sheet.paste(c, (x, 22)); d.text((x + 4, 4), n[:62], fill=(255, 255, 255)); x += c.width + 12
sheet.save(out); print(out, sheet.size)

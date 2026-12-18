"""Cover image for the project page, built from real app screenshots.

    python video/make_cover.py   ->  docs/media/cover.png (1800x1200)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'video' / 'shots'
FONTS = Path.home() / '.cache' / 'narrated-video' / 'fonts'
W, H = 1800, 1200
GOLD, INK, MUTED = (240, 200, 90), (238, 240, 232), (170, 186, 172)


def font(name, size):
    return ImageFont.truetype(str(FONTS / f'Inter-{name}.ttf'), size)


def vertical_gradient(top, bottom):
    img = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, bottom)))
    return img


def card(path, crop, width):
    im = Image.open(path).convert('RGB').crop(crop)
    im = im.resize((width, int(im.height * width / im.width)), Image.LANCZOS)
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, *im.size], 22, fill=255)
    return im, mask


def paste_with_shadow(base, im, mask, xy):
    sh = Image.new('RGBA', (im.width + 80, im.height + 80), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([40, 50, im.width + 40, im.height + 50], 26, fill=(0, 0, 0, 150))
    sh = sh.filter(ImageFilter.GaussianBlur(24))
    base.paste(sh, (xy[0] - 40, xy[1] - 40), sh)
    border = Image.new('RGB', (im.width + 4, im.height + 4), (90, 110, 92))
    bm = Image.new('L', border.size, 0)
    ImageDraw.Draw(bm).rounded_rectangle([0, 0, *border.size], 24, fill=255)
    base.paste(border, (xy[0] - 2, xy[1] - 2), bm)
    base.paste(im, xy, mask)


base = vertical_gradient((24, 38, 30), (12, 20, 16)).convert('RGBA')
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([1000, 150, 1900, 1050], fill=(240, 200, 90, 40))
base = Image.alpha_composite(base, glow.filter(ImageFilter.GaussianBlur(160)))

# Screenshots: knowledge map behind, explain-my-mistake in front.
back, bmask = card(SHOTS / 'v2-map.png', (230, 120, 1920, 1200), 820)
paste_with_shadow(base, back, bmask, (930, 120))
front, fmask = card(SHOTS / 'v2-explain.png', (230, 70, 1920, 1100), 900)
paste_with_shadow(base, front, fmask, (820, 560))

d = ImageDraw.Draw(base)
x = 110
d.rounded_rectangle([x, 230, x + 70, 238], 4, fill=GOLD)
d.text((x, 270), 'Memora', font=font('ExtraBold', 150), fill=INK)
lines = ['Adaptive learning', 'that works offline']
for i, s in enumerate(lines):
    d.text((x, 470 + i * 78), s, font=font('SemiBold', 62), fill=GOLD if i else INK)
body = ['Finds the misconception behind', 'a wrong answer, fixes it, and', 'checks you still remember.']
for i, s in enumerate(body):
    d.text((x, 670 + i * 50), s, font=font('Regular', 38), fill=MUTED)

chips = ['Any subject', 'No account', 'Private by design']
cx, cy = x, 880
for c in chips:
    f = font('Medium', 30)
    w = d.textlength(c, font=f)
    if cx + w + 44 > 760:
        cx, cy = x, cy + 76
    d.rounded_rectangle([cx, cy, cx + w + 44, cy + 58], 29, outline=(110, 135, 112), width=2, fill=(30, 46, 36))
    d.text((cx + 22, cy + 12), c, font=f, fill=INK)
    cx += w + 64

out = ROOT / 'docs' / 'media' / 'cover.png'
base.convert('RGB').save(out, optimize=True)
print('saved', out)

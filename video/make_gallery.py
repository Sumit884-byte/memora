"""Captioned gallery images (1800x1200) built from real app screenshots.

    python video/make_gallery.py   ->  docs/media/gallery/NN-name.png
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'video' / 'shots'
OUT = ROOT / 'docs' / 'media' / 'gallery'
OUT.mkdir(parents=True, exist_ok=True)
FONTS = Path.home() / '.cache' / 'narrated-video' / 'fonts'
W, H = 1800, 1200
GOLD, INK = (240, 200, 90), (238, 240, 232)

SLIDES = [
    ('explain', 'v2-explain', 'Explain my mistake', 'A wrong answer gets a reason and a way back'),
    ('plan', 'v2-today-plan', 'Study planner', 'A plan that fits the minutes you have'),
    ('strips', 'v2-explore-strips', 'Explore', 'Drag the sliders and compare fractions'),
    ('adder', 'v2-explore-adder', 'Explore', 'Add fractions by cutting same-size pieces'),
    ('food-chain', 'v2-explore-pop', 'Explore', 'Remove the foxes and watch the grass'),
    ('progress', 'v2-progress', 'Progress', 'Where you stand, skill by skill'),
    ('profile', 'v2-dna', 'Learning profile', 'Understanding, recall and application, measured separately'),
    ('map', 'v2-map', 'Knowledge map', 'See which ideas each skill builds on'),
    ('upcoming', 'v2-upcoming', 'Revision', 'What comes back for review, day by day'),
    ('notes', 'v2-notes', 'Revision notes', 'Revise the ideas you need most first'),
    ('jump', 'v2-jump', 'Quick jump', 'Press Ctrl/Cmd+K to reach any page or subject'),
    ('teacher', 'v2-teacher-attention', 'Teacher insights', 'Topics that need class time, aggregate only'),
    ('trend', 'v2-teacher-trend', 'Teacher insights', 'Weekly class trends'),
    ('ai-pack', 'v2-ai-done', 'AI pack builder', 'Draft a new subject pack online, review it first'),
    ('ai-learn', 'v2-ai-learn', 'AI pack builder', 'Then study it fully offline'),
    ('offline', '22-offline-learn', 'Offline first', 'No connection? Everything still works'),
]


def font(name, size):
    return ImageFont.truetype(str(FONTS / f'Inter-{name}.ttf'), size)


def background():
    img = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=(int(26 - 12 * t), int(40 - 18 * t), int(32 - 14 * t)))
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([500, 300, 1500, 1300], fill=(240, 200, 90, 28))
    return Image.alpha_composite(img.convert('RGBA'), glow.filter(ImageFilter.GaussianBlur(180)))


def framed(base, im, xy):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, *im.size], 20, fill=255)
    sh = Image.new('RGBA', (im.width + 100, im.height + 100), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([50, 64, im.width + 50, im.height + 64], 24, fill=(0, 0, 0, 160))
    base.alpha_composite(sh.filter(ImageFilter.GaussianBlur(26)), (xy[0] - 50, xy[1] - 50))
    border = Image.new('RGB', (im.width + 4, im.height + 4), (92, 114, 95))
    bm = Image.new('L', border.size, 0)
    ImageDraw.Draw(bm).rounded_rectangle([0, 0, *border.size], 22, fill=255)
    base.paste(border, (xy[0] - 2, xy[1] - 2), bm)
    base.paste(im, xy, mask)


def slide(i, name, shot, kicker, title):
    base = background()
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([90, 70, 150, 77], 4, fill=GOLD)
    d.text((90, 92), kicker.upper(), font=font('Bold', 30), fill=GOLD)
    size = 64
    while d.textlength(title, font=font('Bold', size)) > W - 90 - 330:
        size -= 2
    d.text((90, 136 + (64 - size) // 2), title, font=font('Bold', size), fill=INK)
    d.text((W - 90, 100), 'Memora', font=font('ExtraBold', 34), fill=(150, 170, 152), anchor='ra')
    im = Image.open(SHOTS / f'{shot}.png').convert('RGB')
    im = im.resize((1440, 900), Image.LANCZOS)
    framed(base, im, ((W - im.width) // 2, 255))
    out = OUT / f'{i:02d}-{name}.png'
    base.convert('RGB').save(out, optimize=True)
    return out


def mobile(i):
    base = background()
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([110, 380, 170, 387], 4, fill=GOLD)
    d.text((110, 404), 'ON A PHONE', font=font('Bold', 30), fill=GOLD)
    for k, s in enumerate(['Learn anywhere,', 'even offline']):
        d.text((110, 450 + k * 84), s, font=font('Bold', 72), fill=GOLD if k else INK)
    d.text((110, 650), 'Installs from the browser. No app store,\nno account, no tracking.', font=font('Regular', 36), fill=(170, 186, 172), spacing=14)
    im = Image.open(SHOTS / '23-mobile.png').convert('RGB')
    im = im.resize((int(im.width * 1060 / im.height), 1060), Image.LANCZOS)
    framed(base, im, (1080, 70))
    out = OUT / f'{i:02d}-mobile.png'
    base.convert('RGB').save(out, optimize=True)
    return out


for i, s in enumerate(SLIDES, 1):
    print('saved', slide(i, *s).name)
print('saved', mobile(len(SLIDES) + 1).name)

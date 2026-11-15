#!/usr/bin/env python3
from __future__ import annotations

import json
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent
IMAGES_DIR = ROOT / "images"
W, H = 900, 600
SS = 2
CW, CH = W * SS, H * SS
SEED = 20260303

REGULAR_FONTS = [
    ("/System/Library/Fonts/Supplemental/Arial.ttf", 0),
    ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", 0),
    ("/System/Library/Fonts/Helvetica.ttc", 0),
    ("/System/Library/Fonts/Supplemental/Verdana.ttf", 0),
    ("/System/Library/Fonts/Supplemental/DejaVu Sans.ttf", 0),
    ("/Library/Fonts/Arial.ttf", 0),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 0),
    ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", 0),
]

BOLD_FONTS = [
    ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 0),
    ("/System/Library/Fonts/Helvetica.ttc", 1),
    ("/System/Library/Fonts/Supplemental/Verdana Bold.ttf", 0),
    ("/System/Library/Fonts/Supplemental/DejaVuSans-Bold.ttf", 0),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
    ("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", 0),
]

TRANSLIT = str.maketrans({
    "А": "A", "Б": "B", "В": "V", "Г": "G", "Д": "D", "Е": "E", "Ё": "E",
    "Ж": "Zh", "З": "Z", "И": "I", "Й": "Y", "К": "K", "Л": "L", "М": "M",
    "Н": "N", "О": "O", "П": "P", "Р": "R", "С": "S", "Т": "T", "У": "U",
    "Ф": "F", "Х": "Kh", "Ц": "Ts", "Ч": "Ch", "Ш": "Sh", "Щ": "Shch",
    "Ъ": "", "Ы": "Y", "Ь": "", "Э": "E", "Ю": "Yu", "Я": "Ya",
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
})


def _load_font(path: str, index: int, size: int):
    try:
        return ImageFont.truetype(path, size, index=index)
    except Exception:
        return None


def _mask_bytes(font, text: str) -> bytes:
    try:
        return bytes(font.getmask(text))
    except Exception:
        return b""


def _has_cyrillic(font) -> bool:
    cyr = _mask_bytes(font, "Л")
    missing = _mask_bytes(font, "\uE000")
    return bool(cyr) and cyr != missing


def _select_fonts():
    regular = None
    cyr = False
    for path, index in REGULAR_FONTS:
        probe = _load_font(path, index, 42)
        if probe is None:
            continue
        if regular is None:
            regular = (path, index)
        if _has_cyrillic(probe):
            regular = (path, index)
            cyr = True
            break
    bold = None
    for path, index in BOLD_FONTS:
        probe = _load_font(path, index, 42)
        if probe is None:
            continue
        if cyr and not _has_cyrillic(probe):
            continue
        bold = (path, index)
        break
    if bold is None:
        bold = regular
    return regular, bold, cyr


FONT_REGULAR, FONT_BOLD, HAS_CYRILLIC = _select_fonts()
_FONT_CACHE = {}


def font(size: int, bold: bool = False):
    key = (size, bold)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    spec = FONT_BOLD if bold else FONT_REGULAR
    loaded = None
    if spec is not None:
        loaded = _load_font(spec[0], spec[1], size)
    if loaded is None:
        try:
            loaded = ImageFont.load_default(size=size)
        except TypeError:
            loaded = ImageFont.load_default()
    _FONT_CACHE[key] = loaded
    return loaded


def T(text: str, fallback: str | None = None) -> str:
    if HAS_CYRILLIC:
        return text
    return fallback if fallback is not None else text.translate(TRANSLIT)


def _lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def _stop_color(stops, y):
    if y <= stops[0][0]:
        return stops[0][1]
    for (y0, c0), (y1, c1) in zip(stops, stops[1:]):
        if y <= y1:
            t = (y - y0) / max(1, y1 - y0)
            return _lerp(c0, c1, t)
    return stops[-1][1]


def _vertical_gradient(draw, y0, y1, stops):
    for y in range(y0, y1):
        draw.line([(0, y), (CW, y)], fill=_stop_color(stops, y))


def _lighten(color, amount):
    return tuple(min(255, int(round(c + (255 - c) * amount))) for c in color)


def _tag(draw, xy, text, size=20, fg=(22, 22, 22), bg=(255, 255, 255)):
    f = font(size)
    box = draw.textbbox((0, 0), text, font=f)
    tw = box[2] - box[0]
    th = box[3] - box[1]
    pad = 8
    x0, y0 = xy
    draw.rounded_rectangle(
        [x0, y0, x0 + tw + 2 * pad, y0 + th + 2 * pad],
        radius=6,
        fill=bg,
        outline=(90, 90, 90),
        width=1,
    )
    draw.text((x0 + pad - box[0], y0 + pad - box[1]), text, font=f, fill=fg)


def _sky(img):
    d = ImageDraw.Draw(img)
    _vertical_gradient(d, 0, 824, [
        (0, (24, 64, 146)),
        (340, (84, 143, 212)),
        (620, (171, 210, 240)),
        (824, (221, 235, 246)),
    ])
    clouds = [
        (300, 208, 1.0), (735, 132, 0.72), (1120, 292, 0.82), (1550, 400, 0.55),
    ]
    for cx, cy, scale in clouds:
        for dx, dy, rx, ry, color in [
            (-90, 12, 120, 34, (216, 233, 246)),
            (0, 0, 150, 45, (231, 242, 251)),
            (95, 12, 108, 32, (222, 237, 248)),
            (-15, -18, 92, 36, (244, 249, 253)),
        ]:
            d.ellipse([
                cx + int(dx * scale) - int(rx * scale),
                cy + int(dy * scale) - int(ry * scale),
                cx + int(dx * scale) + int(rx * scale),
                cy + int(dy * scale) + int(ry * scale),
            ], fill=color)


def _sun(img):
    cx, cy = 1505, 205
    overlay = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for r, alpha in [(188, 16), (158, 24), (132, 34), (110, 48)]:
        od.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 236, 150, alpha))
    rgba = Image.alpha_composite(img.convert("RGBA"), overlay)
    img.paste(rgba.convert("RGB"))
    d = ImageDraw.Draw(img)
    for deg in range(0, 360, 18):
        ang = math.radians(deg)
        inner, outer = 108, 190 if deg % 36 == 0 else 168
        d.line([
            (cx + math.cos(ang) * inner, cy + math.sin(ang) * inner),
            (cx + math.cos(ang) * outer, cy + math.sin(ang) * outer),
        ], fill=(255, 246, 188), width=5)
    d.ellipse([cx - 90, cy - 90, cx + 90, cy + 90], fill=(255, 210, 42))
    d.ellipse([cx - 82, cy - 82, cx + 82, cy + 82], fill=(255, 227, 84))
    d.ellipse([cx - 63, cy - 69, cx + 6, cy - 8], fill=(255, 247, 172))


def _mountains(d):
    far = [
        (0, 704), (120, 606), (256, 688), (404, 556), (548, 666),
        (694, 574), (826, 676), (982, 558), (1124, 668), (1282, 584),
        (1432, 682), (1582, 598), (1704, 676), (1800, 618), (1800, 854), (0, 854),
    ]
    d.polygon(far, fill=(122, 148, 176))
    d.polygon([(0, 704), (120, 606), (256, 688), (404, 556), (548, 666), (694, 574),
               (826, 676), (982, 558), (1124, 668), (1282, 584), (1432, 682),
               (1582, 598), (1704, 676), (1800, 618), (1800, 742), (0, 760)],
              fill=(140, 165, 190))
    shadow = [
        [(404, 556), (470, 700), (560, 760)], [(982, 558), (1050, 710), (1140, 780)],
        [(1282, 584), (1350, 720), (1430, 790)], [(694, 574), (742, 716), (800, 780)],
    ]
    for poly in shadow:
        d.polygon(poly, fill=(103, 128, 158))
    for peak, left, right in [
        ((404, 556), (372, 602), (444, 608)), ((548, 666), (522, 696), (574, 696)),
        ((694, 574), (664, 616), (724, 620)), ((982, 558), (950, 604), (1016, 608)),
        ((1282, 584), (1252, 624), (1312, 626)),
    ]:
        d.polygon([peak, left, (peak[0], peak[1] + 18), right], fill=(238, 244, 250))
    ridges = [
        [(404, 556), (440, 640), (500, 760)], [(982, 558), (1020, 650), (1080, 780)],
        [(1282, 584), (1312, 670), (1360, 790)], [(694, 574), (720, 660), (760, 770)],
    ]
    for ridge in ridges:
        d.line(ridge, fill=(74, 99, 132), width=3)
    near = [
        (0, 792), (150, 700), (304, 802), (472, 690), (624, 806),
        (792, 720), (952, 812), (1124, 730), (1292, 816), (1462, 740),
        (1624, 822), (1800, 750), (1800, 874), (0, 874),
    ]
    d.polygon(near, fill=(63, 105, 82))
    d.polygon([(0, 792), (150, 700), (304, 802), (472, 690), (624, 806),
               (792, 720), (952, 812), (1124, 730), (1292, 816), (1462, 740),
               (1624, 822), (1800, 750), (1800, 806), (0, 830)],
              fill=(76, 121, 94))
    for poly in [
        [(150, 700), (200, 792), (258, 832)], [(472, 690), (520, 794), (574, 840)],
        [(792, 720), (836, 812), (884, 850)], [(1124, 730), (1168, 818), (1220, 852)],
        [(1462, 740), (1504, 824), (1558, 858)],
    ]:
        d.polygon(poly, fill=(49, 87, 69))
    for x in range(0, CW, 90):
        d.line([(x, 858), (x + 30, 836)], fill=(52, 91, 70), width=2)


def _ground(img, d, rng):
    _vertical_gradient(d, 820, CH, [
        (820, (118, 178, 88)),
        (1000, (84, 150, 72)),
        (1200, (38, 94, 52)),
    ])
    d.ellipse([-260, 818, 760, 1090], fill=(127, 185, 95))
    d.ellipse([420, 846, 1460, 1140], fill=(101, 166, 84))
    d.ellipse([980, 860, 1900, 1180], fill=(72, 139, 72))
    greens = [(52, 122, 58), (66, 139, 62), (84, 156, 66), (39, 103, 51), (103, 171, 78)]
    for _ in range(1700):
        x = rng.uniform(-10, CW + 10)
        y = rng.uniform(824, CH)
        ln = rng.uniform(7, 27)
        lean = rng.uniform(-5, 5)
        d.line([(x, y), (x + lean, y - ln)], fill=rng.choice(greens), width=rng.choice([2, 2, 2, 3]))


def _path(d, rng):
    d.polygon([(382, 838), (470, 838), (670, 1200), (238, 1200)], fill=(165, 135, 94))
    d.polygon([(406, 838), (452, 838), (628, 1200), (286, 1200)], fill=(181, 151, 108))
    for _ in range(260):
        x = rng.uniform(280, 650)
        y = rng.uniform(850, 1195)
        r = rng.uniform(1.5, 5.0)
        c = rng.choice([(145, 118, 82), (198, 171, 126), (126, 101, 70), (211, 188, 145)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)


def _house(d):
    d.ellipse([272, 820, 790, 884], fill=(55, 105, 55))
    d.rectangle([310, 604, 742, 840], fill=(228, 214, 184))
    for x in range(318, 742, 14):
        d.line([(x, 612), (x, 840)], fill=(208, 192, 160), width=1)
    d.rectangle([310, 824, 742, 840], fill=(128, 124, 114))
    for x in range(310, 742, 42):
        d.line([(x, 824), (x, 840)], fill=(92, 90, 84), width=2)
    d.rectangle([650, 478, 706, 566], fill=(126, 74, 56))
    d.rectangle([644, 472, 712, 486], fill=(92, 54, 42))
    for y in range(492, 566, 14):
        d.line([(650, y), (706, y)], fill=(101, 58, 44), width=2)
    for y, off in [(499, 0), (513, 18), (527, 0), (541, 18), (555, 0)]:
        d.line([(650 + off, y), (650 + off, y + 14)], fill=(101, 58, 44), width=2)
    d.polygon([(278, 610), (526, 452), (774, 610)], fill=(148, 55, 45))
    d.polygon([(278, 610), (526, 452), (774, 610), (760, 626), (526, 474), (292, 626)],
              fill=(103, 36, 31))
    for y in range(480, 612, 14):
        t = (y - 452) / 158
        left = 526 - t * 248
        right = 526 + t * 248
        d.line([(left, y), (right, y)], fill=(119, 41, 36), width=2)
    d.line([(526, 452), (526, 610)], fill=(92, 34, 29), width=3)
    d.line([(278, 610), (774, 610)], fill=(80, 28, 25), width=6)
    d.rectangle([352, 706, 452, 840], fill=(92, 56, 34))
    d.rectangle([362, 718, 442, 790], fill=(112, 70, 43))
    d.rectangle([370, 730, 434, 778], fill=(84, 50, 31))
    d.ellipse([430, 774, 442, 786], fill=(236, 200, 96))
    d.rectangle([352, 704, 452, 714], fill=(72, 43, 28))
    for wx in (474, 596):
        d.rectangle([wx, 638, wx + 88, 716], fill=(246, 244, 236))
        d.rectangle([wx + 7, 645, wx + 81, 709], fill=(126, 187, 226))
        d.line([(wx + 44, 645), (wx + 44, 709)], fill=(246, 244, 236), width=6)
        d.line([(wx + 7, 677), (wx + 81, 677)], fill=(246, 244, 236), width=6)
        d.line([(wx + 12, 705), (wx + 55, 651)], fill=(226, 243, 250), width=4)
        d.line([(wx + 25, 708), (wx + 68, 654)], fill=(196, 227, 244), width=2)
        d.rectangle([wx - 8, 714, wx + 96, 726], fill=(168, 160, 146))
        d.rectangle([wx - 4, 726, wx + 92, 752], fill=(126, 82, 52))
        for fx in range(wx + 6, wx + 90, 18):
            d.ellipse([fx, 730, fx + 10, 742], fill=(219, 62, 72))
            d.ellipse([fx + 4, 734, fx + 10, 740], fill=(247, 190, 68))
    d.ellipse([501, 520, 551, 570], fill=(246, 244, 236))
    d.ellipse([509, 528, 543, 562], fill=(118, 181, 222))
    d.line([(526, 529), (526, 561)], fill=(246, 244, 236), width=4)
    d.line([(510, 545), (542, 545)], fill=(246, 244, 236), width=4)
    d.rounded_rectangle([352, 668, 456, 700], radius=4, fill=(242, 238, 224), outline=(96, 70, 46), width=2)
    d.text((370, 673), T("ДОМ · 3", "DOM · 3"), font=font(18, True), fill=(84, 58, 38))


def _tree(d, rng):
    d.ellipse([800, 812, 1022, 872], fill=(48, 94, 50))
    d.polygon([(868, 840), (891, 648), (926, 648), (948, 840)], fill=(96, 64, 38))
    d.polygon([(891, 648), (904, 648), (916, 840), (900, 840)], fill=(126, 86, 50))
    for y in range(660, 840, 15):
        d.line([(884, y), (896, y + 7)], fill=(74, 48, 28), width=2)
        d.line([(928, y + 4), (940, y + 11)], fill=(74, 48, 28), width=2)
    branches = [
        ((906, 690), (824, 610)), ((918, 676), (992, 604)),
        ((902, 646), (856, 548)), ((922, 650), (972, 566)),
        ((910, 706), (1008, 666)), ((908, 716), (818, 672)),
    ]
    for (x0, y0), (x1, y1) in branches:
        d.line([(x0, y0), (x1, y1)], fill=(90, 60, 36), width=10)
    blobs = [
        (880, 566, 112, 96, (31, 101, 52)),
        (978, 610, 88, 78, (43, 118, 58)),
        (816, 618, 84, 72, (38, 109, 55)),
        (886, 488, 78, 66, (53, 132, 63)),
        (960, 522, 82, 70, (64, 145, 68)),
        (846, 530, 68, 60, (47, 123, 59)),
        (936, 660, 74, 60, (35, 108, 53)),
    ]
    for x, y, rx, ry, color in blobs:
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=color)
    leaf_colors = [(78, 158, 74), (96, 174, 82), (58, 137, 61), (117, 187, 92), (42, 117, 54)]
    for _ in range(900):
        ang = rng.uniform(0, math.tau)
        rad = math.sqrt(rng.random())
        x = 896 + math.cos(ang) * rad * 154
        y = 570 + math.sin(ang) * rad * 120
        r = rng.uniform(1.2, 3.8)
        d.ellipse([x - r, y - r, x + r, y + r], fill=rng.choice(leaf_colors))
    for _ in range(14):
        x = rng.uniform(790, 1000)
        y = rng.uniform(500, 660)
        d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(206, 52, 46))
        d.ellipse([x - 2, y - 4, x + 1, y - 1], fill=(246, 183, 151))


def _fence(d):
    d.line([(1076, 864), (1782, 864)], fill=(66, 109, 62), width=6)
    for x in range(1096, 1780, 88):
        d.rectangle([x, 760, x + 20, 872], fill=(232, 226, 210))
        d.rectangle([x + 14, 760, x + 20, 872], fill=(187, 180, 164))
        d.polygon([(x, 760), (x + 10, 744), (x + 20, 760)], fill=(240, 235, 221))
        d.ellipse([x + 6, 790, x + 11, 795], fill=(118, 110, 96))
        d.ellipse([x + 6, 836, x + 11, 841], fill=(118, 110, 96))
    for y, h in [(792, 14), (830, 12)]:
        d.rectangle([1078, y, 1782, y + h], fill=(225, 218, 200))
        d.rectangle([1078, y + h - 4, 1782, y + h], fill=(181, 173, 156))
        for x in range(1080, 1782, 34):
            d.line([(x, y + 3), (x + 18, y + h - 3)], fill=(203, 195, 177), width=1)


def _checkerboard(d, rng):
    x0, y0, cell, cols, rows = 62, 882, 40, 7, 4
    d.rectangle([x0 - 5, y0 - 5, x0 + cols * cell + 5, y0 + rows * cell + 5],
                fill=(245, 243, 236), outline=(45, 45, 45), width=3)
    for row in range(rows):
        for col in range(cols):
            color = (18, 18, 18) if (row + col) % 2 == 0 else (247, 247, 242)
            d.rectangle([
                x0 + col * cell, y0 + row * cell,
                x0 + (col + 1) * cell, y0 + (row + 1) * cell,
            ], fill=color)
    for _ in range(30):
        x = rng.uniform(x0, x0 + cols * cell)
        y = rng.uniform(y0, y0 + rows * cell)
        d.point((x, y), fill=(120, 120, 120))


def _rings(d):
    cx, cy = 1442, 968
    d.ellipse([cx - 132, cy - 132, cx + 132, cy + 132], fill=(34, 79, 48))
    for deg in range(0, 360, 30):
        ang = math.radians(deg)
        d.line([
            (cx + math.cos(ang) * 18, cy + math.sin(ang) * 18),
            (cx + math.cos(ang) * 124, cy + math.sin(ang) * 124),
        ], fill=(74, 120, 80), width=2)
    for i, r in enumerate(range(18, 130, 12)):
        color = (236, 242, 248) if i % 2 == 0 else (16, 42, 66)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=5)
    d.ellipse([cx - 8, cy - 8, cx + 8, cy + 8], fill=(242, 246, 250))
    d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(18, 18, 18))


def _diagonal_panel(img):
    x0, y0, w, h = 382, 880, 380, 170
    panel = Image.new("RGB", (w, h), (247, 245, 236))
    pd = ImageDraw.Draw(panel)
    step = 12
    for i, c in enumerate(range(-h, w, step)):
        color = (34, 72, 124) if i % 2 == 0 else (169, 47, 43)
        pd.line([(c, 0), (c + h, h)], fill=color, width=4)
    pd.rectangle([0, 0, w - 1, h - 1], outline=(54, 54, 54), width=6)
    img.paste(panel, (x0, y0))
    d = ImageDraw.Draw(img)


def _swatches(d):
    colors = [
        (220, 45, 45), (240, 128, 30), (245, 210, 35), (158, 208, 45),
        (40, 160, 70), (24, 154, 140), (28, 178, 214), (38, 108, 208),
        (70, 68, 198), (124, 68, 190), (188, 58, 174), (234, 88, 148),
        (150, 95, 55), (122, 127, 136),
    ]
    x, y, w, h, gap = 62, 1128, 112, 60, 10
    for i, color in enumerate(colors):
        x0 = x + i * (w + gap)
        d.rectangle([x0, y, x0 + w, y + h], fill=color, outline=(35, 35, 35), width=2)
        d.rectangle([x0 + 5, y + 5, x0 + w - 5, y + 13], fill=_lighten(color, 0.42))
        d.rectangle([x0 + 5, y + 13, x0 + w - 5, y + 16], fill=_lighten(color, 0.2))
        d.rectangle([x0 + 5, y + h - 9, x0 + w - 5, y + h - 5], fill=tuple(max(0, c - 38) for c in color))


def _title_panel(img):
    overlay = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle([50, 46, 1172, 264], radius=20, fill=(10, 30, 60, 60))
    od.rounded_rectangle([40, 34, 1162, 252], radius=20, fill=(255, 255, 255, 232),
                         outline=(198, 214, 234, 255), width=3)
    od.rounded_rectangle([48, 42, 1154, 244], radius=14, outline=(255, 255, 255, 210), width=2)
    img.paste(Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB"))


def _scene_text(d):
    d.text((72, 54), T("ЛАБОРАТОРНАЯ 3 · ВАРИАНТ 3"), font=font(56, True), fill=(17, 27, 47))
    d.text((74, 138), "SHARPNESS · HISTOGRAM · CLAHE", font=font(34), fill=(36, 47, 68))
    d.text((74, 184), T("0123456789 · ABCdef · резкость"), font=font(32), fill=(56, 66, 86))
    _tag(d, (60, 842), T("ШАХМАТКА · 7×4", "CHECKER · 7x4"), size=19)
    _tag(d, (382, 842), T("МИКРОЛИНИИ · 45°", "MICROLINES · 45°"), size=19)
    _tag(d, (62, 1068), "0123456789 · TEST", size=18, fg=(34, 34, 34), bg=(238, 238, 232))


def _base_scene():
    rng = random.Random(SEED)
    img = Image.new("RGB", (CW, CH), (220, 235, 245))
    _sky(img)
    _sun(img)
    d = ImageDraw.Draw(img)
    _mountains(d)
    _ground(img, d, rng)
    _path(d, rng)
    _house(d)
    _tree(d, rng)
    _fence(d)
    _checkerboard(d, rng)
    _rings(d)
    _diagonal_panel(img)
    d = ImageDraw.Draw(img)
    _swatches(d)
    _title_panel(img)
    d = ImageDraw.Draw(img)
    _scene_text(d)
    return img.resize((W, H), Image.Resampling.LANCZOS)


def _noise_layer(size, sigma, seed):
    rng = random.Random(seed)
    lut = [int(round(rng.gauss(0.0, sigma))) for _ in range(4096)]
    n = size[0] * size[1] * 3
    buf = bytearray(n)
    getbits = rng.getrandbits
    for i in range(n):
        v = 128 + lut[getbits(12)]
        buf[i] = 0 if v < 0 else (255 if v > 255 else v)
    return Image.frombytes("RGB", size, bytes(buf))


def add_gaussian_color_noise(img, sigma, seed):
    noise = _noise_layer(img.size, sigma, seed)
    return ImageChops.add(img, noise, scale=1.0, offset=-128)


def add_salt_pepper(img, fraction, seed):
    rng = random.Random(seed)
    px = img.load()
    w, h = img.size
    for _ in range(int(w * h * fraction)):
        x = rng.randrange(w)
        y = rng.randrange(h)
        px[x, y] = (255, 255, 255) if rng.getrandbits(1) else (0, 0, 0)
    return img


def compress_range(img, lo, hi):
    span = hi - lo
    lut = [max(0, min(255, int(round(lo + i * span / 255.0)))) for i in range(256)]
    return img.point(lut * 3)


def make_blurred(base):
    img = base.filter(ImageFilter.GaussianBlur(2.5))
    return add_gaussian_color_noise(img, 3.0, SEED + 1)


def make_noisy(base):
    img = add_gaussian_color_noise(base, 24.0, SEED + 2)
    return add_salt_pepper(img, 0.004, SEED + 3)


def make_lowcontrast(base):
    return compress_range(base, 88, 170)


def make_dark(base):
    lut = [max(0, min(255, int(round(255.0 * ((i / 255.0) ** 2.2) * 0.55)))) for i in range(256)]
    return base.point(lut * 3)


def make_overexposed(base):
    lut = [max(0, min(255, int(round(0.6 * i + 115.0)))) for i in range(256)]
    return base.point(lut * 3)


def make_mixed(base):
    img = compress_range(base, 92, 168)
    img = img.filter(ImageFilter.GaussianBlur(1.8))
    return add_gaussian_color_noise(img, 14.0, SEED + 4)


def make_gradient_narrow():
    vertical = Image.linear_gradient("L").resize((CW, CH), Image.Resampling.BILINEAR)
    horizontal = Image.linear_gradient("L").rotate(90, expand=True).resize((CW, CH), Image.Resampling.BILINEAR)
    mix = Image.blend(horizontal, vertical, 0.32)
    lut = [int(round(105.0 + i * 45.0 / 255.0)) for i in range(256)]
    img = mix.point(lut).convert("RGB")
    d = ImageDraw.Draw(img)
    d.ellipse([700, 430, 1390, 1120], fill=(112, 112, 112))
    d.ellipse([760, 490, 1330, 1060], outline=(114, 114, 114), width=10)
    d.rectangle([1262, 160, 1642, 460], fill=(145, 145, 145), outline=(150, 150, 150), width=4)
    d.polygon([(1370, 770), (1206, 1042), (1534, 1042)], fill=(118, 118, 118))
    d.ellipse([164, 742, 510, 1080], outline=(110, 110, 110), width=8)
    d.line([(76, 326), (1722, 326)], fill=(116, 116, 116), width=3)
    d.line([(76, 332), (1722, 332)], fill=(142, 142, 142), width=3)
    d.text((82, 70), T("ГРАДИЕНТ · LINEAR / EQUALIZE", "GRADIENT · LINEAR / EQUALIZE"),
           font=font(50, True), fill=(150, 150, 150))
    d.text((84, 140), T("УЗКИЙ ДИАПАЗОН 105–150", "NARROW RANGE 105-150"),
           font=font(30), fill=(108, 108, 108))
    d.text((1230, 1018), "0123456789", font=font(38, True), fill=(108, 108, 108))
    d.text((1232, 1064), "CLAHE · 8×8", font=font(24), fill=(145, 145, 145))
    for i in range(9):
        x = 90 + i * 86
        d.line([(x, 560), (x, 610)], fill=(112, 112, 112), width=3)
        d.text((x - 10, 620), str(i), font=font(22), fill=(143, 143, 143))
    img = img.resize((W, H), Image.Resampling.LANCZOS)
    img = add_gaussian_color_noise(img, 0.85, SEED + 5)
    return img.point([max(105, min(150, i)) for i in range(256)] * 3)


def _text_lowcontrast():
    bg = (198, 198, 196)
    img = Image.new("RGB", (CW, CH), bg)
    d = ImageDraw.Draw(img)
    rng = random.Random(SEED + 6)
    for y in range(0, CH, 72):
        d.line([(0, y), (CW, y)], fill=(195, 195, 193), width=2)
    d.text((80, 58), T("НИЗКИЙ КОНТРАСТ · CLAHE", "LOW CONTRAST · CLAHE"),
           font=font(52, True), fill=(121, 121, 119))
    d.text((82, 128), "LOW CONTRAST TEXT · SHARPNESS · HISTOGRAM",
           font=font(29), fill=(137, 137, 135))
    d.line([(80, 178), (1720, 178)], fill=(169, 169, 167), width=2)
    d.line([(80, 182), (1720, 182)], fill=(187, 187, 185), width=1)
    body = [
        (80, 212, 27, T("Съешь ещё этих мягких французских булок, да выпей чаю.")),
        (80, 252, 26, T("В чащах юга жил бы цитрус? Да, но фальшивый экземпляр!")),
        (80, 292, 25, T("ШИБЕР: 256 · 128 · 64 · 32 · 16 · 8 · 4 · 2 · 1")),
        (80, 332, 24, T("Гистограмма и CLAHE сохраняют тонкие линии и цифры.")),
        (80, 372, 22, T("0123456789 9876543210 3.1415926535 2.7182818284")),
        (80, 410, 20, T("мелкий текст · тонкие линии · низкий контраст")),
        (930, 212, 27, "The quick brown fox jumps over the lazy dog."),
        (930, 252, 26, "Pack my box with five dozen liquor jugs."),
        (930, 292, 25, "Sphinx of black quartz, judge my vow."),
        (930, 332, 24, "How vexingly quick daft zebras jump!"),
        (930, 372, 22, "0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        (930, 410, 20, "abcdefghijklmnopqrstuvwxyz · 0123456789"),
    ]
    for x, y, size, text in body:
        d.text((x, y), text, font=font(size), fill=(124, 124, 122))
    for row in range(5):
        for col in range(9):
            x = 930 + col * 88
            y = 478 + row * 34
            d.text((x, y), f"{row * 9 + col:02d}", font=font(19), fill=(140, 140, 138))
            d.line([(x, y + 26), (x + 52, y + 26)], fill=(176, 176, 174), width=1)
    x0, y0, cell, cols, rows = 80, 958, 24, 21, 5
    d.text((80, 930), T("ШАХМАТКА · 12 px", "CHECKERBOARD · 12 px"), font=font(18), fill=(133, 133, 131))
    for row in range(rows):
        for col in range(cols):
            color = (181, 181, 179) if (row + col) % 2 == 0 else (169, 169, 167)
            d.rectangle([
                x0 + col * cell, y0 + row * cell,
                x0 + (col + 1) * cell, y0 + (row + 1) * cell,
            ], fill=color)
    d.rectangle([x0 - 2, y0 - 2, x0 + cols * cell + 2, y0 + rows * cell + 2],
                outline=(158, 158, 156), width=2)
    for i in range(101):
        x = 1080 + i * 6
        h = 16 if i % 10 == 0 else (10 if i % 5 == 0 else 6)
        d.line([(x, 1052), (x, 1052 - h)], fill=(138, 138, 136), width=1)
        if i % 10 == 0:
            d.text((x - 8, 1058), str(i // 10), font=font(16), fill=(145, 145, 143))
    for i in range(51):
        x = 930 + i * 14
        y = 1108
        d.line([(x, y), (x, y + (18 if i % 5 == 0 else 9))], fill=(155, 155, 153), width=2)
    for _ in range(500):
        x = rng.randrange(CW)
        y = rng.randrange(CH)
        d.point((x, y), fill=rng.choice([(194, 194, 192), (201, 201, 199), (196, 196, 194)]))
    d.rectangle([0, 0, CW - 1, CH - 1], outline=(178, 178, 176), width=4)
    return img.resize((W, H), Image.Resampling.LANCZOS)


def _percentile(hist, fraction):
    total = sum(hist)
    target = total * fraction
    acc = 0
    for value, count in enumerate(hist):
        acc += count
        if acc >= target:
            return value
    return 255


def inspect(path: Path):
    img = Image.open(path)
    if img.mode != "RGB":
        raise RuntimeError(f"{path.name}: expected RGB, got {img.mode}")
    if img.size != (W, H):
        raise RuntimeError(f"{path.name}: expected {W}x{H}, got {img.size}")
    lum = img.convert("L")
    stat = ImageStat.Stat(lum)
    hist = lum.histogram()
    occupied = sum(1 for i in range(16) if sum(hist[i * 16:(i + 1) * 16]) > 0)
    size_kb = path.stat().st_size / 1024.0
    if path.stat().st_size < 20 * 1024:
        raise RuntimeError(f"{path.name}: too small ({size_kb:.1f} KB)")
    return {
        "file": path.name,
        "size": img.size,
        "mode": img.mode,
        "min": int(stat.extrema[0][0]),
        "max": int(stat.extrema[0][1]),
        "mean": stat.mean[0],
        "std": stat.stddev[0],
        "p1": _percentile(hist, 0.01),
        "p99": _percentile(hist, 0.99),
        "bins": occupied,
        "kb": size_kb,
    }


MANIFEST = [
    {
        "file": "detail-sharp.png",
        "title": "Эталон: резкий детальный сюжет",
        "tag": "эталон",
        "recommended": "unsharp",
        "description": "Чистая сцена с мелкой текстурой, текстом и цветовыми полями для сравнения алгоритмов.",
    },
    {
        "file": "detail-blurred.png",
        "title": "Размытие: потеря микродеталей",
        "tag": "размытие",
        "recommended": "unsharp",
        "description": "Та же сцена после гауссова размытия: контуры и тонкие линии потеряли резкость.",
    },
    {
        "file": "detail-noisy.png",
        "title": "Шум: гауссов цветной шум",
        "tag": "шум",
        "recommended": "unsharp",
        "description": "Эталон с сильным цветовым шумом и солью-перцем для проверки порогового усиления.",
    },
    {
        "file": "detail-lowcontrast.png",
        "title": "Низкий контраст: узкая гистограмма",
        "tag": "низкий контраст",
        "recommended": "linear",
        "description": "Сцена сжата в диапазон яркостей примерно [88, 170], гистограмма почти без краёв.",
    },
    {
        "file": "detail-dark.png",
        "title": "Тень: недоэкспонированная сцена",
        "tag": "тень",
        "recommended": "clahe",
        "description": "Недоэкспонированная сцена с гаммой 2,2: детали скрыты в тенях, гистограмма у нуля.",
    },
    {
        "file": "detail-overexposed.png",
        "title": "Пересвет: выбитые света",
        "tag": "пересвет",
        "recommended": "clahe",
        "description": "Яркая сцена с подъёмом и отсечением светов, где светлые области сливаются в белое.",
    },
    {
        "file": "detail-mixed.png",
        "title": "Смешанное: контраст, размытие и шум",
        "tag": "смешанное",
        "recommended": "clahe",
        "description": "Низкий контраст, размытие и шум вместе создают сложный случай для CLAHE и усиления.",
    },
    {
        "file": "gradient-narrow.png",
        "title": "Градиент: узкий диапазон",
        "tag": "градиент",
        "recommended": "equalizeHSV",
        "description": "Плавный двунаправленный градиент в диапазоне [105, 150] с малоконтрастными фигурами.",
    },
    {
        "file": "text-lowcontrast.png",
        "title": "Текст: тонкие линии на сером",
        "tag": "текст",
        "recommended": "clahe",
        "description": "Светло-серый фон с тёмно-серым мелким текстом, цифрами и низкоконтрастной шахматкой.",
    },
]


def main():
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    base = _base_scene()
    images = {
        "detail-sharp.png": base,
        "detail-blurred.png": make_blurred(base),
        "detail-noisy.png": make_noisy(base),
        "detail-lowcontrast.png": make_lowcontrast(base),
        "detail-dark.png": make_dark(base),
        "detail-overexposed.png": make_overexposed(base),
        "detail-mixed.png": make_mixed(base),
        "gradient-narrow.png": make_gradient_narrow(),
        "text-lowcontrast.png": _text_lowcontrast(),
    }
    for name, img in images.items():
        img.save(IMAGES_DIR / name, format="PNG", optimize=True)
    manifest_path = IMAGES_DIR / "manifest.json"
    manifest_path.write_text(
        json.dumps(MANIFEST, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    rows = [inspect(IMAGES_DIR / name) for name in images]
    header = f"{'file':<24}{'size':<10}{'mode':<6}{'min':>5}{'max':>5}{'mean':>8}{'std':>8}{'p1':>5}{'p99':>5}{'bins':>7}{'KB':>9}"
    print(header)
    print("-" * len(header))
    for row in rows:
        print(
            f"{row['file']:<24}{row['size'][0]}x{row['size'][1]:<5}{row['mode']:<6}"
            f"{row['min']:>5}{row['max']:>5}{row['mean']:>8.2f}{row['std']:>8.2f}"
            f"{row['p1']:>5}{row['p99']:>5}{row['bins']:>5}/16{row['kb']:>8.1f}"
        )
    print(f"\nmanifest: {manifest_path}")
    print(f"font: {font(20).getname() if hasattr(font(20), 'getname') else 'default'} | cyrillic: {HAS_CYRILLIC}")


if __name__ == "__main__":
    main()

# 生成排行榜头像框；四圣兽背景已同步自官网，默认不覆盖。
# 用法：python3 scripts/gen_card_assets.py
# 输出：
#   添加 --placeholder-backgrounds 时才重绘旧版背景占位图
#   miniprogram/images/card/frames/frame-{default|1..9}.png
import argparse
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

W, H = 810, 1080  # 3:4 竖版（等比放大即为 1080×1440）
S = 354  # 头像框画布
R_OUT = S / 2  # 外圈贴到画布边缘，保证能遮住旧描边
R_IN = 150  # 中心 300×300 开窗

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'miniprogram', 'images', 'card')
FRAME_DIR = os.path.join(OUT_DIR, 'frames')

# 四圣兽：底色渐变 + 线条色（朱红 / 青玉 / 银白 / 蓝灰）
BEASTS = [
    ('main', (23, 17, 15), (11, 10, 9), (214, 128, 96), 'phoenix'),
    ('qinglong', (15, 23, 20), (10, 13, 12), (120, 190, 160), 'dragon'),
    ('baihu', (20, 23, 26), (10, 12, 13), (208, 218, 224), 'tiger'),
    ('xuanwu', (15, 18, 24), (9, 11, 14), (128, 152, 180), 'tortoise'),
]


def vgrad(top, bottom):
    img = Image.new('RGB', (W, H), top)
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / (H - 1)
        d.line([(0, y), (W, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return img


def bezier(p0, p1, p2, steps=48):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
        pts.append((x, y))
    return pts


def draw_stroke(layer, pts, color, alpha, width):
    d = ImageDraw.Draw(layer)
    d.line(pts, fill=color + (alpha,), width=width, joint='curve')


def motif_phoenix(layer, color, rng):
    # 朱雀：右侧长羽 + 摆尾，笔触由粗到细
    for i in range(7):
        y = H * (0.18 + 0.1 * i)
        p0 = (W * 1.02, y + rng.uniform(-20, 20))
        p1 = (W * (0.62 + rng.uniform(-0.05, 0.05)), y - rng.uniform(60, 160))
        p2 = (W * (0.28 + rng.uniform(-0.06, 0.06)), y - rng.uniform(20, 70))
        for k in range(3):
            off = k * 7
            pts = [(x, y2 + off) for x, y2 in bezier(p0, p1, p2)]
            draw_stroke(layer, pts, color, 24 + k * 8, 3 - k)
        # 羽枝
        for t in range(0, 48, 4):
            x, y2 = bezier(p0, p1, p2)[t]
            draw_stroke(layer, [(x, y2), (x - 26, y2 + 16)], color, 18, 1)
    # 长尾扫过右下
    tail = bezier((W * 0.98, H * 0.62), (W * 0.52, H * 0.98), (W * 0.06, H * 0.9), 72)
    draw_stroke(layer, tail, color, 34, 3)
    tail2 = bezier((W * 1.0, H * 0.72), (W * 0.6, H * 1.02), (W * 0.14, H * 0.97), 72)
    draw_stroke(layer, tail2, color, 24, 2)


def motif_dragon(layer, color, rng):
    # 青龙：云气卷涡 + 龙身弧线 + 鳞片短弧
    for i in range(9):
        cx = rng.uniform(W * 0.45, W * 1.0)
        cy = rng.uniform(H * 0.1, H * 0.95)
        rad = rng.uniform(34, 96)
        d = ImageDraw.Draw(layer)
        for r in (rad, rad * 0.62):
            d.arc([cx - r, cy - r, cx + r, cy + r],
                  rng.uniform(0, 360), rng.uniform(0, 360),
                  fill=color + (30,), width=1)
    body = bezier((W * 1.02, H * 0.3), (W * 0.5, H * 0.55), (W * 0.12, H * 0.88), 96)
    draw_stroke(layer, body, color, 40, 3)
    for i in range(0, len(body), 6):
        x, y = body[i]
        d = ImageDraw.Draw(layer)
        d.arc([x - 12, y - 12, x + 12, y + 12], 200, 340, fill=color + (26,), width=1)


def motif_tiger(layer, color, rng):
    # 白虎：右侧虎纹（粗细渐变的波浪带）
    d = ImageDraw.Draw(layer)
    for i in range(14):
        x0 = W * (0.42 + 0.045 * i) + rng.uniform(-8, 8)
        amp = rng.uniform(10, 26)
        pts = []
        for y in range(int(H * 0.06), int(H * 0.96), 12):
            pts.append((x0 + math.sin(y / 90.0 + i) * amp, y))
        w = rng.choice([1, 1, 2, 3])
        draw_stroke(layer, pts, color, rng.randint(16, 30), w)


def motif_tortoise(layer, color, rng):
    # 玄武：龟甲六边形网格 + 蛇形缠绕
    d = ImageDraw.Draw(layer)
    cx, cy, rx, ry = W * 0.72, H * 0.68, W * 0.3, H * 0.24
    step = 44
    for row in range(-6, 7):
        for col in range(-6, 7):
            x = cx + col * step
            y = cy + row * step * 0.86
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1:
                continue
            pts = [(x + step * 0.5 * math.cos(math.radians(a)),
                    y + step * 0.5 * math.sin(math.radians(a))) for a in range(0, 361, 60)]
            draw_stroke(layer, pts, color, 20, 1)
    for k in range(2):
        snake = []
        for x in range(0, W, 8):
            snake.append((x, cy - 40 + k * 26 + math.sin(x / 70.0 + k * 2) * 26))
        draw_stroke(layer, snake, color, 28, 2)


MOTIFS = {
    'phoenix': motif_phoenix,
    'dragon': motif_dragon,
    'tiger': motif_tiger,
    'tortoise': motif_tortoise,
}


def add_sheen(img):
    # 柔和掠射反光：大范围低透明度斜向亮带
    sheen = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(sheen)
    d.polygon([(W * 0.48, -40), (W * 0.86, -40), (W * 0.36, H + 40), (W * 0.02, H + 40)],
              fill=(255, 250, 235, 12))
    sheen = sheen.filter(ImageFilter.GaussianBlur(70))
    img.alpha_composite(sheen)


def add_vignette(img):
    mask = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse([-W * 0.35, -H * 0.25, W * 1.35, H * 1.25], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(160))
    dark = Image.new('RGBA', (W, H), (0, 0, 0, 255))
    dark.putalpha(Image.eval(mask, lambda v: int((255 - v) * 0.55)))
    img.alpha_composite(dark)


def add_grain(img, rng):
    noise = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = noise.load()
    for _ in range(26000):
        x, y = rng.randrange(W), rng.randrange(H)
        a = rng.randint(3, 9)
        px[x, y] = (255, 255, 255, a)
    img.alpha_composite(noise)


def make_background(name, top, bottom, color, motif, seed):
    rng = random.Random(seed)
    base = vgrad(top, bottom).convert('RGBA')

    # 右侧主色氛围光
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(glow)
    d.ellipse([W * 0.35, -H * 0.18, W * 1.35, H * 0.85], fill=color + (26,))
    glow = glow.filter(ImageFilter.GaussianBlur(150))
    base.alpha_composite(glow)

    # 雕线纹样（限制在 6% 内边距，避免贴边被硬切）
    margin = 0.06
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    MOTIFS[motif](layer, color, rng)
    # 边缘淡出：用渐变蒙版裁掉四周，让线条自然收细
    fade = Image.new('L', (W, H), 0)
    fd = ImageDraw.Draw(fade)
    fd.rectangle([W * margin, H * margin, W * (1 - margin), H * (1 - margin)], fill=255)
    fade = fade.filter(ImageFilter.GaussianBlur(90))
    layer.putalpha(Image.composite(layer.getchannel('A'), Image.new('L', (W, H), 0), fade))
    base.alpha_composite(layer)

    add_sheen(base)
    add_vignette(base)
    add_grain(base, rng)

    path = os.path.join(OUT_DIR, 'background-%s.jpg' % name)
    base.convert('RGB').save(path, 'JPEG', quality=86, optimize=True)
    return path


# ---------- 头像框 ----------
FRAMES = [
    ('frame-default', (138, 106, 60), (216, 184, 119), (92, 69, 38), 'etch'),
    ('frame-1', (27, 16, 48), (86, 236, 255), (255, 92, 200), 'neon'),
    ('frame-2', (160, 120, 85), (245, 224, 196), (120, 84, 56), 'pearl'),
    ('frame-3', (242, 217, 166), (255, 246, 222), (122, 92, 48), 'cat'),
    ('frame-4', (43, 43, 43), (200, 255, 92), (255, 92, 92), 'skate'),
    ('frame-5', (58, 42, 30), (206, 170, 120), (120, 88, 54), 'tape'),
    ('frame-6', (143, 184, 224), (255, 255, 255), (96, 138, 190), 'cloud'),
    ('frame-7', (47, 125, 138), (214, 240, 236), (26, 86, 96), 'shell'),
    ('frame-8', (42, 31, 74), (196, 168, 255), (120, 92, 200), 'planet'),
    ('frame-9', (224, 122, 47), (255, 226, 160), (176, 82, 24), 'soda'),
]


def make_frame(name, base_c, light_c, dark_c, style):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = cy = S / 2
    # 环带：整体不透明
    d.ellipse([cx - R_OUT, cy - R_OUT, cx + R_OUT, cy + R_OUT], fill=base_c + (255,))
    # 中心开窗（直接写入真透明）
    d.ellipse([cx - R_IN, cy - R_IN, cx + R_IN, cy + R_IN], fill=(0, 0, 0, 0))
    # 内外描边
    for r, c, w in ((R_OUT - 2, dark_c, 2), (R_IN + 2, dark_c, 2), (R_IN + 9, light_c, 1)):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=c + (255,), width=w)

    rng = random.Random(hash(name) & 0xFFFF)
    mid = (R_OUT + R_IN) / 2
    band = R_OUT - R_IN

    if style == 'etch':
        for i in range(72):
            a = math.radians(i * 5)
            r1 = R_IN + 5
            r2 = R_IN + band * (0.55 if i % 3 else 0.95)
            d.line([(cx + r1 * math.cos(a), cy + r1 * math.sin(a)),
                    (cx + r2 * math.cos(a), cy + r2 * math.sin(a))], fill=light_c + (170,), width=1)
        for k in range(4):
            a = math.radians(45 + k * 90)
            x, y = cx + mid * math.cos(a), cy + mid * math.sin(a)
            d.polygon([(x, y - 7), (x + 6, y), (x, y + 7), (x - 6, y)], fill=light_c + (255,))
    elif style == 'neon':
        for i in range(40):
            a = math.radians(i * 9)
            c = light_c if i % 2 else dark_c
            d.arc([cx - (R_OUT - 6), cy - (R_OUT - 6), cx + (R_OUT - 6), cy + (R_OUT - 6)],
                  i * 9, i * 9 + 6, fill=c + (255,), width=5)
    elif style == 'pearl':
        for i in range(18):
            a = math.radians(i * 20)
            x, y = cx + mid * math.cos(a), cy + mid * math.sin(a)
            d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=light_c + (255,),
                      outline=dark_c + (255,))
    elif style == 'cat':
        for i in range(14):
            a = math.radians(i * 25.7)
            x, y = cx + (mid + 4) * math.cos(a), cy + (mid + 4) * math.sin(a)
            d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=light_c + (255,))
            for k in range(3):
                a2 = a + math.radians(-14 + k * 14)
                d.ellipse([x + 10 * math.cos(a2) - 2.5, y + 10 * math.sin(a2) - 2.5,
                           x + 10 * math.cos(a2) + 2.5, y + 10 * math.sin(a2) + 2.5],
                          fill=dark_c + (255,))
    elif style == 'skate':
        for i in range(26):
            a = math.radians(rng.uniform(0, 360))
            x, y = cx + mid * math.cos(a), cy + mid * math.sin(a)
            d.line([(x, y), (x + rng.uniform(-10, 10), y + rng.uniform(-10, 10))],
                   fill=rng.choice([light_c, dark_c]) + (255,), width=3)
    elif style == 'tape':
        for i in range(3):
            r = R_IN + 8 + i * 6
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=light_c + (200,), width=2)
        for i in range(36):
            a = math.radians(i * 10)
            d.line([(cx + (R_IN + 4) * math.cos(a), cy + (R_IN + 4) * math.sin(a)),
                    (cx + (R_OUT - 3) * math.cos(a), cy + (R_OUT - 3) * math.sin(a))],
                   fill=dark_c + (255,), width=1)
    elif style == 'cloud':
        for i in range(10):
            a = math.radians(i * 36 + 10)
            x, y = cx + mid * math.cos(a), cy + mid * math.sin(a)
            for k in range(3):
                d.ellipse([x - 9 + k * 7, y - 6, x + 1 + k * 7, y + 4], fill=light_c + (255,))
    elif style == 'shell':
        for i in range(16):
            a = math.radians(i * 22.5)
            d.arc([cx - R_OUT + 4, cy - R_OUT + 4, cx + R_OUT - 4, cy + R_OUT - 4],
                  i * 22.5, i * 22.5 + 12, fill=light_c + (255,), width=3)
    elif style == 'planet':
        for i in range(3):
            d.ellipse([cx - R_OUT + 3, cy - 10 - i * 5, cx + R_OUT - 3, cy + 10 + i * 5],
                      outline=light_c + (230,), width=2)
        for i in range(12):
            a = math.radians(i * 30)
            x, y = cx + (R_IN + 10) * math.cos(a), cy + (R_IN + 10) * math.sin(a)
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=light_c + (255,))
    elif style == 'soda':
        for i in range(20):
            a = math.radians(i * 18)
            r = rng.uniform(R_IN + 8, R_OUT - 8)
            x, y = cx + r * math.cos(a), cy + r * math.sin(a)
            rr = rng.uniform(2, 5)
            d.ellipse([x - rr, y - rr, x + rr, y + rr], outline=light_c + (255,), width=1)

    path = os.path.join(FRAME_DIR, name + '.png')
    img.save(path, 'PNG', optimize=True)
    return path



# ---------- 方形雕花头像框（对应网页卡片的方形头像窗） ----------
def make_square_frame(name, base_c, light_c, dark_c):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    m = (S - 300) / 2  # 27px 边框带
    # 整块外框不透明
    d.rectangle([0, 0, S - 1, S - 1], fill=base_c + (255,))
    # 中心 300×300 真透明开窗（略作圆角）
    d.rounded_rectangle([m, m, S - m, S - m], radius=10, fill=(0, 0, 0, 0))
    # 内外描边
    d.rectangle([1, 1, S - 2, S - 2], outline=dark_c + (255,), width=2)
    d.rounded_rectangle([m, m, S - m, S - m], radius=10, outline=dark_c + (255,), width=2)
    d.rounded_rectangle([m - 5, m - 5, S - m + 5, S - m + 5], radius=13, outline=light_c + (220,), width=1)
    # 边缘刻度
    for i in range(6, S - 6, 9):
        d.line([(i, 3), (i, 9)], fill=light_c + (150,), width=1)
        d.line([(i, S - 9), (i, S - 3)], fill=light_c + (150,), width=1)
        d.line([(3, i), (9, i)], fill=light_c + (150,), width=1)
        d.line([(S - 9, i), (S - 3, i)], fill=light_c + (150,), width=1)
    # 四角雕花
    for sx, sy in ((0, 0), (S, 0), (0, S), (S, S)):
        cx = m if sx == 0 else S - m
        cy = m if sy == 0 else S - m
        dx = 1 if sx == 0 else -1
        dy = 1 if sy == 0 else -1
        for k, ln in enumerate((16, 12, 8)):
            d.line([(cx + dx * 2, cy + dy * 2),
                    (cx + dx * (8 + ln * 1.6), cy + dy * 2)], fill=light_c + (235,), width=2)
            d.line([(cx + dx * 2, cy + dy * 2),
                    (cx + dx * 2, cy + dy * (8 + ln * 1.6))], fill=light_c + (235,), width=2)
        d.polygon([(cx + dx * 10, cy + dy * 10), (cx + dx * 15, cy + dy * 12),
                   (cx + dx * 12, cy + dy * 15)], fill=light_c + (255,))
    path = os.path.join(FRAME_DIR, name + '.png')
    img.save(path, 'PNG', optimize=True)
    return path


def main():
    parser = argparse.ArgumentParser(description='生成头像框，默认保留官网四圣兽背景')
    parser.add_argument('--placeholder-backgrounds', action='store_true', help='用程序化占位图覆盖官网背景')
    args = parser.parse_args()
    os.makedirs(FRAME_DIR, exist_ok=True)
    made = []
    if args.placeholder_backgrounds:
        for i, (name, top, bottom, color, motif) in enumerate(BEASTS):
            made.append(make_background(name, top, bottom, color, motif, 20261130 + i))
    for spec in FRAMES:
        made.append(make_frame(*spec))
    made.append(make_square_frame('frame-square-default', (128, 98, 56), (226, 196, 132), (74, 54, 28)))
    for p in made:
        print(os.path.basename(p), os.path.getsize(p) // 1024, 'KB')


if __name__ == '__main__':
    main()

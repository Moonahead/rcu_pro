# 重绘小程序图标：PIL 生成 Material 风格 PNG（base64 内嵌 wxss）
# 用法：python3 scripts/gen_icons.py
# 输出：直接重写 ../miniprogram/app.wxss 的图标区段
import base64
import io
import re

from PIL import Image, ImageDraw

S = 96  # 画布
OUT = 48  # 输出尺寸


def make_icon(shape, color):
    """shape: 绘制函数; color: hex。返回 PNG bytes"""
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    shape(d, color)
    img = img.resize((OUT, OUT), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, 'PNG')
    return buf.getvalue()


def b64(data):
    return base64.b64encode(data).decode()


# ---------- 形状绘制 ----------

def _check(d, c):
    d.line([(30, 50), (43, 63), (68, 33)], fill=c, width=11, joint='curve')


def _close(d, c):
    d.line([(32, 32), (64, 64)], fill=c, width=11, joint='curve')
    d.line([(64, 32), (32, 64)], fill=c, width=11, joint='curve')


def _chevron(d, c):
    d.line([(40, 30), (60, 48), (40, 66)], fill=c, width=11, joint='curve')


def _back(d, c):
    d.line([(58, 30), (38, 48), (58, 66)], fill=c, width=11, joint='curve')


def _search(d, c):
    d.ellipse([22, 22, 62, 62], outline=c, width=11)
    d.line([(58, 58), (76, 76)], fill=c, width=13, joint='curve')


def _location(d, c):
    # 环 + 中点（定位标记）
    d.ellipse([22, 22, 74, 74], outline=c, width=11)
    d.ellipse([39, 39, 57, 57], fill=c)


def _star(d, c):
    # 五角星
    import math
    pts = []
    for i in range(10):
        r = 34 if i % 2 == 0 else 14
        a = math.radians(-90 + i * 36)
        pts.append((48 + r * math.cos(a), 50 + r * math.sin(a)))
    d.polygon(pts, fill=c)


def _trophy(d, c):
    # 奖杯：杯身 + 双耳 + 杯柄底座
    d.polygon([(30, 26), (66, 26), (60, 54), (36, 54)], fill=c)
    d.arc([16, 26, 42, 58], 270, 90, fill=c, width=10)
    d.arc([54, 26, 80, 58], 90, 270, fill=c, width=10)
    d.line([(48, 54), (48, 68)], fill=c, width=11)
    d.line([(34, 78), (62, 78)], fill=c, width=11)


def _crown(d, c):
    # 三尖皇冠：底座 + 尖峰 + 顶端圆点
    d.rounded_rectangle([18, 66, 78, 82], radius=7, fill=c)
    d.polygon([(18, 72), (24, 34), (38, 54), (48, 24), (58, 54), (72, 34), (78, 72)], fill=c)
    for x, y in ((24, 32), (48, 22), (72, 32)):
        d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=c)


def _pin(d, c):
    # 定位标记：圆头 + 尖底 + 镂空圆心（用于「在店玩家」）
    d.ellipse([20, 12, 76, 68], fill=c)
    d.polygon([(28, 54), (68, 54), (48, 86)], fill=c)
    h = c.lstrip('#')
    hole = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 0)
    d.ellipse([37, 29, 59, 51], fill=hole)


def _medal(d, c):
    # 奖牌：双绶带 + 圆牌 + 镂空五角星
    import math
    d.polygon([(29, 10), (44, 10), (55, 48), (42, 52)], fill=c)
    d.polygon([(67, 10), (52, 10), (41, 48), (54, 52)], fill=c)
    d.ellipse([24, 36, 72, 84], fill=c)
    # 镂空星：用同色 + 零透明度，避免缩放时边缘发黑
    h = c.lstrip('#')
    hole = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 0)
    pts = []
    for i in range(10):
        r = 12 if i % 2 == 0 else 5.5
        a = math.radians(-90 + i * 36)
        pts.append((48 + r * math.cos(a), 60 + r * math.sin(a)))
    d.polygon(pts, fill=hole)


def _gauge(d, c):
    # 半圆表盘 + 指针 + 中心点（Rating 评分）
    d.arc([18, 26, 78, 86], 180, 360, fill=c, width=10)
    d.line([(48, 58), (65, 39)], fill=c, width=9)
    d.ellipse([41, 51, 55, 65], fill=c)


def _empty_state(d, c):
    # 文档
    d.rectangle([26, 20, 70, 76], outline=c, width=11)
    d.line([(38, 40), (58, 40)], fill=c, width=9)
    d.line([(38, 54), (58, 54)], fill=c, width=9)
    d.line([(38, 68), (50, 68)], fill=c, width=9)


def _profile(d, c):
    d.ellipse([36, 24, 60, 48], fill=c)
    d.ellipse([26, 54, 70, 88], fill=c)


def _copy(d, c):
    d.rectangle([40, 20, 76, 56], outline=c, width=10)
    d.rectangle([20, 40, 56, 76], outline=c, width=10)


def _power(d, c):
    d.arc([24, 24, 72, 72], 70, 290, fill=c, width=11)
    d.line([(48, 20), (48, 50)], fill=c, width=11)


def _exit(d, c):
    # 右侧开口方框 + 右向箭头（切换/退出账号）
    d.line([(24, 24), (24, 72)], fill=c, width=10)
    d.line([(24, 24), (54, 24)], fill=c, width=10)
    d.line([(24, 72), (54, 72)], fill=c, width=10)
    d.line([(42, 48), (72, 48)], fill=c, width=10)
    d.polygon([(64, 36), (64, 60), (80, 48)], fill=c)


def _sync(d, c):
    d.arc([24, 26, 72, 74], 210, 330, fill=c, width=11)
    d.arc([24, 26, 72, 74], 30, 150, fill=c, width=11)
    d.polygon([(72, 42), (72, 66), (90, 54)], fill=c)
    d.polygon([(24, 54), (24, 78), (42, 66)], fill=c)


def _rank(d, c):
    # 阶梯三柱
    d.rectangle([26, 50, 38, 74], fill=c)
    d.rectangle([42, 38, 54, 74], fill=c)
    d.rectangle([58, 24, 70, 74], fill=c)


def _board(d, c):
    d.rectangle([24, 24, 72, 72], outline=c, width=10)
    d.line([(24, 48), (72, 48)], fill=c, width=10)
    d.line([(48, 24), (48, 72)], fill=c, width=10)


def _cert(d, c):
    # 徽章 + 勾
    d.ellipse([22, 22, 74, 74], outline=c, width=11)
    d.line([(38, 50), (45, 58), (62, 36)], fill=c, width=9, joint='curve')


def _more(d, c):
    for x0 in (28, 44, 60):
        d.ellipse([x0, 44, x0 + 8, 52], fill=c)


def _signal(d, c):
    d.line([(30, 48), (66, 48)], fill=c, width=11)


def _status(d, c):
    d.ellipse([26, 26, 70, 70], outline=c, width=11)
    d.ellipse([42, 42, 54, 54], fill=c)


def _settings(d, c):
    import math
    d.ellipse([30, 30, 66, 66], outline=c, width=11)
    d.ellipse([42, 42, 54, 54], fill=c)
    for i in range(8):
        a = math.radians(45 * i)
        cx, cy = 48 + 27 * math.cos(a), 48 + 27 * math.sin(a)
        d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], fill=c)


def _home(d, c):
    d.line([(16, 52), (48, 22), (80, 52)], fill=c, width=11, joint='curve')
    d.line([(30, 48), (30, 78)], fill=c, width=11)
    d.line([(66, 48), (66, 78)], fill=c, width=11)
    d.line([(30, 78), (66, 78)], fill=c, width=11)


def _calculator(d, c):
    d.rectangle([26, 20, 70, 78], outline=c, width=10)
    d.line([(26, 38), (70, 38)], fill=c, width=9)
    for cx, cy in ((38, 52), (58, 52), (38, 66), (58, 66)):
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=c)


def _shield(d, c):
    pts = [(48, 18), (78, 32), (78, 54), (48, 80), (18, 54), (18, 32)]
    d.line(pts + [pts[0]], fill=c, width=11, joint='curve')


def _booking(d, c):
    d.rectangle([26, 26, 70, 80], outline=c, width=10)
    d.line([(26, 44), (70, 44)], fill=c, width=9)
    d.line([(38, 18), (38, 32)], fill=c, width=9)
    d.line([(58, 18), (58, 32)], fill=c, width=9)
    d.line([(36, 58), (60, 58)], fill=c, width=9)
    d.line([(36, 70), (50, 70)], fill=c, width=9)


def _trend(d, c):
    d.line([(24, 62), (44, 42), (56, 54), (72, 34)], fill=c, width=11, joint='curve')
    d.polygon([(58, 24), (80, 24), (80, 46)], fill=c)


# ---------- 图标 × 色版清单 ----------
GREEN = '#14170f'
ORANGE = '#845400'
GOLD = '#d9a441'
INK = '#3f4945'
MUTED = '#787f89'
WHITE = '#ffffff'
BLUE = '#3e7e8e'
FAINT = '#a8a29a'
STAR_MUTED = '#bec9c3'

SHAPES = dict(
    check=_check, close=_close, chevron=_chevron, back=_back, search=_search,
    location=_location, star=_star, trophy=_trophy, crown=_crown, pin=_pin, medal=_medal,
    gauge=_gauge, rating=_gauge,
    empty_state=_empty_state, profile=_profile, copy=_copy, power=_power, sync=_sync,
    rank=_rank, board=_board, cert=_cert, more=_more, signal=_signal, status=_status,
    settings=_settings, home=_home, calculator=_calculator, shield=_shield,
    booking=_booking, trend=_trend,
)

# 类名 → (形状, 颜色) 主版；副版用 --variant 后缀
SPECS = {
    'check': (_check, GREEN),
    'close': (_close, INK),
    'chevron': (_chevron, MUTED),
    'back': (_back, WHITE),
    'search': (_search, MUTED),
    'location': (_location, ORANGE),
    'star': (_star, GOLD),
    'trophy': (_trophy, GOLD),
    'crown': (_crown, GOLD),
    'pin': (_pin, BLUE),
    'dp': (_medal, GREEN),
    'rating': (_gauge, GREEN),
    'empty-state': (_empty_state, FAINT),
    'profile': (_profile, WHITE),
    'copy': (_copy, MUTED),
    'power': (_power, MUTED),
    'sync': (_sync, ORANGE),
    'rank': (_rank, ORANGE),
    'more': (_more, WHITE),
    'signal': (_signal, WHITE),
    'status': (_status, GREEN),
    'settings': (_settings, GREEN),
    'home': (_home, GREEN),
    'calculator': (_calculator, GREEN),
    'shield': (_shield, GREEN),
    'cert': (_cert, GREEN),
    'booking': (_booking, GREEN),
    'board': (_board, INK),
    'trend': (_trend, GREEN),
    'simulate': (_status, ORANGE),
}

# 副版（类名后缀）
VARIANTS = {
    'star--muted': (_star, STAR_MUTED),
    'check--white': (_check, WHITE),
    # 到店胶囊：已到店状态的深绿定位图标
    'location--on': (_location, '#1b3a2d'),
    # 榜单切换 Tab：选中态（深色底）用白色图标
    'dp--light': (_medal, WHITE),
    'rating--light': (_gauge, WHITE),
    # 个人中心核心业务 / 工具行配色变体
    'cert--bronze': (_cert, '#b27b20'),
    'settings--orange': (_settings, '#845400'),
    'board--green': (_board, '#1e6b57'),
    'exit': (_exit, '#3f4945'),
}

css_rules = []
for name, (shape, color) in SPECS.items():
    data = b64(make_icon(shape, color))
    css_rules.append('.icon-%s { background-image: url(data:image/png;base64,%s); }' % (name, data))

for name, (shape, color) in VARIANTS.items():
    data = b64(make_icon(shape, color))
    css_rules.append('.icon-%s { background-image: url(data:image/png;base64,%s); }' % (name, data))

# checkbox 白色勾覆盖（深绿底上的勾）
check_white = b64(make_icon(_check, WHITE))
css_rules.append('.checkbox-tick.icon-check { background-image: url(data:image/png;base64,%s); }' % check_white)

new_block = (
    '/* ===== 图标系统：PIL 重绘 Material 风格 PNG（base64 内嵌） =====\n'
    '   .icon 基类负责布局，.icon-xxx 提供位图；48px 抗锯齿。 */\n'
    '.icon {\n'
    '  position: relative;\n'
    '  display: inline-block;\n'
    '  flex: 0 0 auto;\n'
    '  font-size: 0 !important;\n'
    '  line-height: 1;\n'
    '  background-repeat: no-repeat;\n'
    '  background-position: center;\n'
    '  background-size: contain;\n'
    '}\n'
    + '\n'.join(css_rules) + '\n'
    '/* ===== 图标系统结束 ===== */\n'
)

# ---------- 替换 app.wxss 图标区段（幂等） ----------
path = __file__.rsplit('/scripts/', 1)[0] + '/miniprogram/app.wxss'
with open(path, 'r', encoding='utf-8') as f:
    src = f.read()

START = '/* ===== 图标系统'
END_SENTINEL = '/* ===== 图标系统结束 ===== */'
start = src.index(START)
if END_SENTINEL in src:
    end = src.index(END_SENTINEL, start) + len(END_SENTINEL)
    # 吃掉标记后的一个换行，保持与后续段落间距一致
    if src[end:end + 1] == '\n':
        end += 1
else:
    # 首次迁移：图标规则块以 checkbox 勾选覆盖规则结束
    anchor = '.checkbox-tick.icon-check'
    idx = src.index(anchor, start)
    end = src.index('\n', idx) + 1
out = src[:start] + new_block + src[end:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(out)

print('OK: replaced icon block, %d icon rules written' % len(css_rules))

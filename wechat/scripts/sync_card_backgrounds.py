"""同步官网四圣兽背景（需要 Pillow）。

在线同步：python3 wechat/scripts/sync_card_backgrounds.py
已有原图：python3 wechat/scripts/sync_card_backgrounds.py --source-dir /tmp
原图文件名：rcu-official-{zhuque,qinglong,baihu,xuanwu}.png
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen

BASE = 'https://rcu-league.com/rcu-pro/'
ASSETS = [
    ('zhuque', '朱雀', 'main', 'main', '20261114-v4'),
    ('qinglong', '青龙', 'qinglong', 'qinglong', '20261114-v1'),
    ('baihu', '白虎', 'byakko', 'baihu', '20261114-v1'),
    ('xuanwu', '玄武', 'genbu', 'xuanwu', '20261114-v1'),
]


def main():
    from PIL import Image
    parser = argparse.ArgumentParser(description='同步官网四圣兽背景，保持原尺寸并压缩为 JPEG')
    parser.add_argument('--source-dir', type=Path, help='从此目录读取已下载的 PNG；不访问网络')
    args = parser.parse_args()
    output = Path(__file__).resolve().parents[1] / 'miniprogram/images/card'
    manifest = {'source_page': BASE + 'card.html', 'format': 'JPEG', 'quality': 85, 'assets': []}
    prepared = []
    for rank, (key, name, remote, local, version) in enumerate(ASSETS, 1):
        url = BASE + 'images/card/background-' + remote + '.png?v=' + version
        if args.source_dir:
            data = (args.source_dir / ('rcu-official-' + key + '.png')).read_bytes()
        else:
            with urlopen(url, timeout=60) as response:
                data = response.read()
        with Image.open(io.BytesIO(data)) as original:
            if original.format != 'PNG' or original.size != (1080, 1440):
                raise ValueError('官网素材格式或尺寸发生变化，请先核对：' + url)
            image = io.BytesIO()
            original.convert('RGB').save(image, 'JPEG', quality=85, optimize=True)
        encoded = image.getvalue()
        filename = 'background-' + local + '.jpg'
        prepared.append((filename, encoded))
        manifest['assets'].append({
            'rank': rank, 'beast': name, 'source': url, 'file': filename,
            'width': 1080, 'height': 1440,
            'source_sha256': hashlib.sha256(data).hexdigest(),
            'sha256': hashlib.sha256(encoded).hexdigest(), 'bytes': len(encoded),
        })
    # 全部素材验证并转换成功后才覆盖，下载失败保留现有背景。
    output.mkdir(parents=True, exist_ok=True)
    for filename, encoded in prepared:
        (output / filename).write_bytes(encoded)
        print(f'{filename}: {len(encoded):,} bytes')
    (output / 'backgrounds.source.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()

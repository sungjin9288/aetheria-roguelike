"""전투 표식 픽셀 아이콘 16종 — 원본 시트 생성(generate)과 게임용 조각(build). 2026-12 글 흔적 걷어내기 V5.

    python3 scripts/combat_mark_icons.py generate   # OPENAI_API_KEY 필요, 원본 시트를 덮어쓴다
    python3 scripts/combat_mark_icons.py build      # 원본 시트 → public/assets/combat-marks/<id>.png (32 x 32)

원본: scripts/art_sources/combat-marks/sheet.webp (1024 x 1024, 4 x 4 칸, 무손실)
게임용: public/assets/combat-marks/<id>.png — 칸마다 바탕(자홍)을 투명으로 빼고 그림 둘레를 잘라 32 x 32에 담는다.
아이콘 목록 · 순서는 src/data/combatMarks.ts 의 COMBAT_MARK_ICONS 와 같다(계약 테스트가 대조한다).
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'scripts', 'art_sources', 'combat-marks', 'sheet.webp')
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'combat-marks')
MODEL = os.environ.get('IMG_MODEL', 'gpt-image-2')
ICON_SIZE = 32
GRID = 4

# 칸 순서(왼쪽 위부터 가로로) — src/data/combatMarks.ts 와 같다.
ICONS = [
    ('poison', 'a green poison droplet with a small skull-shaped bubble'),
    ('burn', 'an orange-red flame'),
    ('bleed', 'three crimson blood drops'),
    ('stun', 'a circle of small yellow stars spinning'),
    ('freeze', 'a pale blue ice crystal snowflake'),
    ('curse', 'a purple cursed eye inside a dark sigil'),
    ('blind', 'a grey eye crossed by a dark bandage'),
    ('fear', 'a pale ghostly skull with wide hollow eyes'),
    ('taunt', 'a red angry shout mark, a jagged speech burst'),
    ('relic', 'a glowing golden ancient amulet with a violet gem'),
    ('evade', 'white swift wind swoosh lines, a dodge streak'),
    ('resist', 'a teal round shield with a small rune'),
    ('charge-break', 'a cracked orange energy orb shattering'),
    ('heal', 'a soft green cross with sparkles'),
    ('power-up', 'a gold upward arrow over a sword'),
    ('guard', 'a sturdy steel kite shield'),
]

STYLE_REFS = [
    os.path.join(ROOT, 'public', 'assets', 'items', 'book.png'),
    os.path.join(ROOT, 'public', 'assets', 'relics', 'attack.png'),
]

PROMPT = (
    "A sprite sheet of 16 small game status icons arranged in a strict 4 x 4 grid of equal square cells, "
    "on a perfectly flat solid magenta (#FF00FF) background everywhere, no grid lines, no borders, no text, no labels. "
    "Each icon is centered in its cell, fills about 70% of the cell, and does not touch other cells. "
    "Style: match the reference images exactly — dark high-fantasy pixel art, crisp pixels at one consistent pixel scale "
    "(each icon reads like a 32 x 32 pixel sprite), 1-pixel dark outline, controlled saturation, soft inner highlights, "
    "no anti-aliased blur, no drop shadow onto the background. Original designs, not from any existing game. "
    "Cells from top-left, row by row: " + '; '.join(f'{i + 1}. {desc}' for i, (_, desc) in enumerate(ICONS)) + '.'
)


def _png_bytes(image) -> bytes:
    import io
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return buf.getvalue()


def generate() -> None:
    from PIL import Image
    key = os.environ.get('OPENAI_API_KEY')
    if not key:
        sys.exit('OPENAI_API_KEY 가 없다')
    boundary = uuid.uuid4().hex
    parts = []

    def field(name: str, value: str) -> None:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())

    field('model', MODEL)
    field('prompt', PROMPT)
    field('size', '1024x1024')
    field('quality', 'high')
    field('n', '1')
    for path in STYLE_REFS:
        ref = Image.open(path).convert('RGBA')
        canvas = Image.new('RGB', (512, 512), (255, 0, 255))
        big = ref.resize((ref.width * 3, ref.height * 3), Image.NEAREST)
        canvas.paste(big, ((512 - big.width) // 2, (512 - big.height) // 2), big)
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="image[]"; filename="{os.path.basename(path)}"\r\n'
            f'Content-Type: image/png\r\n\r\n'.encode() + _png_bytes(canvas) + b'\r\n'
        )
    parts.append(f'--{boundary}--\r\n'.encode())
    request = urllib.request.Request(
        'https://api.openai.com/v1/images/edits',
        data=b''.join(parts),
        headers={'Authorization': 'Bearer ' + key, 'Content-Type': f'multipart/form-data; boundary={boundary}'},
    )
    try:
        body = json.load(urllib.request.urlopen(request, timeout=600))
    except urllib.error.HTTPError as error:
        sys.exit(f'HTTP {error.code} {error.read()[:800].decode(errors="replace")}')
    os.makedirs(os.path.dirname(SOURCE), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
        tmp.write(base64.b64decode(body['data'][0]['b64_json']))
        tmp.flush()
        subprocess.run(['cwebp', '-quiet', '-lossless', '-z', '9', tmp.name, '-o', SOURCE], check=True)
    print('ok', SOURCE, body.get('usage'))


def _is_key(pixel) -> bool:
    r, g, b = pixel[:3]
    return r > 170 and b > 170 and g < 110 and abs(r - b) < 90


def build() -> None:
    from PIL import Image
    sheet = Image.open(SOURCE).convert('RGBA')
    if sheet.size != (1024, 1024):
        sys.exit(f'원본 크기 {sheet.size} — 1024 x 1024 여야 한다')
    cell = sheet.width // GRID
    os.makedirs(OUT_DIR, exist_ok=True)
    for index, (icon_id, _) in enumerate(ICONS):
        x, y = (index % GRID) * cell, (index // GRID) * cell
        tile = sheet.crop((x, y, x + cell, y + cell))
        pixels = tile.load()
        for py in range(tile.height):
            for px in range(tile.width):
                if _is_key(pixels[px, py]):
                    pixels[px, py] = (0, 0, 0, 0)
        box = tile.getbbox()
        if not box:
            sys.exit(f'{icon_id}: 빈 칸')
        tile = tile.crop(box)
        side = max(tile.width, tile.height)
        square = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        square.paste(tile, ((side - tile.width) // 2, (side - tile.height) // 2))
        # 원본은 한 픽셀이 여러 화소로 그려진 픽셀 그림이다 — 박스 축소 뒤 알파를 끊어 가장자리를 각지게 둔다.
        small = square.resize((ICON_SIZE, ICON_SIZE), Image.BOX)
        alpha = small.getchannel('A').point(lambda a: 255 if a >= 128 else 0)
        small.putalpha(alpha)
        out = os.path.join(OUT_DIR, f'{icon_id}.png')
        small.save(out, optimize=True)
        print(icon_id, os.path.getsize(out))


if __name__ == '__main__':
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command == 'generate':
        generate()
    elif command == 'build':
        build()
    else:
        sys.exit(__doc__)

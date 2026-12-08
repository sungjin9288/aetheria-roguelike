#!/usr/bin/env python3
"""노드 지도 바이옴 배경 8종 — 원본 생성(generate)과 게임용 변환(build).

    python3 scripts/node_map_biomes.py generate [biome ...]   # OPENAI_API_KEY 필요, 원본 PNG를 덮어쓴다
    python3 scripts/node_map_biomes.py build                   # 원본 → public/assets/node-map/*.webp

원본: scripts/art_sources/node-map-biomes/<biome>.webp (1024 x 1536, 무손실 — 생성된 PNG와 픽셀이 같다)
게임용: public/assets/node-map/<biome>.webp (768 x 1152, cwebp)
바이옴 목록은 src/systems/fieldBiome.ts 의 FIELD_BIOMES 와 같다.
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
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_DIR = os.path.join(ROOT, 'scripts', 'art_sources', 'node-map-biomes')
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'node-map')
BIOMES = ['forest', 'water', 'ember', 'frost', 'sky', 'arcane', 'abyss', 'ruin']
MODEL = os.environ.get('IMG_MODEL', 'gpt-image-2')
SIZE = '1024x1536'
RUNTIME_WIDTH, RUNTIME_HEIGHT = 768, 1152
WEBP_QUALITY = '82'

# 승인된 비교 시트(docs/design/overhaul-2026-12/biome-backgrounds-sheet.webp)의 칸 — 구도 참고로 넘긴다.
SHEET = os.path.join(ROOT, 'docs', 'design', 'overhaul-2026-12', 'biome-backgrounds-sheet.webp')
SHEET_CELL_X = [12, 344, 676, 1008]
SHEET_CELL_Y = [38, 553]
SHEET_CELL_SIZE = (320, 478)
STYLE_REFS = [
    os.path.join(ROOT, 'public', 'assets', 'intro', 'aetheria-starting-village.webp'),
    os.path.join(ROOT, 'docs', 'design', 'overhaul-2026-12', 'concept-a.webp'),
]

COMMON = (
    "Seen from a high three-quarter bird's-eye view, like a storybook region map. NO roads, NO trails, NO paths, "
    "NO footpaths drawn anywhere: the middle 70% of the image is open, gently varied walkable ground (soft grass, moss, "
    "sand, rock or snow patches) so that a game can draw its own winding trail and round waypoint markers on top. "
    "Push landmarks and dense scenery to the left and right edges and the top. Bottom edge is a soft entry area. "
    "Top center has open space where a gate will be drawn. Soft mist at the edges and corners. Keep the central "
    "ground calm and slightly darker than the edges so bright markers stay readable on top of it. "
    "Style: match the reference images exactly — dark high-fantasy chibi pixel art, crisp pixels at one consistent "
    "pixel scale, moody moonlit palette with warm lantern accents, controlled saturation. The last reference image is "
    "the approved low-resolution layout for this exact region: keep its composition, landmarks and colors, and redraw "
    "it at full detail. No characters, no monsters, no UI, no text, no frame, no icons. Original design, not based on "
    "any existing game. Full-bleed portrait game map backdrop."
)

PROMPTS = {
    'forest': "A night forest region: tall dark pines and oaks at the edges, a small stream, a mossy ruined shrine at one edge, fireflies, a crescent moon.",
    'water': "A moonlit lakeside and coastal region: shallow lagoons and reeds at the edges, a sunken stone pier, sea cliffs, glowing blue water lilies.",
    'ember': "A volcanic ember region: black basalt ridges at the edges, glowing lava fissures and pools at the far edges only, ash drifting, warm orange glow against dark night.",
    'frost': "A frozen tundra region: snow-covered pines and ice crags at the edges, frozen pond, aurora faintly in the dark sky, cold blue palette with warm lantern accents.",
    'sky': "A floating sky-island region: grassy islands with cliffs falling into clouds at the edges, broken floating stones, storm clouds and distant lightning, wind-swept.",
    'arcane': "An arcane crystal region: purple crystal clusters and floating rune stones at the edges, ancient magic tower ruins at one edge, faint glowing runes in the ground, violet and teal glow.",
    'abyss': "An abyssal shadow region: twisted dead trees and jagged obsidian at the edges, a crimson moon, faint red cracks in dark ground, ominous purple-black fog.",
    'ruin': "An ancient ruins region: crumbled stone walls, broken columns and statues at the edges, overgrown flagstone ground patches, sandstone and grey stone, moonlight.",
}


def _png_bytes(image: 'Image.Image') -> bytes:
    import io
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return buf.getvalue()


def _references(biome: str) -> list[tuple[str, bytes]]:
    from PIL import Image
    refs = [(os.path.basename(path) + '.png', _png_bytes(Image.open(path).convert('RGB'))) for path in STYLE_REFS]
    index = BIOMES.index(biome)
    x, y = SHEET_CELL_X[index % 4], SHEET_CELL_Y[index // 4]
    w, h = SHEET_CELL_SIZE
    cell = Image.open(SHEET).convert('RGB').crop((x, y, x + w, y + h)).resize((w * 2, h * 2), Image.NEAREST)
    refs.append((f'layout-{biome}.png', _png_bytes(cell)))
    return refs


def generate(biome: str) -> None:
    key = os.environ.get('OPENAI_API_KEY')
    if not key:
        sys.exit('OPENAI_API_KEY 가 없다')
    boundary = uuid.uuid4().hex
    parts = []

    def field(name: str, value: str) -> None:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())

    field('model', MODEL)
    field('prompt', PROMPTS[biome] + '\n' + COMMON)
    field('size', SIZE)
    field('quality', 'high')
    field('n', '1')
    for name, data in _references(biome):
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="image[]"; filename="{name}"\r\n'
            f'Content-Type: image/png\r\n\r\n'.encode() + data + b'\r\n'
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
        sys.exit(f'{biome}: HTTP {error.code} {error.read()[:800].decode(errors="replace")}')
    os.makedirs(SOURCE_DIR, exist_ok=True)
    out = os.path.join(SOURCE_DIR, f'{biome}.webp')
    with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
        tmp.write(base64.b64decode(body['data'][0]['b64_json']))
        tmp.flush()
        subprocess.run(['cwebp', '-quiet', '-lossless', '-z', '9', tmp.name, '-o', out], check=True)
    print('ok', out, body.get('usage'))


def build() -> None:
    from PIL import Image
    os.makedirs(OUT_DIR, exist_ok=True)
    for biome in BIOMES:
        source = os.path.join(SOURCE_DIR, f'{biome}.webp')
        image = Image.open(source).convert('RGB')
        if image.size != (1024, 1536):
            sys.exit(f'{biome}: 원본 크기 {image.size} — 1024 x 1536 이어야 한다')
        image = image.resize((RUNTIME_WIDTH, RUNTIME_HEIGHT), Image.LANCZOS)
        out = os.path.join(OUT_DIR, f'{biome}.webp')
        with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
            image.save(tmp.name)
            subprocess.run(['cwebp', '-quiet', '-q', WEBP_QUALITY, '-m', '6', '-sharp_yuv', tmp.name, '-o', out], check=True)
        print(biome, os.path.getsize(out))


if __name__ == '__main__':
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command == 'generate':
        for name in sys.argv[2:] or BIOMES:
            if name not in PROMPTS:
                sys.exit(f'모르는 바이옴: {name}')
            generate(name)
    elif command == 'build':
        build()
    else:
        sys.exit(__doc__)

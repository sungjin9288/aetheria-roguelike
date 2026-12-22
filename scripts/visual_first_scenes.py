"""지역 큰 그림 · 이야기 장면 삽화 — 원본 생성(generate)과 게임용 변환(build). 2026-12 글 흔적 걷어내기 V4.

    python3 scripts/visual_first_scenes.py list                       # 만들 그림 목록(지역 · 이야기 단계)
    python3 scripts/visual_first_scenes.py generate [key ...] [-j N]  # OPENAI_API_KEY 필요, 없는 원본만 만든다(--force면 덮어쓴다)
    python3 scripts/visual_first_scenes.py build                      # 원본 → public/assets/scenes/<kind>/<slug>.webp
    python3 scripts/visual_first_scenes.py build-towns                # 안전지대 원본을 세로로 잘라 public/assets/scenes/town/<slug>.webp

key는 `region:<지역 이름>` 또는 `story:<체인 id>:<단계>`다. 목록은 게임 데이터(DB.MAPS · EVENT_CHAINS)에서 읽는다 —
scripts/visual_first_scenes_manifest.mjs 가 만든 JSON을 쓴다(데이터를 손으로 옮기지 않는다).
원본: scripts/art_sources/scenes/<kind>/<slug>.webp (1536 x 1024, 손실 q90 — 79장 무손실은 232MB라 저장소에 두지 않는다)
게임용: public/assets/scenes/<kind>/<slug>.webp (640 x 427, cwebp) — 토스 번들 예산(80MB) 안에 92장이 들어가게 작게 둔다.
"""
import base64
import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_DIR = os.path.join(ROOT, 'scripts', 'art_sources', 'scenes')
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'scenes')
MODEL = os.environ.get('IMG_MODEL', 'gpt-image-2')
SIZE = '1536x1024'
RUNTIME_WIDTH, RUNTIME_HEIGHT = 640, 427
WEBP_QUALITY = '74'

STYLE_REFS = [
    os.path.join(ROOT, 'public', 'assets', 'intro', 'aetheria-starting-village.webp'),
    os.path.join(ROOT, 'docs', 'design', 'overhaul-2026-12', 'concept-a.webp'),
]

COMMON = (
    "Style: match the first two reference images exactly — dark high-fantasy chibi pixel art, crisp pixels at one consistent "
    "pixel scale, moody moonlit palette with warm lantern or magic accents, controlled saturation, rich environmental detail. "
    "The last reference image is the existing small icon of this place: keep its landmarks, colors and mood, and redraw it as "
    "a wide cinematic establishing shot. Landscape composition, horizon in the upper third. Fill the whole frame with the "
    "scene edge to edge — the bottom edge may be slightly darker ground, but never an empty black band or blank area. No UI, no text, no letters, no frame, no border, no watermark. "
    "Original design, not based on any existing game."
)


def _load_manifest() -> list[dict]:
    out = subprocess.run(
        ['node', '--import', 'tsx', os.path.join(ROOT, 'scripts', 'visual_first_scenes_manifest.mjs')],
        cwd=ROOT, check=True, capture_output=True, text=True,
    ).stdout
    return json.loads(out)


def _png_bytes(image) -> bytes:
    import io
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return buf.getvalue()


def _source_path(entry: dict) -> str:
    return os.path.join(SOURCE_DIR, entry['kind'], f"{entry['slug']}.webp")


def _prompt(entry: dict) -> str:
    if entry['kind'] == 'region':
        scene = f"A place called '{entry['name']}'. {entry['desc']} {entry['lore']}".strip()
        subject = "An establishing landscape view of this place, no characters in the foreground."
    else:
        scene = f"A story scene titled '{entry['title']}' at '{entry['loc']}'. {entry['desc']}".strip()
        subject = ("A single dramatic story moment in this place. Small figures are allowed but faces stay tiny; "
                   "show the key object or event from the description clearly in the middle of the image.")
    return f"{subject}\nScene (Korean game text): {scene}\n{COMMON}"


def generate(entry: dict, force: bool) -> str:
    from PIL import Image
    out = _source_path(entry)
    if os.path.exists(out) and not force:
        return f"skip {entry['key']}"
    key = os.environ.get('OPENAI_API_KEY')
    if not key:
        sys.exit('OPENAI_API_KEY 가 없다')
    boundary = uuid.uuid4().hex
    parts = []

    def field(name: str, value: str) -> None:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())

    field('model', MODEL)
    field('prompt', _prompt(entry))
    field('size', SIZE)
    field('quality', 'high')
    field('n', '1')
    refs = [(os.path.basename(path) + '.png', _png_bytes(Image.open(path).convert('RGB'))) for path in STYLE_REFS]
    icon = os.path.join(ROOT, 'public', entry['iconSrc'].lstrip('/'))
    if os.path.exists(icon):
        small = Image.open(icon).convert('RGBA')
        canvas = Image.new('RGB', (512, 512), (16, 18, 28))
        big = small.resize((small.width * max(1, 512 // max(small.size)), small.height * max(1, 512 // max(small.size))), Image.NEAREST)
        canvas.paste(big, ((512 - big.width) // 2, (512 - big.height) // 2), big)
        refs.append(('place-icon.png', _png_bytes(canvas)))
    for name, data in refs:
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
    for attempt in range(3):
        try:
            body = json.load(urllib.request.urlopen(request, timeout=600))
            break
        except urllib.error.HTTPError as error:
            message = error.read()[:400].decode(errors='replace')
            if attempt == 2 or error.code < 500 and error.code != 429:
                return f"FAIL {entry['key']}: HTTP {error.code} {message}"
        except (urllib.error.URLError, TimeoutError) as error:
            if attempt == 2:
                return f"FAIL {entry['key']}: {error}"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
        tmp.write(base64.b64decode(body['data'][0]['b64_json']))
        tmp.flush()
        subprocess.run(['cwebp', '-quiet', '-q', '90', '-m', '6', tmp.name, '-o', out], check=True)
    return f"ok {entry['key']}"


def build(entries: list[dict]) -> None:
    from PIL import Image
    total = 0
    for entry in entries:
        source = _source_path(entry)
        if not os.path.exists(source):
            sys.exit(f"원본 없음: {entry['key']} ({source})")
        image = Image.open(source).convert('RGB')
        if image.size != (1536, 1024):
            sys.exit(f"{entry['key']}: 원본 크기 {image.size} — 1536 x 1024 여야 한다")
        image = image.resize((RUNTIME_WIDTH, RUNTIME_HEIGHT), Image.LANCZOS)
        out = os.path.join(OUT_DIR, entry['kind'], f"{entry['slug']}.webp")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
            image.save(tmp.name)
            subprocess.run(['cwebp', '-quiet', '-q', WEBP_QUALITY, '-m', '6', '-sharp_yuv', tmp.name, '-o', out], check=True)
        total += os.path.getsize(out)
    print(f'{len(entries)}장 · {total / 1024 / 1024:.2f} MiB')


# 마을 무대의 세로 전경 — 지역 원본(1536 x 1024)에서 폭 900을 잘라 쓴다(새로 만들지 않는다). 값은 자르기 시작하는 x다.
TOWN_CROP_WIDTH = 900
TOWN_CROPS = {
    'start-village': 530,
    'traveler-rest': 150,
    'desert-oasis': 330,
    'northern-fortress': 370,
    'void-island': 310,
    'golden-kingdom': 400,
}


def build_towns() -> None:
    from PIL import Image
    total = 0
    for slug, left in TOWN_CROPS.items():
        image = Image.open(os.path.join(SOURCE_DIR, 'region', f'{slug}.webp')).convert('RGB')
        image = image.crop((left, 0, left + TOWN_CROP_WIDTH, image.height))
        out = os.path.join(OUT_DIR, 'town', f'{slug}.webp')
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
            image.save(tmp.name)
            subprocess.run(['cwebp', '-quiet', '-q', WEBP_QUALITY, '-m', '6', '-sharp_yuv', tmp.name, '-o', out], check=True)
        total += os.path.getsize(out)
    print(f'마을 전경 {len(TOWN_CROPS)}장 · {total / 1024 / 1024:.2f} MiB')


if __name__ == '__main__':
    args = sys.argv[1:]
    command = args.pop(0) if args else ''
    force = '--force' in args
    jobs = 4
    if '-j' in args:
        jobs = int(args[args.index('-j') + 1])
        del args[args.index('-j'):args.index('-j') + 2]
    args = [arg for arg in args if arg != '--force']
    manifest = _load_manifest()
    if command == 'list':
        for entry in manifest:
            print(entry['key'], '→', entry['kind'] + '/' + entry['slug'])
        print(len(manifest))
    elif command == 'generate':
        chosen = [entry for entry in manifest if not args or entry['key'] in args]
        if args and len(chosen) != len(args):
            sys.exit('모르는 key: ' + ', '.join(set(args) - {entry['key'] for entry in chosen}))
        with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
            for line in pool.map(lambda entry: generate(entry, force), chosen):
                print(line, flush=True)
    elif command == 'build':
        build(manifest)
        build_towns()
    elif command == 'build-towns':
        build_towns()
    else:
        sys.exit(__doc__)

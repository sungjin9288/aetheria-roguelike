"""주인공 · 몬스터 동작 시트 원본 생성 (2026-12-25, docs/design/overhaul-2026-12/STEP_WALK_ENCOUNTER_PLAN.md §8).

    python3 scripts/character_sprites.py walk <class-slug ...|all> --budget-usd N      # 걷기: 아래 · 옆 · 위 × 4걸음
    python3 scripts/character_sprites.py battle <class-slug ...|all> --budget-usd N    # 전투: 대기 · 나섬 · 들기 · 베기 · 피격 · 기술
    python3 scripts/character_sprites.py monster <monster-key ...|all> --budget-usd N  # 몬스터: 대기 · 공격 · 피격
    python3 scripts/character_sprites.py <kind> all --dry-run                          # 만들 목록과 예상 비용만(호출 없음)

유료다(OPENAI_API_KEY). --budget-usd는 이 폴더에서 지금까지 쓴 돈(<원본>.json의 attempts 합)까지 센 누적 상한이고, 넘길 호출은 보내지 않는다.
이미 있는 원본은 건너뛴다(--force면 다시 만든다, --note로 고칠 점을 덧붙인다). --quality high|medium, -j N, --out DIR.
배경은 자홍색이고, 지금 그림에 자홍 · 분홍이 있는 그림은 초록색이다(몸이 배경과 함께 지워지지 않게, `_background`).
화풍은 전사 시트에 맞추고(--style-sheet, 기본 = 같은 폴더의 전사 시트), 전투 시트는 그 직업의 걷기 시트에 맞춘다(걷기를 먼저 만든다 —
전사 전투 시트에 맞추면 갑옷 · 칼이 다른 직업에 옮겨 온다). 원본은 한 색 배경의 시트이고 자르기 · 격자 맞추기는 build가 한다.
저장: <원본>.webp(q90, 저장소) + <원본>.png(받은 그대로, git 제외 — 280장이면 약 400MB다).
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, 'public')
DEFAULT_OUT = os.path.join(ROOT, 'scripts', 'art_sources', 'sprites')
MODEL = os.environ.get('IMG_MODEL', 'gpt-image-2')
SIZE = '1536x1024'
REF_PX = 768
ATTEMPTS = 4
RETRY_SECONDS = 15
WEBP_QUALITY = '90'
# 100만 토큰당 USD — https://developers.openai.com/api/docs/pricing (2026-12-25 확인)
USD_PER_M = {'output': 30.0, 'image_in': 8.0, 'text_in': 5.0}
# 배경색 — 지금 그림에서 자홍색에 이 거리 안인 화소가 이 비율을 넘으면 초록 배경으로 만든다
BACKGROUNDS = {'magenta': (255, 0, 255), 'green': (0, 255, 0)}
NEAR_KEY = 150
NEAR_KEY_RATIO = 0.0005
# 답을 받기 전에 잡아 두는 한 장 값(실측 $0.187) — 끊긴 호출은 청구됐을 수 있어 이 값으로 센다
RESERVE_USD = 0.20

STYLE = (
    "Art style: hand-placed 16-bit era fantasy RPG sprite, true pixel art on ONE uniform pixel grid (each art pixel is a crisp "
    "5x5 block of image pixels), a clean one-art-pixel dark outline around the silhouette, 3 to 4 flat shades per material, light "
    "from the upper left, controlled saturation, readable at small size. No anti-aliasing, no blur, no gradients, no glow halos. "
    "Background: one perfectly flat solid {background} everywhere, including gaps between limbs; no floor, no cast shadow, no "
    "scenery, no grid lines, no text, no numbers, no border. Keep wide empty background gaps between the sprites; nothing touches "
    "another sprite or the image edge. Original design."
)
HERO = (
    "The attached first image is the character: keep exactly this person — hair, face, outfit, colors, emblem and weapon. "
    "Chibi proportions, about three heads tall. "
)
# 직업마다 든 무기 — 화풍 참고로 붙인 전사 시트의 칼이 다른 직업에 옮겨 온다(대마법사가 베기에서 칼을 들었다)
_BOW = 'In battle pose 3 the bow is drawn with an arrow on the string; in pose 4 the arrow has just been loosed to the right. '
WEAPONS = {
    'adventurer': 'a short straight sword in one hand and a round wooden shield on the other arm',
    'archmage': 'one tall golden staff topped with a ringed blue crystal',
    'assassin': 'two long thin daggers, one in each hand',
    'berserker': 'one huge two-handed double-bladed dark red battle axe',
    'chronomancer': 'one slim golden sword whose guard is a small clock dial',
    'cleric': 'one tall staff topped with a golden sunburst and a blue gem',
    'dragon-knight': 'one long two-handed molten-orange dragon spear with a jagged blade',
    'grand-mage': 'one tall golden staff topped with a star-ringed crystal',
    'hunt-lord': 'one large ornate golden thorn bow',
    'knight': 'a straight steel sword in one hand and a large blue kite shield on the other arm',
    'mage': 'one wooden staff topped with orange and blue crystals',
    'paladin': 'a golden war hammer in one hand and a large white and gold shield on the other arm',
    'ranger': 'one wooden longbow, with a quiver of arrows on the back',
    'rogue': 'two short curved daggers, one in each hand',
    'shadow-lord': 'one long dark crimson sword',
    'shaman': 'one crooked staff with a hanging golden bell and paper talismans',
    'warlock': 'one twisted black staff with a green gem in one hand and an open spell book in the other',
    'warrior': 'one broad heavy steel greatsword',
}
BOW_CLASSES = ('hunt-lord', 'ranger')


def _hero(key: str) -> str:
    return (
        f"{HERO}The weapon is {WEAPONS[key]} — the same weapon in every sprite, never replaced by or joined with another weapon; "
        f"{_BOW if key in BOW_CLASSES else ''}Draw only the person and the weapon: leave out floating orbs, magic circles, spirits, "
        "shadow doubles and flames that hover near the body in the first image. "
    )


PROMPTS = {
    'walk': (
        "A walk-cycle sprite sheet of ONE game character for a top-down RPG map, 12 full-body sprites in a strict grid of 4 columns "
        "and 3 rows, every sprite the same size, same head height within its row.\n"
        "Row 1: walking toward the viewer (front view, face visible). Row 2: walking to the LEFT (pure side profile, face looks to the left edge of the image). "
        "Row 3: walking away from the viewer (back view, only the back of the head, back and cape visible, no face).\n"
        "Columns are the four walk frames: column 1 = left leg clearly stepping forward and right leg back, right arm swings forward; "
        "column 2 = legs together passing, body one pixel higher; column 3 = the mirrored step, right leg forward and left leg back, left arm "
        "forward; column 4 = legs together passing again. The leg positions must be clearly different between column 1 and column 3; feet lift "
        "and bend at the knee. The weapon is carried at rest: sheathed at the hip or strapped on the back, never raised. The cape sways "
        "slightly with each step.\n"
    ),
    'battle': (
        "A battle sprite sheet of ONE game character for a side-view RPG fight, 6 full-body sprites in a strict grid of 3 columns and 2 rows, "
        "all the same scale, all facing RIGHT toward an enemy (three-quarter side view, face looks right).\n"
        "Row 1: (1) ready stance, knees slightly bent, weapon held in front pointing right; (2) dashing forward to the right, body leaning, "
        "legs wide apart in a run; (3) wind-up, weapon pulled back over the shoulder, weight on the back foot.\n"
        "Row 2: (4) the strike, weapon swung fully forward to the right, front knee bent, a short solid-color slash arc attached to the weapon; "
        "(5) getting hit, body thrown back to the left, head tilted back, eyes shut, still on their feet; (6) channeling a skill, "
        "free hand raised, small solid pixel sparks near the hand.\n"
    ),
    'monster': (
        "A battle sprite sheet of ONE game monster for a side-view RPG fight, exactly 3 full-body sprites side by side in one row, all the same "
        "scale, all facing LEFT toward the hero (side or three-quarter view, the face and eyes look to the left edge of the image).\n"
        "(1) left sprite: menacing ready stance, weight settled, feet flat on one ground line; (2) middle sprite: attacking toward the left — "
        "lunging, biting, clawing or swinging with its own natural weapon, silhouette clearly different from the first; (3) right sprite: getting "
        "hit, recoiling to the right, head thrown back, eyes shut or flickering, still standing.\n"
        "The attached first image is the current picture of this monster: keep its species, colors, equipment and recognisable features, but redraw it "
        "from scratch with a stronger, cleaner silhouette and more character. The last attached image is the hero it fights: match that sprite's pixel "
        "size, outline and shading exactly so both look like they come from the same game.\n"
    ),
}


def _background(path: str) -> str:
    from PIL import Image
    image = Image.open(path).convert('RGBA')
    colors = [(count, color) for count, color in image.getcolors(image.width * image.height) if color[3] > 127]
    near = {name: sum(count for count, color in colors if math.dist(color[:3], key) < NEAR_KEY) for name, key in BACKGROUNDS.items()}
    risky = near['magenta'] > sum(count for count, _ in colors) * NEAR_KEY_RATIO
    return 'green' if risky and near['green'] < near['magenta'] else 'magenta'


def _reference(path: str, background: str) -> bytes:
    from PIL import Image
    image = Image.open(path).convert('RGBA')
    step = max(1, REF_PX // max(image.size))
    image = image.resize((image.width * step, image.height * step), Image.NEAREST)
    canvas = Image.new('RGB', (max(REF_PX, image.width), max(REF_PX, image.height)), BACKGROUNDS[background])
    canvas.paste(image, ((canvas.width - image.width) // 2, (canvas.height - image.height) // 2), image)
    buf = io.BytesIO()
    canvas.save(buf, format='PNG')
    return buf.getvalue()


def _png(path: str) -> bytes:
    from PIL import Image
    buf = io.BytesIO()
    Image.open(path).convert('RGB').save(buf, format='PNG')
    return buf.getvalue()


def _current_art(kind: str, key: str) -> str:
    return os.path.join(PUBLIC, 'assets', *(('monsters', 'catalog') if kind == 'monster' else ('avatars', 'canonical')), f'{key}.png')


def _sheet(base: str) -> str | None:
    return next((path for path in (f'{base}.png', f'{base}.webp') if os.path.exists(path)), None)


def _monster_name(key: str) -> str:
    with open(os.path.join(ROOT, 'src', 'data', 'monsterArtManifest.json'), encoding='utf-8') as handle:
        entries = json.load(handle)['entries']
    return next((name for name, entry in entries.items() if entry['key'] == key), key)


def _job(kind: str, key: str, background: str, args: argparse.Namespace) -> tuple[str, list[bytes]]:
    subject = f'Monster name (Korean): {_monster_name(key)}' if kind == 'monster' else _hero(key)
    color = 'magenta #FF00FF' if background == 'magenta' else 'pure green #00FF00 (NOT the magenta of the attached sheet; no green on the sprite outline)'
    prompt = f'{PROMPTS[kind]}{subject}\n{STYLE.format(background=color)}'
    own_walk = _sheet(os.path.join(args.out, 'walk', key)) if kind == 'battle' else None
    refs = [_reference(_current_art(kind, key), background), _png(own_walk or args.style_sheet)]
    if own_walk:
        prompt += (
            " The last attached image is the walk sheet of this same person: match its face, outfit, colors, pixel size, outline and shading "
            "exactly in all six sprites, but use the 3 by 2 battle layout and the larger battle poses described above."
        )
    elif kind != 'monster':
        prompt += (
            " The last attached image is another sheet of the same game showing a different person: match its pixel size, outline, "
            "proportions and shading exactly, but copy none of its outfit or weapon."
        )
    if args.note:
        prompt += f"\nIMPORTANT for this sheet: {args.note}"
    return prompt, refs


def _multipart(fields: dict[str, str], images: list[bytes]) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    for index, data in enumerate(images):
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="image[]"; filename="ref{index}.png"\r\n'
            f'Content-Type: image/png\r\n\r\n'.encode() + data + b'\r\n'
        )
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), boundary


class Fatal(RuntimeError):
    """더 보내면 안 되는 실패(잔액 · 키 · 권한) — 남은 일을 모두 멈춘다."""


class Uncertain(RuntimeError):
    """답을 못 받은 호출 — 청구됐을 수 있다."""


def usage_usd(usage: dict | None) -> float:
    if not usage:
        return RESERVE_USD
    detail = usage.get('input_tokens_details') or {}
    image_in = detail.get('image_tokens', 0)
    text_in = detail.get('text_tokens', usage.get('input_tokens', 0) - image_in)
    return (usage['output_tokens'] * USD_PER_M['output'] + image_in * USD_PER_M['image_in'] + text_in * USD_PER_M['text_in']) / 1e6


def _attempts(path: str) -> list[dict]:
    if not os.path.exists(path):
        return []
    with open(path, encoding='utf-8') as handle:
        record = json.load(handle)
    return record.get('attempts') or [{key: record.get(key) for key in ('model', 'quality', 'size', 'usage')}]


def _record(out: str, quality: str, background: str, usage: dict | None) -> None:
    path = f'{out}.json'
    attempts = [*_attempts(path), {'model': MODEL, 'quality': quality, 'size': SIZE, 'background': background, 'usage': usage}]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump({'attempts': attempts}, handle)


def spent_usd(root: str) -> float:
    paths = [os.path.join(folder, name) for folder, _, names in os.walk(root) for name in names if name.endswith('.json')]
    return sum(usage_usd(attempt['usage']) for path in paths for attempt in _attempts(path))


class Budget:
    """누적 상한 — 보내기 전에 한 장 값을 잡고, 답이 오면 실제 값으로 바꾼다."""

    def __init__(self, limit: float, spent: float) -> None:
        self.limit, self.spent, self.held, self.stop = limit, spent, 0.0, ''
        self._lock = threading.Lock()

    def reserve(self) -> bool:
        with self._lock:
            if self.stop or self.spent + self.held + RESERVE_USD > self.limit:
                return False
            self.held += RESERVE_USD
            return True

    def settle(self, usd: float) -> None:
        with self._lock:
            self.held -= RESERVE_USD
            self.spent += usd

    def halt(self, reason: str) -> None:
        with self._lock:
            self.stop = self.stop or reason


FATAL_MARKS = ('insufficient_quota', 'billing', 'invalid_api_key', 'model_not_found')


def _request(prompt: str, images: list[bytes], quality: str) -> dict:
    key = os.environ['OPENAI_API_KEY']
    data, boundary = _multipart({'model': MODEL, 'prompt': prompt, 'size': SIZE, 'quality': quality, 'n': '1'}, images)
    request = urllib.request.Request(
        'https://api.openai.com/v1/images/edits', data=data,
        headers={'Authorization': 'Bearer ' + key, 'Content-Type': f'multipart/form-data; boundary={boundary}'},
    )
    for attempt in range(ATTEMPTS):
        try:
            return json.load(urllib.request.urlopen(request, timeout=600))
        except urllib.error.HTTPError as error:
            message = f'HTTP {error.code} ' + error.read()[:400].decode(errors='replace')
            if error.code in (401, 403) or any(mark in message for mark in FATAL_MARKS):
                raise Fatal(message) from error
            if attempt == ATTEMPTS - 1 or (error.code < 500 and error.code != 429):
                raise RuntimeError(message) from error
            time.sleep(float(error.headers.get('Retry-After') or RETRY_SECONDS * 2 ** attempt))
        except (OSError, ValueError) as error:
            raise Uncertain(str(error)) from error
    raise RuntimeError('unreachable')


def _encode(out: str) -> None:
    subprocess.run(['cwebp', '-quiet', '-q', WEBP_QUALITY, '-sharp_yuv', f'{out}.png', '-o', f'{out}.webp'], check=True)


def _save(out: str, png: bytes) -> None:
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(f'{out}.png', 'wb') as handle:
        handle.write(png)
    _encode(out)


def generate(kind: str, key: str, args: argparse.Namespace, budget: Budget) -> str:
    out = os.path.join(args.out, kind, key)
    if not budget.reserve():
        return f"STOP {kind}/{key}: {budget.stop or '비용 상한'}"
    usd = 0.0
    background = 'magenta'
    try:
        background = _background(_current_art(kind, key))
        prompt, refs = _job(kind, key, background, args)
        body = _request(prompt, refs, args.quality)
        usd = usage_usd(body.get('usage'))
        _record(out, args.quality, background, body.get('usage'))
        _save(out, base64.b64decode(body['data'][0]['b64_json']))
        return f'ok {kind}/{key} ${usd:.3f} {background}'
    except Uncertain as error:
        usd = RESERVE_USD
        _record(out, args.quality, background, None)
        return f'FAIL {kind}/{key}: 답 없음(청구됐을 수 있다) {error}'
    except Fatal as error:
        budget.halt(str(error))
        return f'FATAL {kind}/{key}: {error}'
    except (RuntimeError, OSError, LookupError, ValueError, subprocess.CalledProcessError) as error:
        return f'FAIL {kind}/{key}: {type(error).__name__} {error}'
    finally:
        budget.settle(usd)


def _all_keys(kind: str) -> list[str]:
    return sorted(name[:-4] for name in os.listdir(os.path.dirname(_current_art(kind, ''))) if name.endswith('.png'))


def _style_sheet(kind: str) -> str | None:
    return _sheet(os.path.join(DEFAULT_OUT, 'walk' if kind == 'walk' else 'battle', 'warrior'))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('kind', choices=sorted(PROMPTS))
    parser.add_argument('keys', nargs='+')
    parser.add_argument('--budget-usd', type=float, help='이 폴더의 누적 비용 상한(USD)')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--quality', default='high', choices=['low', 'medium', 'high'])
    parser.add_argument('--style-sheet', help='화풍을 맞출 시트')
    parser.add_argument('--note', default='', help='이번에만 덧붙일 지시(다시 만들 때)')
    parser.add_argument('--out', default=DEFAULT_OUT)
    parser.add_argument('--force', action='store_true')
    parser.add_argument('-j', type=int, default=4)
    args = parser.parse_args()
    args.style_sheet = args.style_sheet or _style_sheet(args.kind)
    known = _all_keys(args.kind)
    keys = known if args.keys == ['all'] else args.keys
    unknown = [key for key in keys if key not in known]
    if unknown:
        sys.exit(f'모르는 이름: {unknown}')
    base = {key: os.path.join(args.out, args.kind, key) for key in keys}
    todo = [key for key in keys if args.force or not any(os.path.exists(base[key] + ext) for ext in ('.webp', '.png'))]
    spent = spent_usd(args.out)
    print(f'{args.kind}: 만들 것 {len(todo)}장(있는 것 {len(keys) - len(todo)}) · 예상 최대 ${len(todo) * RESERVE_USD:.2f} · 지금까지 ${spent:.2f}', flush=True)
    if args.dry_run:
        print('초록 배경:', ' '.join(key for key in todo if _background(_current_art(args.kind, key)) == 'green') or '없음')
        return
    for key in keys:  # 받은 PNG가 있으면 다시 사지 않고 WebP만 만든다
        if os.path.exists(base[key] + '.png') and not os.path.exists(base[key] + '.webp'):
            _encode(base[key])
    if not todo:
        return
    if args.budget_usd is None:
        sys.exit('유료 호출이다 — --budget-usd로 누적 상한을 정한다')
    if not args.style_sheet:
        sys.exit('화풍을 맞출 시트가 없다 — --style-sheet')
    if not os.environ.get('OPENAI_API_KEY'):
        sys.exit('OPENAI_API_KEY 가 없다')
    budget = Budget(args.budget_usd, spent)
    with ThreadPoolExecutor(args.j) as pool:
        lines = []
        for line in pool.map(lambda key: generate(args.kind, key, args, budget), todo):
            print(line, flush=True)
            lines.append(line)
    failed = [line for line in lines if not line.startswith('ok ')]
    print(f'끝: {len(lines) - len(failed)}장 · 실패 {len(failed)} · 누적 ${budget.spent:.2f} / ${budget.limit:.2f}')
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()

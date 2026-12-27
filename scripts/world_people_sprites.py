"""걷는 마을의 사람 · 지도 위 사건의 배우 원본 생성 (2026-12-27, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §7).

    python3 scripts/world_people_sprites.py all --dry-run            # 만들 목록 · 예상 비용 · 지시문(호출 없음)
    python3 scripts/world_people_sprites.py <이름 ...|all> --budget-usd N

유료다(OPENAI_API_KEY). 마을 사람은 정면으로 서 있기만 하므로 한 장에 여러 명을 그린다 — 한 장 값은 그림 수와 무관하다. 마을 여섯은 9명씩
(순서 = `src/data/townMaps.ts`의 SPOT_KINDS), 사건 배우는 사람 12 · 물건 12다. 호출 · 비용 기록 · 누적 상한은 `character_sprites.py`의 것을 쓴다.
저장: scripts/art_sources/world-people/<이름>.webp(저장소) + .png(git 제외) + .json(비용). 있는 원본은 건너뛴다(--force · --note로 다시).
"""
from __future__ import annotations

import argparse
import base64
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import character_sprites as sprites

OUT = os.path.join(sprites.ROOT, 'scripts', 'art_sources', 'world-people')
STYLE_SHEET = os.path.join(sprites.DEFAULT_OUT, 'walk', 'warrior')
BACKGROUND = 'magenta'

# 자리마다 하는 일과 든 물건 — 어느 마을에서나 그 일이 읽히게 한다. 나이는 그 사람의 말투(TOWN_TALK)를 따른다
ROLES = (
    'innkeeper: a warm-faced adult in an apron, holding a folded blanket and a small lantern',
    'notice-board keeper: a stout older person with a thick ledger under one arm and a quill',
    'general-store merchant: a cheerful young adult with a bulging shoulder bag and a coin pouch',
    'training master: a scarred veteran, arms crossed, a wooden practice sword at the hip',
    'blacksmith: a broad-shouldered adult in a scorched leather apron, a hammer resting on the shoulder',
    'keeper of the memory stone: a quiet slender adult in a plain hooded robe, holding a small teal-glowing stone shard',
    'gem cutter: a neat adult with a loupe on the forehead, holding a small tray with one cut crystal',
    'hourglass keeper: a very old person with a long beard or a long braid, holding a small brass hourglass',
    'gate watcher: an old guard in worn plate over a cloak, leaning on a plain spear held upright close to the body',
)

# 마을마다의 옷감 · 색 · 사람들
TOWNS = {
    'town-start': 'a quiet green forest village: linen, wool and brown leather, muted green and cream, one straw hat',
    'town-rest': 'a windy high mountain-pass shelter: thick knitted scarves, short capes, sky-blue and grey wool, sturdy boots',
    'town-oasis': 'a desert oasis: loose layered robes, head wraps and sashes, sand, terracotta and turquoise, tanned to dark skin',
    'town-fortress': 'a frozen northern fortress: heavy fur collars, padded coats and gloves, steel blue and dark grey, red cheeks',
    'town-isle': 'a small floating sky island: light flowing white and pale-gold clothes, feather trims, thin sandals',
    'town-kingdom': 'a rich ruined golden kingdom: worn formal coats and embroidered vests, faded gold, ivory and deep green',
}

ACTORS = (
    'a travelling merchant with a towering backpack hung with pots and rolled cloth, a wide hat',
    'a wounded peddler sitting on the ground, one hand on a bandaged side, a small spilled pack beside them',
    'a hooded stranger in a long travel cloak, face half hidden, pointing to one side',
    'a wandering mage with a patched pointed hat and a crooked staff',
    'a masked jester in a two-colored coat, holding up one large die',
    'a sly gambler with a flat cap, fanning three cards',
    'a very young fighter in oversized armor, chin up, short sword raised close to the body',
    'a fallen warrior on one knee, cracked breastplate, leaning on a chipped sword',
    'a collapsed knight without armor, in a torn undershirt, sitting with the head down',
    'a gatekeeper in ancient stone-grey rune armor, both hands on a grounded greatsword',
    'a shadow double: a solid near-black human figure with two pale eyes and faint teal edges',
    'a small forest spirit: a round leafy body with a tiny face and two twig arms',
)

OBJECTS = (
    'an old iron-bound treasure chest, closed',
    'a mossy stone statue of a praying figure on a low plinth',
    'a small dark stone altar with two burning candles and an offering bowl',
    'a standing stone slab covered in teal glowing runes',
    'a weathered gravestone with a rusted sword leaning on it',
    'a tall cracked clay jar with golden light in the cracks',
    'a broken wooden supply cart with one wheel off and two crates',
    'a worn leather backpack with a bedroll, half open',
    'a cluster of pale blue crystals growing from a rock',
    'a dormant brass clockwork automaton, sitting slumped, one eye lit',
    'an ether rift: a jagged vertical crack of solid teal and white light framed by floating stone shards that touch it',
    'an old round stone well with a wooden roof and a bucket',
)


def _numbered(items: tuple[str, ...]) -> str:
    return ' '.join(f'({index}) {item}.' for index, item in enumerate(items, 1))


PEOPLE_RULES = (
    'every one standing still in a calm idle pose, facing the viewer (front view, face visible), feet flat on the same line within its row, '
    'full body, chibi proportions about three heads tall, all adults the same height'
)


def _layout(count: int) -> tuple[int, int]:
    return (3, 3) if count == 9 else (4, 3)


def _prompt(key: str, note: str) -> str:
    items = {'actor-people': ACTORS, 'actor-objects': OBJECTS}.get(key, ROLES)
    cols, rows = _layout(len(items))
    grid = f'{len(items)} separate sprites in a strict grid of {cols} columns and {rows} rows, read left to right, top to bottom'
    if key == 'actor-objects':
        lead = f'A prop sprite sheet for a top-down RPG map: {grid}. Every prop is about as large as a person, seen from the front and slightly above, one solid connected shape'
    elif key == 'actor-people':
        lead = (
            f'A character sprite sheet of roadside encounters for a top-down RPG map: {grid}, {len(items)} DIFFERENT people, facing the viewer (front view), '
            'full body, chibi proportions about three heads tall, feet or seat on the same ground line within its row, anything they carry touches the body'
        )
    else:
        lead = (
            f'A townsfolk sprite sheet for a top-down RPG map: {grid}, {len(items)} DIFFERENT people of one town, {PEOPLE_RULES}. '
            f'The town is {TOWNS[key]}. Mix women and men and different ages, hair and skin; nobody looks like a hero or carries a raised weapon'
        )
    prompt = (
        f'{lead}.\n{_numbered(items)}\n{sprites.STYLE.format(background="magenta #FF00FF")} '
        'Use no magenta, pink or bright purple anywhere on the sprites. The attached image is a sheet of the same game showing its hero: match its '
        'pixel size, outline, proportions and shading exactly, but copy none of its person, outfit or weapon.'
    )
    return f'{prompt}\nIMPORTANT for this sheet: {note}' if note else prompt


KEYS = (*TOWNS, 'actor-people', 'actor-objects')


def generate(key: str, args: argparse.Namespace, budget: sprites.Budget) -> str:
    out = os.path.join(args.out, key)
    if not budget.reserve():
        return f"STOP {key}: {budget.stop or '비용 상한'}"
    usd = 0.0
    try:
        body = sprites._request(_prompt(key, args.note), [sprites._png(sprites._sheet(STYLE_SHEET))], args.quality)
        usd = sprites.usage_usd(body.get('usage'))
        sprites._record(out, args.quality, BACKGROUND, body.get('usage'))
        sprites._save(out, base64.b64decode(body['data'][0]['b64_json']))
        return f'ok {key} ${usd:.3f}'
    except sprites.Uncertain as error:
        usd = sprites.RESERVE_USD
        sprites._record(out, args.quality, BACKGROUND, None)
        return f'FAIL {key}: 답 없음(청구됐을 수 있다) {error}'
    except sprites.Fatal as error:
        budget.halt(str(error))
        return f'FATAL {key}: {error}'
    except (RuntimeError, OSError, LookupError, ValueError, subprocess.CalledProcessError) as error:
        return f'FAIL {key}: {type(error).__name__} {error}'
    finally:
        budget.settle(usd)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('keys', nargs='+', choices=[*KEYS, 'all'])
    parser.add_argument('--budget-usd', type=float, help='이 폴더의 누적 비용 상한(USD)')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--quality', default='high', choices=['low', 'medium', 'high'])
    parser.add_argument('--note', default='', help='이번에만 덧붙일 지시(다시 만들 때)')
    parser.add_argument('--out', default=OUT)
    parser.add_argument('--force', action='store_true')
    parser.add_argument('-j', type=int, default=2)
    args = parser.parse_args()
    keys = KEYS if 'all' in args.keys else tuple(dict.fromkeys(args.keys))
    todo = [key for key in keys if args.force or not sprites._sheet(os.path.join(args.out, key))]
    spent = sprites.spent_usd(args.out)
    print(f'만들 것 {len(todo)}장 · 예상 최대 ${len(todo) * sprites.RESERVE_USD:.2f} · 지금까지 ${spent:.2f}', flush=True)
    if args.dry_run:
        for key in todo:
            print(f'\n[{key}]\n{_prompt(key, args.note)}')
        return
    if not todo:
        return
    if args.budget_usd is None:
        sys.exit('유료 호출이다 — --budget-usd로 누적 상한을 정한다')
    if not os.environ.get('OPENAI_API_KEY'):
        sys.exit('OPENAI_API_KEY 가 없다')
    budget = sprites.Budget(args.budget_usd, spent)
    with ThreadPoolExecutor(args.j) as pool:
        lines = list(pool.map(lambda key: generate(key, args, budget), todo))
    print('\n'.join(lines))
    failed = [line for line in lines if not line.startswith('ok ')]
    print(f'끝: {len(lines) - len(failed)}장 · 실패 {len(failed)} · 누적 ${budget.spent:.2f} / ${budget.limit:.2f}')
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()

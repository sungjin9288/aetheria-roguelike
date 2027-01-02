import type { TownColorKey } from '../data/townPalette';
import { setPx, type FieldRoadSprite } from './fieldRoadSprites';

/** 마을 간판의 그림(2026-12) — 글자 그림 한 장이 간판 하나다. 지붕의 둥근 판 가운데에 찍는다. */

const LEGEND: Readonly<Record<string, TownColorKey>> = {
    k: 'outline', G: 'goldLight', g: 'gold', s: 'rockLight', S: 'rockGlint', d: 'rockDark', W: 'woodLight', w: 'wood', D: 'woodDark', b: 'blue2',
};

const ICONS = {
    moon: [
        '.....kkkk......',
        '...kkgggk......',
        '..kgggkk...k...',
        '..kggk....kGk..',
        '.kgggk...kGGGk.',
        '.kggk.....kGk..',
        '.kggk......k...',
        '.kggk..........',
        '.kgggk.........',
        '..kgggk....kk..',
        '..kggggkkkkgk..',
        '...kkgggggkk...',
        '.....kkkkk.....',
    ],
    hammer: [
        '..kkkkkkkkk....',
        '.ksSSSSSSsdk...',
        '.kssssssssdkk..',
        '.kssssssssdsdk.',
        '.kddddddddddkk.',
        '..kkkkWwkkkk...',
        '.....kWwk......',
        '.....kWwk......',
        '.....kWwk......',
        '.....kWwk......',
        '.....kWwk......',
        '.....kWDk......',
        '.....kkkk......',
    ],
    swords: [
        'kk...........kk',
        'kSk.........kSk',
        '.kSk.......kSk.',
        '..kSk.....kSk..',
        '...kSk...kSk...',
        '....kSk.kSk....',
        '.....kSkSk.....',
        '......kSk......',
        '.....kSkSk.....',
        '.kk.kSk.kSk.kk.',
        '.kgkSk...kSkgk.',
        '..kgk.....kgk..',
        '.kDkgk...kgkDk.',
        'kDk.kk...kk.kDk',
        'kk...........kk',
    ],
    pouch: [
        '.....kkkk......',
        '....kwWWwk.....',
        '.....kggk......',
        '....kWWWwk.....',
        '...kWWWWwwk....',
        '..kWWWGWWwwk...',
        '..kWWGGGWwwk...',
        '..kWWGgWWwwk...',
        '..kWWGGGWwwk...',
        '..kwWWGWwwwk...',
        '...kwwwwwwk....',
        '....kkkkkk.....',
    ],
} as const satisfies Record<string, readonly string[]>;

export type TownIconName = keyof typeof ICONS;

/** 간판 그림을 (cx, cy)가 가운데가 되게 찍는다 */
export const stampTownIcon = (s: FieldRoadSprite<TownColorKey>, name: TownIconName, cx: number, cy: number): void => {
    const rows = ICONS[name];
    const x0 = cx - Math.ceil(rows[0].length / 2);
    const y0 = cy - Math.ceil(rows.length / 2);
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch !== '.') setPx(s, x0 + x, y0 + y, LEGEND[ch]);
    }));
};

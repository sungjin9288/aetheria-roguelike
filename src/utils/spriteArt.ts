import characterSprites from '../data/characterSprites.json' with { type: 'json' };
import { SPRITE_SHEETS, SPRITE_STILLS, type SpriteSheetKind, type SpriteStillKind } from '../data/spriteSheets';

/**
 * 동작 시트 찾기(2026-12-25) — 정식 초상화 · 몬스터 카탈로그 그림의 파일 이름이 시트의 열쇠다. 시트가 없는 그림은 null이고 화면은 한 장짜리
 * 그림으로 그린다. 자리(몸 · 발)는 빌드가 기준 자세에서 잰 값이다.
 */
interface SpriteRow {
    body: number[];
    foot: number[];
}

export interface SpriteSheet {
    src: string;
    /** 한 칸의 크기 · 칸 수 · 발 자리 */
    cell: readonly [number, number];
    frames: number;
    anchor: readonly [number, number];
    body: { x: number; y: number; w: number; h: number };
    foot: [number, number];
}

const TABLE = characterSprites as unknown as Record<SpriteSheetKind, Record<string, SpriteRow | undefined>>;

const getKey = (artSrc: string): string => artSrc.slice(artSrc.lastIndexOf('/') + 1).replace(/\.\w+$/, '');

export const getSpriteSheet = (kind: SpriteSheetKind, artSrc: string | null | undefined): SpriteSheet | null => {
    const key = artSrc ? getKey(artSrc) : '';
    const row = TABLE[kind][key];
    if (!row) return null;
    const { cell, anchor, cols, rows } = SPRITE_SHEETS[kind];
    const [x, y, w, h] = row.body;
    return {
        src: `/assets/sprites/${kind}/${key}.png`, cell, anchor, frames: cols * rows, body: { x, y, w, h }, foot: [row.foot[0], row.foot[1]],
    };
};

/** 움직이지 않는 자리의 그림 — 시트에서 자른 한 장. 시트가 없는 그림은 받은 경로를 그대로 돌려준다. */
export const getStillSrc = (kind: SpriteStillKind, artSrc: string): string => {
    const key = getKey(artSrc);
    return TABLE[SPRITE_STILLS[kind].from][key] ? `/assets/sprites/still/${kind}/${key}.png` : artSrc;
};

/** 정지 그림 경로 전부 — 빌드 목록 검사가 읽는다. */
export const getStillSrcs = (): string[] => (Object.keys(SPRITE_STILLS) as SpriteStillKind[])
    .flatMap((kind) => Object.keys(TABLE[SPRITE_STILLS[kind].from]).map((key) => `/assets/sprites/still/${kind}/${key}.png`));

/** 시트 경로 전부 — 빌드 목록 검사가 읽는다. */
export const getSpriteSheetSrcs = (): string[] => (Object.keys(TABLE) as SpriteSheetKind[])
    .flatMap((kind) => Object.keys(TABLE[kind]).map((key) => `/assets/sprites/${kind}/${key}.png`));

import { getSpriteSheet, type SpriteSheet } from './spriteArt';
import combatStageArt from '../data/combatStageArt.json' with { type: 'json' };
import {
    STAGE_APPROACH_SCALE, STAGE_CELL_PX, STAGE_COMPACT_MAX_HEIGHT, STAGE_COMPANION_DROP_SCALE, STAGE_COMPANION_SIZE, STAGE_COMPANION_SPOTS, STAGE_ENEMY_SIZE, STAGE_ENEMY_SIZE_COMPACT, STAGE_ENEMY_SIZE_ROW, STAGE_FLOAT_LIFT,
    STAGE_FLOOR_RATIO, STAGE_FRIEND_DROP, STAGE_GAP, STAGE_HERO_ROWS, STAGE_LOW_MAX_HEIGHT, STAGE_REACH_OVERLAP, STAGE_ROW_ART_PX, STAGE_ROW_MAX_HEIGHT, STAGE_SCENE_STEP, STAGE_WIDE_MIN,
    type StageSizeLimit,
} from '../data/combatStage';
import { FLOATING_MONSTERS } from '../data/monsterFacing';
import type { EnemyRank } from './enemyRank';
import { getMonsterVisual } from './monsterVisuals';
import { planPixelGrid, type PixelBox, type PixelGridPlan } from './pixelGrid';

/**
 * 2026-12 전투 무대의 자리 — 무대 크기 · 화면 배율 · 두 사람의 그림에서 칸 크기 · 바닥선 · 설 자리를 정하는 순수 함수.
 * 그림의 자리표(`combatStageArt.json`)만 읽으므로 그림을 불러오기 전에 자리가 정해진다(불러온 뒤 움직이지 않는다).
 */
export type StageMode = 'tall' | 'compact' | 'row';

export interface StageArtSpec {
    /** 동작 시트면 가로로 놓인 칸 수(`art`는 한 칸의 크기) — 없으면 한 장짜리 그림이다 */
    frames?: number;
    src: string;
    /** 원본 그림의 크기 */
    art: { width: number; height: number };
    /** 원본에서 몸이 차지하는 자리 */
    body: PixelBox;
    /** 원본에서 발이 닿는 가로 범위 */
    foot: readonly [number, number];
    marks?: readonly string[];
    /** 뒤집어 그린다 — 무대에서 상대를 보게 */
    flip: boolean;
    floating: boolean;
    /** 사람인 상대(비무) — 적의 칸에 맞춰 늘리지 않고 주인공과 같은 배율로 그린다 */
    natural?: boolean;
}

/** 무대에 선 한 사람(단위 CSS px) */
export interface StageActorBox {
    /** 몸의 가운데 x · 몸 크기 */
    centerX: number;
    width: number;
    height: number;
    /** 바닥에서 뜬 높이 */
    lift: number;
    /** 발 그림자의 가운데(몸 가운데에서) · 너비 */
    shadowX: number;
    shadowWidth: number;
    plan: PixelGridPlan;
}

/** 땅 그림의 크기(칸)와 놓을 자리 — 다가가는 연출에서 작게 보일 때도 가장자리가 드러나지 않게 무대보다 크다. */
export interface StageSceneBox {
    width: number;
    above: number;
    below: number;
    /** 무대 가운데가 놓이는 칸 */
    center: number;
    /** 그림의 왼쪽 위(CSS px, 무대 기준) */
    left: number;
    top: number;
}

export interface CombatStageLayout {
    mode: StageMode;
    /** 한 칸의 CSS px — 기기 화소의 정수배 */
    cell: number;
    floorY: number;
    hero: StageActorBox | null;
    enemy: StageActorBox;
    /** 때리러 나가는 거리 */
    reach: number;
    /** 다가가는 연출의 중심(무대의 이 x · 바닥선으로 확대된다)과 시작할 때 옆으로 비켜 있는 거리 */
    focusX: number;
    shift: number;
    scene: StageSceneBox;
}

interface StageArtRow {
    body: number[];
    foot: number[];
    marks?: string[];
}
interface StageHeroRow extends StageArtRow {
    src: string;
    size: number[];
}

const MONSTER_ROWS = combatStageArt.monsters as Record<string, StageArtRow>;
const HERO_ROWS = combatStageArt.heroes as Record<string, StageHeroRow>;
const MONSTER_ART_PX = 160;
const NAME_BY_SRC: ReadonlyMap<string, string> = new Map(Object.keys(MONSTER_ROWS).flatMap((name) => {
    const src = getMonsterVisual(name)?.src;
    return src ? [[src, name] as const] : [];
}));
const FLOATING = new Set<string>(FLOATING_MONSTERS);

const toBox = ([x, y, w, h]: readonly number[]): PixelBox => ({ x, y, w, h });

/** 시트는 보는 쪽이 이미 맞춰져 있다(주인공은 오른쪽 · 적은 왼쪽, 시트 생성기의 `SHEET_FIXES`) — 뒤집지 않는다. */
const toSheetSpec = ({ src, cell, frames, body, foot }: SpriteSheet): StageArtSpec => ({
    src, frames, art: { width: cell[0], height: cell[1] }, body, foot, flip: false, floating: false,
});

/** 적의 그림 자리 — 종 이름으로 고른 그림(`getMonsterVisual`)의 자리표. 카탈로그 밖 이름이면 null(실루엣으로 그린다). */
export const getStageMonsterArt = (species: string): StageArtSpec | null => {
    const src = getMonsterVisual(species)?.src;
    const name = src ? NAME_BY_SRC.get(src) : undefined;
    if (!src || !name) return null;
    const sheet = getSpriteSheet('monster', src);
    if (sheet) return { ...toSheetSpec(sheet), floating: FLOATING.has(name) };
    const row = MONSTER_ROWS[name];
    return {
        src,
        art: { width: MONSTER_ART_PX, height: MONSTER_ART_PX },
        body: toBox(row.body),
        foot: [row.foot[0], row.foot[1]],
        marks: row.marks,
        // 시트가 없는 옛 그림은 보는 쪽을 모른다 — 모든 종이 시트를 갖는 것은 계약이 지킨다(`sprite-sheet-contract`).
        flip: false,
        floating: FLOATING.has(name),
    };
};

/** 주인공의 전투용 그림 — 정식 초상화 경로로 찾는다. 시트를 불러오지 못했으면(`useSheet` 거짓) 한 장짜리, 모르는 그림이면 그 그림을 통째로 주인공 키에 맞춘다. */
export const getStageHeroArt = (portraitSrc: string, useSheet = true): StageArtSpec => {
    const sheet = useSheet ? getSpriteSheet('battle', portraitSrc) : null;
    if (sheet) return toSheetSpec(sheet);
    const row = HERO_ROWS[portraitSrc];
    if (!row) {
        const size = STAGE_HERO_ROWS;
        return { src: portraitSrc, art: { width: size, height: size }, body: { x: 0, y: 0, w: size, h: size }, foot: [size * 0.25, size * 0.75], flip: true, floating: false };
    }
    return {
        src: row.src,
        art: { width: row.size[0], height: row.size[1] },
        body: toBox(row.body),
        foot: [row.foot[0], row.foot[1]],
        // 정식 초상화는 모두 왼쪽을 본다 — 무대 왼쪽에서 오른쪽의 적을 보게 뒤집는다(길 지도와 같은 규칙).
        flip: true,
        floating: false,
    };
};

/** 전투용 주인공 그림 경로 전부 — 빌드 목록 검사가 읽는다. */
export const getStageHeroArtSrcs = (): string[] => Object.values(HERO_ROWS).map((row) => row.src);

const FALLBACK_MONSTER: StageArtSpec = {
    src: '', art: { width: MONSTER_ART_PX, height: MONSTER_ART_PX }, body: { x: 8, y: 8, w: 144, h: 144 }, foot: [40, 120], flip: false, floating: false,
};

/** 한 칸의 CSS px — 바라는 크기를 넘지 않는 기기 화소의 정수배(배율 3 화면의 1.5px은 4/3px). */
export const getStageCellPx = (target: number, dpr: number): number => {
    const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    return Math.max(1, Math.floor(target * ratio + 1e-6)) / ratio;
};

const getMode = (height: number): StageMode => {
    if (height <= STAGE_ROW_MAX_HEIGHT) return 'row';
    return height <= STAGE_COMPACT_MAX_HEIGHT ? 'compact' : 'tall';
};

/** 이 무대에서 바라는 한 칸의 크기 */
const getTargetCell = (mode: StageMode, width: number, height: number): number => {
    if (mode === 'tall') {
        return width >= STAGE_WIDE_MIN.width && height >= STAGE_WIDE_MIN.height ? STAGE_CELL_PX.wide : STAGE_CELL_PX.normal;
    }
    return mode === 'compact' && height <= STAGE_LOW_MAX_HEIGHT ? STAGE_CELL_PX.low : STAGE_CELL_PX.compact;
};

const placeActor = (spec: StageArtSpec, scale: number, cell: number): StageActorBox => {
    const plan = planPixelGrid(spec.art, spec.body, scale);
    const width = plan.body.w * cell;
    const footCenter = ((spec.foot[0] + spec.foot[1]) / 2 - spec.body.x) / spec.body.w - 0.5;
    const footWidth = (spec.foot[1] - spec.foot[0]) / spec.body.w;
    return {
        centerX: 0,
        width,
        height: plan.body.h * cell,
        lift: spec.floating ? STAGE_FLOAT_LIFT * cell : 0,
        shadowX: spec.floating ? 0 : (spec.flip ? -footCenter : footCenter) * width,
        shadowWidth: Math.max(20 * cell, (spec.floating ? 0.55 : Math.min(0.92, footWidth + 0.14)) * width),
        plan,
    };
};

const fitScale = (body: PixelBox, limit: StageSizeLimit): number => Math.min(limit.height / body.h, limit.width / body.w);

const roundUp = (value: number): number => Math.ceil(value / STAGE_SCENE_STEP) * STAGE_SCENE_STEP;

/** 땅 그림의 자리 — 가장 멀리서 다가올 때(`STAGE_APPROACH_SCALE.heavy`) 화면에 드는 범위를 덮는다. */
const placeScene = (width: number, height: number, cell: number, floorY: number, focusX: number, shift: number): StageSceneBox => {
    const zoom = STAGE_APPROACH_SCALE.heavy;
    const middle = Math.round(width / 2 / cell) * cell;
    const seen = (screenX: number) => (screenX - shift - focusX) / zoom + focusX;
    const center = roundUp((middle - Math.min(0, seen(0))) / cell);
    const right = roundUp((Math.max(width, seen(width)) - middle) / cell);
    const above = roundUp(floorY / zoom / cell);
    return {
        width: center + right,
        above,
        below: roundUp((height - floorY) / zoom / cell),
        center,
        left: middle - center * cell,
        top: floorY - above * cell,
    };
};

export interface StageLayoutInput {
    width: number;
    height: number;
    dpr: number;
    rank: EnemyRank;
    hero: StageArtSpec | null;
    enemy: StageArtSpec | null;
}

export const getCombatStageLayout = ({ width, height, dpr, rank, hero, enemy }: StageLayoutInput): CombatStageLayout => {
    const mode = getMode(height);
    const cell = getStageCellPx(getTargetCell(mode, width, height), dpr);
    const floorY = Math.round((height * STAGE_FLOOR_RATIO[mode]) / cell) * cell;
    const enemySpec = enemy ?? FALLBACK_MONSTER;
    const limit = mode === 'row' ? STAGE_ENEMY_SIZE_ROW : (mode === 'compact' ? STAGE_ENEMY_SIZE_COMPACT : STAGE_ENEMY_SIZE)[rank];
    if (mode === 'row' || !hero) {
        const foe = placeActor(enemySpec, enemySpec.natural ? 1 : fitScale(enemySpec.body, limit), cell);
        const centerX = mode === 'row' ? 12 + STAGE_ROW_ART_PX / 2 : width / 2;
        return {
            mode, cell, floorY, hero: null, enemy: { ...foe, centerX }, reach: 0, focusX: centerX, shift: 0,
            scene: placeScene(width, height, cell, floorY, centerX, 0),
        };
    }
    const lead = placeActor(hero, 1, cell);
    // 긴 무기를 겨눈 주인공(드래곤 나이트의 창) 옆에서는 옆으로 긴 적이 남은 자리만큼 줄어든다 — 무대 밖으로 나가지 않게.
    const room = Math.floor(width / cell) - lead.plan.body.w - STAGE_GAP.min;
    const foe = placeActor(enemySpec, enemySpec.natural ? Math.min(1, room / enemySpec.body.w) : fitScale(enemySpec.body, { ...limit, width: Math.min(limit.width, room) }), cell);
    const spare = Math.max(0, width - lead.width - foe.width);
    const gap = Math.min(STAGE_GAP.max * cell, Math.max(STAGE_GAP.min * cell, spare * 0.34));
    const left = Math.max(0, (width - lead.width - gap - foe.width) / 2);
    const snap = (value: number) => Math.round(value / cell) * cell;
    const heroX = snap(left) + lead.width / 2;
    // 지도에서는 주인공이 화면 가운데에 있다 — 그 자리에서 시작해 제자리로 미끄러진다.
    const shift = width / 2 - heroX;
    return {
        mode,
        cell,
        floorY,
        hero: { ...lead, centerX: heroX },
        enemy: { ...foe, centerX: snap(left + lead.width + gap) + foe.width / 2 },
        reach: gap + STAGE_REACH_OVERLAP * cell,
        focusX: heroX,
        shift,
        scene: placeScene(width, height, cell, floorY, heroX, shift),
    };
};

/** 무대 밖(지도 위의 걸으며 베기)에 세울 한 사람 — 무대와 같은 격자로 옮기고, 칸 하나가 `cell` CSS px다. */
export const placeStageFigure = (spec: StageArtSpec | null, limit: StageSizeLimit, cell: number): StageActorBox => {
    const artSpec = spec ?? FALLBACK_MONSTER;
    return placeActor(artSpec, fitScale(artSpec.body, limit), cell);
};

/** 자란 길동무의 크기 — 바라는 크기를 그만큼 키운다 */
export const growSize = (limit: StageSizeLimit, scale: number): StageSizeLimit => ({ height: limit.height * scale, width: limit.width * scale });

/** 무리의 동료 한 명이 설 자리 — `floorY`는 그 동료의 발이 닿는 줄이고, 클수록 앞이다. */
export interface StageCompanionBox extends StageActorBox {
    floorY: number;
}

/**
 * 숲 조각의 무리 — 우두머리의 옆과 앞에 동료를 세운다. 우두머리 · 주인공의 자리(`getCombatStageLayout`)는 바꾸지 않고 그 위에 얹으며, 남은 수와
 * 상관없이 자리가 같다(쓰러져도 남은 동료가 옮겨 서지 않는다). 주인공의 몸과 무대 밖으로는 나가지 않는다.
 */
export const getStageCompanions = (layout: CombatStageLayout, spec: StageArtSpec | null, stageWidth: number): StageCompanionBox[] => {
    const { mode, cell, enemy, hero } = layout;
    const artSpec = spec ?? FALLBACK_MONSTER;
    const body = placeActor(artSpec, fitScale(artSpec.body, STAGE_COMPANION_SIZE[mode]), cell);
    const least = (hero ? hero.centerX + hero.width / 2 : 0) + body.width / 2;
    const most = (mode === 'row' ? 12 + STAGE_ROW_ART_PX : stageWidth - 2 * cell) - body.width / 2;
    const snap = (value: number) => Math.round(value / cell) * cell;
    return STAGE_COMPANION_SPOTS.map(({ dx, drop }) => ({
        ...body,
        centerX: snap(Math.min(most, Math.max(least, enemy.centerX + dx * enemy.width)) - body.width / 2) + body.width / 2,
        floorY: layout.floorY + Math.round(drop * STAGE_COMPANION_DROP_SCALE[mode]) * cell,
    }));
};

/** 주인공 뒤에 선 길동무의 자리 — 주인공 · 적의 자리는 바꾸지 않는다. 주인공이 없는 가장 낮은 무대에는 없다. */
export const getStageFriend = (layout: CombatStageLayout, spec: StageArtSpec | null, scale = 1): StageCompanionBox | null => {
    const { mode, cell, hero } = layout;
    if (!hero) return null;
    const artSpec = spec ?? FALLBACK_MONSTER;
    const body = placeActor(artSpec, fitScale(artSpec.body, growSize(STAGE_COMPANION_SIZE[mode], scale)), cell);
    const snap = (value: number) => Math.round(value / cell) * cell;
    const wanted = hero.centerX - hero.width / 2 - body.width * 0.2;
    return {
        ...body,
        centerX: snap(Math.max(2 * cell, wanted - body.width / 2)) + body.width / 2,
        floorY: layout.floorY + STAGE_FRIEND_DROP * cell,
    };
};

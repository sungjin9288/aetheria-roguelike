import { BALANCE } from '../data/constants';
import { createDomainRandom, deriveSeed, type RandomSource } from '../utils/seededRandom';
import { getFieldChestCountRange, getFieldMapBand, type FieldMapLevel } from './fieldMapGen';
import { getFieldTraitEffects } from './fieldTrait';
import type { FieldMapTrait } from '../types/fieldMap';
import type {
    FieldNode, FieldNodeColumn, FieldNodeKind, FieldNodeLayout, FieldNodePathTally, FieldNodeTargets,
} from '../types/fieldNodeMap';

/**
 * 2026-12 노드 지도 생성(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §1 · §2 · §5). 순수 함수 — 같은 입력이면 같은 지도다.
 * 게임 난수(`actionRng`)를 쓰지 않는다. 모양(층 · 노드 · 연결)과 종류 배정은 서로 다른 도메인 난수라서 지도 성격은 종류만 바꾼다.
 * 종류를 배정한 뒤 입구 → 꼭대기의 모든 경로를 세어 경로 제약을 검사하고, 어기면 다시 배정한다. 상한을 넘으면 고정 비상 지도다.
 *
 * 경로 제약(설계 §2):
 *  1. 상자 최대 경로의 상자 수 = 목표 상자 수(층 수가 모자라면 층을 늘린다 — `getFieldNodeRows`)
 *  2 · 3. 모든 경로의 조우 수가 [E, E + Δ] 안 — 상자를 다 여는 길도 E번은 싸운다
 *  4. 노드가 둘 이상인 층은 종류가 섞이고, 모든 경로가 같은 (상자, 조우) 묶음이 아니다
 *  5. 1층에는 상자가 없다
 *  6. 상자 최대 경로의 조우 수는 E + `FIELD_NODE_CHEST_PATH_EXTRA_ENCOUNTERS` 이하 — 상자를 다 여는 길이 싸움까지 많은 길이 되지 않는다
 */

const COLUMNS: readonly FieldNodeColumn[] = [0, 1, 2];
const TWO_WIDE: readonly (readonly FieldNodeColumn[])[] = [[0, 1], [1, 2], [0, 2]];
const CENTER: FieldNodeColumn = 1;
const MAX_LINKS = 2;
const LAYOUT_CACHE_LIMIT = 8;

const pickBandValue = (table: readonly number[], band: number): number => table[Math.min(band, table.length - 1)];

/** 구간의 기본 층 수 */
export const getFieldNodeBandRows = (level: FieldMapLevel): number => (
    pickBandValue(BALANCE.FIELD_NODE_ROWS_BY_BAND, getFieldMapBand(level))
);

/**
 * 성격을 반영한 경로 목표. 상자 수는 지금 격자 지도와 같은 규칙(`getFieldChestCountRange` + 0 ~ 1개)을 지도 씨앗으로 정하고,
 * 성격은 상자 수 차이와 조우 문턱 배율(E ÷ 배율)로 옮긴다 — `plain`은 성격이 없는 지도와 같은 목표다.
 */
export const getFieldNodeTargets = (loc: string, seed: number, level: FieldMapLevel, trait: FieldMapTrait = 'plain'): FieldNodeTargets => {
    const band = getFieldMapBand(level);
    const effects = getFieldTraitEffects(trait);
    const [chestMin, chestMax] = getFieldChestCountRange(level);
    const baseChests = chestMin + Math.floor(createDomainRandom(seed, loc, 'node-map', 'chest-count')() * (chestMax - chestMin + 1));
    const encounterMin = Math.max(1, Math.round(pickBandValue(BALANCE.FIELD_NODE_ENCOUNTER_MIN_BY_BAND, band) / effects.encounterSteps));
    const encounterSpread = pickBandValue(BALANCE.FIELD_NODE_ENCOUNTER_SPREAD_BY_BAND, band);
    return { chests: Math.max(1, baseChests + effects.chests), encounterMin, encounterSpread };
};

/**
 * 층 수 — 구간의 기본 층 수이되, 상자 최대 경로(1층 조우 + 상자 C + 조우 E − 1)가 들어가지 않으면 그만큼 늘린다.
 * 보통 지도는 언제나 기본 층 수이고(구간마다 C + E ≤ 기본 층 수), 상자 성격만 초반 구간에서 몇 층 길어진다 —
 * 자르면 상자 성격이 보통 지도보다 상자를 덜 준다(b0 3 대 3.5).
 */
export const getFieldNodeRows = (level: FieldMapLevel, targets: FieldNodeTargets): number => (
    Math.max(getFieldNodeBandRows(level), targets.chests + targets.encounterMin)
);

// --- 모양 -------------------------------------------------------------------------------------------------

interface ShapeRow {
    cols: FieldNodeColumn[];
}

const pickRowColumns = (rng: RandomSource): FieldNodeColumn[] => (
    rng() < BALANCE.FIELD_NODE_ROW_THREE_CHANCE ? [...COLUMNS] : [...TWO_WIDE[Math.floor(rng() * TWO_WIDE.length)]]
);

/**
 * 아래 층과 위 층을 잇는 연결 — 두 줄을 왼쪽부터 함께 훑는 병합이라 연결선이 교차하지 않고 모든 노드가 들고 나는 길을 갖는다.
 * 걸음마다 규칙(열 차이 1 이하 · 노드당 위로 2개 이하)에 맞는 수만 고른다. 맞는 수가 없으면 null(모양을 다시 만든다).
 */
const linkRows = (rng: RandomSource, lower: FieldNodeColumn[], upper: FieldNodeColumn[]): Array<[number, number]> | null => {
    if (Math.abs(lower[0] - upper[0]) > 1) return null;
    const links: Array<[number, number]> = [[0, 0]];
    let i = 0;
    let j = 0;
    let outFromI = 1;
    while (i < lower.length - 1 || j < upper.length - 1) {
        const fits = ([ni, nj]: [number, number]) => ni < lower.length && nj < upper.length
            && Math.abs(lower[ni] - upper[nj]) <= 1 && (ni !== i || outFromI < MAX_LINKS);
        const both: [number, number] = [i + 1, j + 1];
        const splits = ([[i + 1, j], [i, j + 1]] as Array<[number, number]>).filter(fits);
        const canBoth = fits(both);
        if (!canBoth && splits.length === 0) return null;
        const pick = canBoth && (splits.length === 0 || rng() < BALANCE.FIELD_NODE_LINK_BOTH_CHANCE)
            ? both
            : splits[Math.floor(rng() * splits.length)];
        outFromI = pick[0] === i ? outFromI + 1 : 1;
        [i, j] = pick;
        links.push([i, j]);
    }
    return links;
};

interface Shape {
    rows: ShapeRow[];
    links: Array<Array<[number, number]>>;
}

/** 모양 — 층을 아래부터 하나씩 뽑고 바로 아래 층과 잇는다. 그래서 층 수만 다른 두 모양은 아래층이 같다. */
const tryShape = (rng: RandomSource, rowCount: number): Shape | null => {
    const rows: ShapeRow[] = [{ cols: pickRowColumns(rng) }];
    const links: Array<Array<[number, number]>> = [];
    for (let row = 1; row < rowCount; row += 1) {
        rows.push({ cols: pickRowColumns(rng) });
        const linked = linkRows(rng, rows[row - 1].cols, rows[row].cols);
        if (!linked) return null;
        links.push(linked);
    }
    return { rows, links };
};

/**
 * 모양 후보 — 지도 씨앗만으로 정해진다(성격과 무관). 첫 후보가 기본 모양이고, 종류 배정이 그 모양에서 모두 실패할 때만
 * 다음 후보로 넘어간다(`FIELD_NODE_SHAPE_FALLBACKS`). 그래서 성격 카드는 대개 종류만 바꾸고, 드물게 모양까지 바뀐다.
 */
const buildShapes = (loc: string, seed: number, rowCount: number): Shape[] => {
    const shapes: Shape[] = [];
    for (let attempt = 0; attempt < BALANCE.FIELD_NODE_SHAPE_ATTEMPTS && shapes.length <= BALANCE.FIELD_NODE_SHAPE_FALLBACKS; attempt += 1) {
        const shape = tryShape(createDomainRandom(deriveSeed(seed, 'retry', attempt), loc, 'node-map', 'shape'), rowCount);
        if (shape) shapes.push(shape);
    }
    return shapes;
};

const straightShape = (rowCount: number): Shape => ({
    rows: Array.from({ length: rowCount }, () => ({ cols: [0, 2] as FieldNodeColumn[] })),
    links: Array.from({ length: rowCount - 1 }, () => [[0, 0], [1, 1]] as Array<[number, number]>),
});

/** 모양 + 종류 → 노드 목록. 입구는 1층 전부, 마지막 중간 층은 꼭대기 마당과 잇는다. */
const assembleNodes = (shape: Shape, kinds: FieldNodeKind[][]): FieldNode[] => {
    const rowIds: number[][] = [];
    let nextId = 1;
    for (const row of shape.rows) rowIds.push(row.cols.map(() => { nextId += 1; return nextId - 1; }));
    const summit = nextId;
    let chestId = 0;
    const nodes: FieldNode[] = [{ id: 0, row: 0, col: CENTER, kind: 'entrance', next: [...rowIds[0]] }];
    shape.rows.forEach((row, rowIndex) => {
        row.cols.forEach((col, colIndex) => {
            const kind = kinds[rowIndex][colIndex];
            const next = rowIndex === shape.rows.length - 1
                ? [summit]
                : shape.links[rowIndex].filter(([from]) => from === colIndex).map(([, to]) => rowIds[rowIndex + 1][to]);
            nodes.push({
                id: rowIds[rowIndex][colIndex], row: rowIndex + 1, col, kind, next,
                ...(kind === 'chest' ? { chestId: chestId++ } : {}),
            });
        });
    });
    nodes.push({ id: summit, row: shape.rows.length + 1, col: CENTER, kind: 'summit', next: [] });
    return nodes;
};

// --- 경로 세기 ----------------------------------------------------------------------------------------------

/** 입구 → 꼭대기 모든 경로의 (조우, 상자) 묶음 — 중복 없는 집합. 층이 12개 · 폭 3이라도 묶음은 수십 개다. */
export const tallyFieldNodePaths = (nodes: readonly FieldNode[]): FieldNodePathTally[] => {
    const tallies = new Map<number, Map<string, FieldNodePathTally>>();
    tallies.set(0, new Map([['0:0', { encounters: 0, chests: 0 }]]));
    for (const node of nodes) {
        const here = tallies.get(node.id);
        if (!here) continue;
        for (const nextId of node.next) {
            const target = nodes[nextId];
            const bucket = tallies.get(nextId) ?? new Map<string, FieldNodePathTally>();
            for (const tally of here.values()) {
                const encounters = tally.encounters + (target.kind === 'encounter' ? 1 : 0);
                const chests = tally.chests + (target.kind === 'chest' ? 1 : 0);
                bucket.set(`${encounters}:${chests}`, { encounters, chests });
            }
            tallies.set(nextId, bucket);
        }
    }
    return [...(tallies.get(nodes.length - 1)?.values() ?? [])];
};

/** 경로 묶음의 정수 부호 — 조우 × 32 + 상자(상자는 층 수 12 이하라 32를 넘지 않는다) */
const TALLY_ENCOUNTER = 32;
const kindTally = (kind: FieldNodeKind): number => {
    if (kind === 'encounter') return TALLY_ENCOUNTER;
    return kind === 'chest' ? 1 : 0;
};

/**
 * 경로 제약을 어긴 정도 — 0이면 §2 제약 1 ~ 5를 모두 지킨다(상자 최대 경로 = 목표는 고정한 상자 경로가 보장하고 여기서는 초과만 본다).
 * 국소 탐색이 걸음마다 부르므로 노드 목록을 만들지 않고 모양의 연결 위에서 정수 묶음으로 센다(`tallyFieldNodePaths`와 같은 값).
 */
const violationScore = (shape: Shape, kinds: readonly FieldNodeKind[][], targets: FieldNodeTargets): number => {
    let reach: Array<Set<number>> = kinds[0].map((kind) => new Set([kindTally(kind)]));
    for (let row = 0; row < shape.links.length; row += 1) {
        const next: Array<Set<number>> = kinds[row + 1].map(() => new Set<number>());
        for (const [from, to] of shape.links[row]) {
            const own = kindTally(kinds[row + 1][to]);
            for (const tally of reach[from]) next[to].add(tally + own);
        }
        reach = next;
    }
    const tallies = new Set<number>();
    for (const set of reach) for (const tally of set) tallies.add(tally);
    const encounterMax = targets.encounterMin + targets.encounterSpread;
    let score = tallies.size < 2 ? 1 : 0;
    const chestPathEncounterMax = targets.encounterMin + BALANCE.FIELD_NODE_CHEST_PATH_EXTRA_ENCOUNTERS;
    for (const tally of tallies) {
        const encounters = Math.floor(tally / TALLY_ENCOUNTER);
        const chests = tally % TALLY_ENCOUNTER;
        score += Math.max(0, targets.encounterMin - encounters) + Math.max(0, encounters - encounterMax)
            + Math.max(0, chests - targets.chests);
        if (chests === targets.chests) score += Math.max(0, encounters - chestPathEncounterMax);
    }
    for (const rowKinds of kinds) if (rowKinds.length > 1 && new Set(rowKinds).size < 2) score += 1;
    return score;
};

const satisfiesTargets = (nodes: readonly FieldNode[], targets: FieldNodeTargets): boolean => {
    const tallies = tallyFieldNodePaths(nodes);
    if (tallies.length < 2) return false;
    const encounterMax = targets.encounterMin + targets.encounterSpread;
    const chestPathEncounterMax = targets.encounterMin + BALANCE.FIELD_NODE_CHEST_PATH_EXTRA_ENCOUNTERS;
    return tallies.every((tally) => tally.encounters >= targets.encounterMin && tally.encounters <= encounterMax
        && (tally.chests !== targets.chests || tally.encounters <= chestPathEncounterMax))
        && Math.max(...tallies.map((tally) => tally.chests)) === targets.chests;
};

// --- 종류 배정 ----------------------------------------------------------------------------------------------

const pickKind = (rng: RandomSource, row: number, rowCount: number, targets: FieldNodeTargets): FieldNodeKind => {
    const encounterShare = (targets.encounterMin + targets.encounterSpread / 2) / rowCount;
    const chestShare = row === 0 ? 0 : targets.chests / (rowCount - 1);
    const roll = rng() * Math.max(1, encounterShare + chestShare);
    if (roll < encounterShare) return 'encounter';
    if (roll < encounterShare + chestShare) return 'chest';
    return 'path';
};

const shuffled = <T,>(rng: RandomSource, items: readonly T[]): T[] => {
    const out = [...items];
    for (let index = out.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(rng() * (index + 1));
        [out[index], out[swap]] = [out[swap], out[index]];
    }
    return out;
};

/** 상자 경로 — 입구에서 모양의 연결을 따라 무작위로 오른 층별 노드 자리(열 순서 번호) */
const pickChestRoute = (rng: RandomSource, shape: Shape): number[] => {
    const route = [Math.floor(rng() * shape.rows[0].cols.length)];
    for (let row = 0; row < shape.links.length; row += 1) {
        const options = shape.links[row].filter(([from]) => from === route[row]).map(([, to]) => to);
        route.push(options[Math.floor(rng() * options.length)]);
    }
    return route;
};

/**
 * 상자 경로 위 종류 — 1층은 조우(제약 5), 나머지 층에 상자 C개 · 조우 E − 1개 · 오솔길을 섞는다.
 * 그래서 이 경로가 상자 C개 · 조우 E번이고(제약 1 · 2), 층 수는 C + E 이상이라 언제나 들어간다.
 */
const routeKinds = (rng: RandomSource, rowCount: number, targets: FieldNodeTargets): FieldNodeKind[] => {
    const upper: FieldNodeKind[] = [
        ...Array<FieldNodeKind>(targets.chests).fill('chest'),
        ...Array<FieldNodeKind>(Math.max(0, targets.encounterMin - 1)).fill('encounter'),
    ];
    while (upper.length < rowCount - 1) upper.push('path');
    return ['encounter', ...shuffled(rng, upper)];
};

const OFF_ROUTE_KINDS: readonly FieldNodeKind[] = ['encounter', 'chest', 'path'];

/**
 * 종류 배정 — 상자 경로를 먼저 고정하고, 나머지 노드는 무작위로 시작해 위반 점수가 늘지 않는 한 자리씩 바꾸는 국소 탐색이다.
 * 바꿀 자리 · 종류는 같은 도메인 난수라 결과는 씨앗으로 결정된다. 점수가 0이 되지 않으면 null(다음 시도).
 */
const assignKinds = (rng: RandomSource, shape: Shape, targets: FieldNodeTargets): FieldNode[] | null => {
    const rowCount = shape.rows.length;
    const route = pickChestRoute(rng, shape);
    const onRoute = routeKinds(rng, rowCount, targets);
    const kinds = shape.rows.map((row, rowIndex) => row.cols.map((_, colIndex) => (
        colIndex === route[rowIndex] ? onRoute[rowIndex] : pickKind(rng, rowIndex, rowCount, targets)
    )));
    const free: Array<[number, number]> = [];
    kinds.forEach((rowKinds, rowIndex) => rowKinds.forEach((_, colIndex) => {
        if (colIndex !== route[rowIndex]) free.push([rowIndex, colIndex]);
    }));
    let score = violationScore(shape, kinds, targets);
    for (let step = 0; step < BALANCE.FIELD_NODE_REPAIR_STEPS && score > 0 && free.length > 0; step += 1) {
        const [rowIndex, colIndex] = free[Math.floor(rng() * free.length)];
        const options = OFF_ROUTE_KINDS.filter((kind) => kind !== kinds[rowIndex][colIndex] && !(rowIndex === 0 && kind === 'chest'));
        const previous = kinds[rowIndex][colIndex];
        kinds[rowIndex][colIndex] = options[Math.floor(rng() * options.length)];
        const candidateScore = violationScore(shape, kinds, targets);
        if (candidateScore <= score) score = candidateScore; else kinds[rowIndex][colIndex] = previous;
    }
    return score === 0 ? assembleNodes(shape, kinds) : null;
};

/**
 * 비상 종류 — 왼쪽 길: 조우 · 상자 × C · 조우 × (E − 1) · 오솔길, 오른쪽 길: 오솔길 · 조우 × E · 오솔길.
 * 모양이 곧은 두 줄일 때 경로 제약 1 · 2 · 3 · 5를 언제나 지킨다(층 수는 C + E 이상이라 들어간다).
 */
const emergencyKinds = (rowCount: number, targets: FieldNodeTargets): FieldNodeKind[][] => {
    const left: FieldNodeKind[] = ['encounter', ...Array<FieldNodeKind>(targets.chests).fill('chest'),
        ...Array<FieldNodeKind>(Math.max(0, targets.encounterMin - 1)).fill('encounter')];
    const right: FieldNodeKind[] = ['path', ...Array<FieldNodeKind>(targets.encounterMin).fill('encounter')];
    const at = (lane: FieldNodeKind[], row: number): FieldNodeKind => lane[row] ?? 'path';
    return Array.from({ length: rowCount }, (_, row) => [at(left, row), at(right, row)]);
};

const layoutCache = new Map<string, FieldNodeLayout>();

/** 노드 지도 하나 — 결과는 씨앗 · 성격으로 결정된다(캐시는 성능용). */
export const generateFieldNodeMap = (
    loc: string, seed: number, level: FieldMapLevel, exitsTo: readonly string[], trait: FieldMapTrait = 'plain',
): FieldNodeLayout => {
    const key = `${loc}|${seed}|${String(level)}|${exitsTo.join(',')}|${trait}`;
    const cached = layoutCache.get(key);
    if (cached) return cached;
    const targets = getFieldNodeTargets(loc, seed, level, trait);
    const rowCount = getFieldNodeRows(level, targets);
    let nodes: FieldNode[] | null = null;
    buildShapes(loc, seed, rowCount).some((shape, shapeIndex) => {
        for (let attempt = 0; attempt < BALANCE.FIELD_NODE_KIND_ATTEMPTS && !nodes; attempt += 1) {
            const rng = createDomainRandom(deriveSeed(seed, 'retry', shapeIndex, attempt), loc, 'node-map', 'kinds');
            const candidate = assignKinds(rng, shape, targets);
            if (candidate && satisfiesTargets(candidate, targets)) nodes = candidate;
        }
        return nodes !== null;
    });
    const emergency = !nodes;
    const finalNodes = nodes ?? assembleNodes(straightShape(rowCount), emergencyKinds(rowCount, targets));
    const layout: FieldNodeLayout = {
        loc, seed, band: getFieldMapBand(level), rows: rowCount, nodes: finalNodes,
        entrance: 0, summit: finalNodes.length - 1, exits: [...exitsTo], targets, emergency,
    };
    if (layoutCache.size >= LAYOUT_CACHE_LIMIT) layoutCache.delete(layoutCache.keys().next().value as string);
    layoutCache.set(key, layout);
    return layout;
};

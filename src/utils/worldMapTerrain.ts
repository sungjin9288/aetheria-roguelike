import { DB } from '../data/db';
import { getFieldRoadPalette, type FieldRoadColor, type FieldRoadColorKey, type FieldRoadPalette } from '../data/fieldRoadPalette';
import { WORLD_MAP_LANDMARKS, WORLD_MAP_PLACES } from '../data/worldMapLayout';
import { getFieldBiome, type FieldBiome } from '../systems/fieldBiome';
import { fbm, lattice } from './fieldRoadNoise';
import type { FieldRoadPixels } from './fieldRoadPaint';
import { bayer, type FieldRoadSprite } from './fieldRoadSprites';
import { LANDMARK_SIZE, WORLD_SCATTER, getWorldLandmarkSprite } from './worldMapLandmarks';
import { WORLD_MAP_HEIGHT_PX, WORLD_MAP_ROADS, getWorldMapPoint } from './worldMapView';

/**
 * 2026-12-28 세계 지도의 땅(GAME_OVERHAUL_PLAN §5 L5) — 지역 52곳이 바이옴 색의 땅으로 이어지고, 지역마다 표지 하나가 선다. 가 보지 않은 땅은 안개에 잠기되 색은 비친다.
 * 표시만이다: 어디로 갈 수 있는지 · 무엇을 밝혔는지는 지도 탭의 판정을 받아 칠한다. 난수를 쓰지 않는다(같은 폭 · 같은 상태 = 같은 그림).
 */
/** 한 칸의 CSS px */
export const WORLD_MAP_CELL = 2;
/** 지역의 점에서 표지 밑변까지(칸) */
const FOOT = 9;
const WARP = 16;
const EDGE_BLEND = 5;
const NEAR_ROWS = 80;
const FOG_KEEP = 0.56;
const FOG: FieldRoadColor = [16, 24, 38];
const FOG_WISP: FieldRoadColor = [58, 74, 100];
const GOLD: FieldRoadColor = [255, 214, 110];

interface Site { name: string; x: number; y: number; biome: FieldBiome }
type Mix = [number, number, number];

const mix = (a: FieldRoadColor, b: FieldRoadColor, t: number): Mix => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const getSites = (width: number): Site[] => Object.keys(WORLD_MAP_PLACES).flatMap((name) => {
    const at = getWorldMapPoint(name);
    return at ? [{ name, x: Math.round((at.x / 100) * width), y: Math.round(at.y / WORLD_MAP_CELL), biome: getFieldBiome(name, DB.MAPS[name]) }] : [];
});

interface Terrain extends FieldRoadPixels {
    sites: readonly Site[];
    /** 칸마다 가장 가까운 지역의 번호 — 안개가 읽는다 */
    owner: Uint8Array;
}

const GROUND: readonly FieldRoadColorKey[] = ['grassDark', 'grassB', 'grassA', 'grassA', 'grassLight'];
const groundKey = (x: number, y: number): FieldRoadColorKey => {
    const lit = fbm(x / 26, y / 26, 431) * 0.7 + fbm(x / 6, y / 6, 433) * 0.3 + (bayer(x, y) - 0.5) * 0.14;
    return GROUND[Math.max(0, Math.min(GROUND.length - 1, Math.floor((lit - 0.2) * 1.7 * GROUND.length)))]!;
};

/** 땅의 끝(왼쪽 · 오른쪽 · 위 · 아래)까지의 거리 — 음수면 바다 · 공허다 */
const coastDistance = (x: number, y: number, width: number, height: number): number => (
    Math.min(x, width - 1 - x, (height - 1 - y) * 0.5, y * 0.5) - 1 - fbm(x / 9, y / 9, 441) * 7
);

const put = (t: FieldRoadPixels, x: number, y: number, color: FieldRoadColor): void => {
    if (x < 0 || y < 0 || x >= t.width || y >= t.height) return;
    const i = (y * t.width + x) * 4;
    [t.data[i], t.data[i + 1], t.data[i + 2]] = color;
    t.data[i + 3] = 255;
};

/** 가장 가까운 지역과, 다른 바이옴의 가장 가까운 지역 — 두 땅의 경계를 디더로 섞는다. 칸마다 부르므로 배열을 만들지 않는다. */
const nearest = (sites: readonly Site[], x: number, y: number): { first: number; other: number; gap: number } => {
    const distance = (site: Site): number => (Math.abs(site.y - y) > NEAR_ROWS ? Infinity : Math.hypot((site.x - x) * 1.25, site.y - y));
    let [first, best] = [0, Infinity];
    for (let i = 0; i < sites.length; i += 1) { const d = distance(sites[i]!); if (d < best) { best = d; first = i; } }
    let [other, next] = [first, Infinity];
    for (let i = 0; i < sites.length; i += 1) {
        if (sites[i]!.biome === sites[first]!.biome) continue;
        const d = distance(sites[i]!);
        if (d < next) { next = d; other = i; }
    }
    return { first, other, gap: next - best };
};

const paintGround = (t: Terrain): void => {
    const sea = getFieldRoadPalette('forest');
    for (let y = 0; y < t.height; y += 1) {
        const depth = Math.max(0, 1 - y / (t.height * 0.55));
        for (let x = 0; x < t.width; x += 1) {
            const wx = x + (fbm(x / 13, y / 13, 401) - 0.5) * WARP;
            const wy = y + (fbm(x / 13, y / 13, 403) - 0.5) * WARP;
            const { first, other, gap } = nearest(t.sites, wx, wy);
            const seen = gap < EDGE_BLEND && bayer(x, y) * 0.5 > gap / (EDGE_BLEND * 2) ? other : first;
            t.owner[y * t.width + x] = first;
            const coast = coastDistance(x, y, t.width, t.height);
            if (coast < 0) {
                const wave = (x + y * 3 + Math.floor(fbm(x / 8, y / 8, 445) * 9)) % 17 === 0;
                put(t, x, y, mix(sea[wave ? 'waterShallow' : coast > -2 ? 'water' : 'waterDeep'], sea.void, 0.25 + depth * 0.65));
                continue;
            }
            const palette = getFieldRoadPalette(t.sites[seen]!.biome, true);
            put(t, x, y, coast < 1.2 ? palette.shore : palette[groundKey(x, y)]);
        }
    }
};

/**
 * 두 지역을 잇는 길의 점들(`from`에서 출발) — 살짝 굽는다. 땅의 길과 밝은 길이 같은 점을 쓴다.
 * 굽는 쪽은 방향을 따라 뒤집히므로 언제나 한 방향으로 계산한다 — 그대로 부르면 지금 자리가 길의 끝 쪽일 때 금빛이 땅의 길과 어긋난다.
 */
export const roadPoints = (from: Pick<Site, 'name' | 'x' | 'y'>, to: Pick<Site, 'name' | 'x' | 'y'>): (readonly [number, number])[] => {
    if (from.name > to.name) return roadPoints(to, from).reverse();
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
    const [nx, ny] = [-(to.y - from.y) / steps, (to.x - from.x) / steps];
    const bow = (lattice(from.x + to.x, from.y + to.y, 451) - 0.5) * Math.min(12, steps * 0.24);
    return Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const off = Math.sin(t * Math.PI) * bow + (fbm(i / 7, from.y + to.x, 453) - 0.5) * 3 * Math.min(1, Math.min(i, steps - i) / 6);
        return [Math.round(from.x + (to.x - from.x) * t + nx * off), Math.round(from.y + 5 + (to.y - from.y) * t + ny * off)] as const;
    });
};

const byName = (sites: readonly Site[]): Map<string, Site> => new Map(sites.map((site) => [site.name, site]));

const paintRoads = (t: Terrain, onRoad: Uint8Array): void => {
    const at = byName(t.sites);
    const lines = WORLD_MAP_ROADS.flatMap(({ from, to }) => { const [a, b] = [at.get(from), at.get(to)]; return a && b ? [roadPoints(a, b)] : []; });
    const brush = (reach: number, keyAt: (x: number, y: number) => FieldRoadColorKey) => lines.forEach((points) => points.forEach(([cx, cy]) => {
        for (let dy = -reach; dy <= reach; dy += 1) {
            for (let dx = -reach; dx <= reach; dx += 1) {
                const [x, y] = [cx + dx, cy + dy];
                if (Math.abs(dx) + Math.abs(dy) > reach || x < 0 || y < 0 || x >= t.width || y >= t.height) continue;
                put(t, x, y, getFieldRoadPalette(t.sites[t.owner[y * t.width + x]!]!.biome, true)[keyAt(x, y)]);
                onRoad[y * t.width + x] = 1;
            }
        }
    }));
    brush(2, () => 'dirtEdge');
    brush(1, (x, y) => (lattice(x, y, 455) < 0.28 ? 'dirtLight' : 'dirt'));
};

const stamp = (t: FieldRoadPixels, sprite: FieldRoadSprite, palette: FieldRoadPalette, cx: number, baseY: number): void => {
    const [x0, y0] = [cx - (sprite.w >> 1), baseY - sprite.h + 1];
    sprite.px.forEach((key, i) => { if (key) put(t, x0 + (i % sprite.w), y0 + Math.floor(i / sprite.w), palette[key]); });
};

const SCATTER_X = 9;
const SCATTER_Y = 8;

/** 흩어진 나무 · 바위 — 표지 · 이름 자리 · 길을 비운다 */
const listScatter = (t: Terrain, onRoad: Uint8Array): { x: number; y: number; site: Site; pick: 0 | 1 }[] => {
    const spots: { x: number; y: number; site: Site; pick: 0 | 1 }[] = [];
    for (let row = 1; row * SCATTER_Y < t.height; row += 1) {
        for (let col = 0; col * SCATTER_X < t.width; col += 1) {
            const x = Math.round((col + (row % 2) * 0.5 + 0.1 + lattice(col, row, 461) * 0.8) * SCATTER_X);
            const y = Math.round((row + 0.1 + lattice(col, row, 463) * 0.8) * SCATTER_Y);
            if (x >= t.width || y >= t.height || coastDistance(x, y, t.width, t.height) < 5 || fbm(x / 17, y / 17, 465) < 0.4) continue;
            if (t.sites.some((site) => Math.abs(site.x - x) < 19 && y > site.y - LANDMARK_SIZE + 4 && y < site.y + 30)) continue;
            let blocked = false;
            for (let dy = -6; dy <= 2 && !blocked; dy += 2) for (let dx = -5; dx <= 5; dx += 1) if (onRoad[(y + dy) * t.width + x + dx]) { blocked = true; break; }
            if (!blocked) spots.push({ x, y, site: t.sites[t.owner[y * t.width + x]!]!, pick: lattice(col, row, 467) < 0.68 ? 0 : 1 });
        }
    }
    return spots;
};

const terrains = new Map<number, Terrain>();

const getTerrain = (width: number): Terrain => {
    const cached = terrains.get(width);
    if (cached) return cached;
    const height = Math.round(WORLD_MAP_HEIGHT_PX / WORLD_MAP_CELL);
    const t: Terrain = { width, height, data: new Uint8ClampedArray(width * height * 4), sites: getSites(width), owner: new Uint8Array(width * height) };
    const onRoad = new Uint8Array(width * height);
    paintGround(t);
    paintRoads(t, onRoad);
    const pieces = [
        ...listScatter(t, onRoad).map(({ x, y, site, pick }) => ({ x, y, sprite: WORLD_SCATTER[site.biome][pick], palette: getFieldRoadPalette(site.biome, true) })),
        ...t.sites.map((site) => ({ x: site.x, y: site.y + FOOT, sprite: getWorldLandmarkSprite(WORLD_MAP_LANDMARKS[site.name] ?? 'ruins'), palette: getFieldRoadPalette(site.biome) })),
    ].sort((a, b) => a.y - b.y);
    pieces.forEach(({ x, y, sprite, palette }) => stamp(t, sprite, palette, x, y));
    // 창 크기를 바꾸는 동안 폭마다 쌓이지 않게 마지막 몇 장만 든다
    if (terrains.size > 3) terrains.clear();
    terrains.set(width, t);
    return t;
};

export interface WorldMapPaintInput {
    /** 칸 수(지도 폭 ÷ `WORLD_MAP_CELL`) */
    width: number;
    /** 밝혀진 지역 — 나머지는 안개에 잠긴다 */
    lit: ReadonlySet<string>;
    /** 지금 자리와, 걸어갈 수 있는 이웃 — 그 길만 금빛이다 */
    current: string | null;
    open: ReadonlySet<string>;
}

export const paintWorldMap = ({ width, lit, current, open }: WorldMapPaintInput): FieldRoadPixels => {
    const terrain = getTerrain(width);
    const out: FieldRoadPixels = { width: terrain.width, height: terrain.height, data: new Uint8ClampedArray(terrain.data) };
    const isLit = terrain.sites.map(({ name }) => lit.has(name));
    terrain.owner.forEach((owner, i) => {
        if (isLit[owner]) return;
        const [x, y] = [i % width, Math.floor(i / width)];
        const color: Mix = [out.data[i * 4]!, out.data[i * 4 + 1]!, out.data[i * 4 + 2]!];
        const wisp = fbm(x / 19, y / 8, 471) > 0.62 && bayer(x, y) < 0.4;
        put(out, x, y, mix(mix(color, FOG, 1 - FOG_KEEP), FOG_WISP, wisp ? 0.35 : 0));
    });
    const at = byName(terrain.sites);
    const from = current ? at.get(current) : undefined;
    if (from) open.forEach((name) => {
        const to = at.get(name);
        if (to) roadPoints(from, to).forEach(([x, y], i) => { if (i % 5 < 2 && i > 7) { put(out, x, y, GOLD); put(out, x + 1, y, GOLD); put(out, x, y + 1, GOLD); put(out, x + 1, y + 1, GOLD); } });
    });
    return out;
};

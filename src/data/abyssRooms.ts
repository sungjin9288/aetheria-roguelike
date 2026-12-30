import { MSG } from './messages';
import type { TownMap } from './townMaps';

/**
 * 혼돈의 심연의 방(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.9) — 심연에는 노드 지도가 없다. 층마다 계단이 있는 방 하나를 걸어 내려간다.
 * 격자의 글자와 걷기는 걷는 마을의 것이다(`data/townMaps.ts`): `=` 돌바닥만 걷고 `~`는 갈라진 틈, `D`는 아래로 내려가는 계단이다. 계단 바로 아래 칸이 계단 앞이다.
 * 배치만 있다 — 어느 층이 어느 방인지는 `systems/abyssRoom.ts`가 정하고, 무엇을 만나는지는 언제나 탐험이 정한다.
 */
const makeRoom = (entrance: TownMap['entrance'], exit: TownMap['exit'], rows: readonly string[]): TownMap => ({
    loc: '혼돈의 심연', biome: 'abyss', rows, entrance, exit, exitName: '내려가는 계단', exitRise: 2, spots: [], plaza: [], visitors: [],
});

/** 층마다 돌아가며 나오는 방 */
export const ABYSS_ROOMS: readonly TownMap[] = Object.freeze([
    makeRoom([4, 11], [4, 3], [
        '~~~~~~~~~',
        '~~pr.rp~~',
        '~p..D..p~',
        '~r.===.r~',
        '~.=====.~',
        '~~.===.~~',
        '~~~.=.~~~',
        '~~..=..~~',
        '~b.===.r~',
        '~.=====.~',
        '~p.===.p~',
        '~~r.=.r~~',
        '~~~~~~~~~',
    ]),
    makeRoom([3, 11], [3, 3], [
        '~~~~~~~~~',
        '~pr.r~~~~',
        '~..D..p~~',
        '~.===.r~~',
        '~.===..~~',
        '~~.=..~~~',
        '~r.====.~',
        '~~~~..=.~',
        '~~p.===.~',
        '~r.===..~',
        '~.===.b~~',
        '~~.=.r~~~',
        '~~~~~~~~~',
    ]),
    makeRoom([4, 11], [4, 3], [
        '~~~~~~~~~',
        '~~r...r~~',
        '~p..D..p~',
        '~.=====.~',
        '~.=~~~=.~',
        '~.=~~~=.~',
        '~r=~~~=r~',
        '~.=~~~=.~',
        '~.=====.~',
        '~p..=..p~',
        '~~r.=.r~~',
        '~~~.=.~~~',
        '~~~~~~~~~',
    ]),
]);

/** 층의 보스가 기다리는 넓은 방 */
export const ABYSS_BOSS_ROOM: TownMap = makeRoom([4, 11], [4, 3], [
    '~~~~~~~~~',
    '~pr...rp~',
    '~...D...~',
    '~r=====r~',
    '~=======~',
    '~=r===r=~',
    '~=======~',
    '~=======~',
    '~=r===r=~',
    '~=======~',
    '~r=====r~',
    '~~~.=.~~~',
    '~~~~~~~~~',
]);

/** 길 잃은 여행에서 보이는 방 — 층도 심연의 색도 말하지 않는 한 가지다 */
export const HIDDEN_ROOM: TownMap = Object.freeze({ ...ABYSS_ROOMS[0]!, loc: MSG.BLIND_MAP_LOCATION, biome: 'ruin' });

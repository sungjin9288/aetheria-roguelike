import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { getFieldChestCountRange, getFieldMapBand } from '../src/systems/fieldMapGen.js';
import { createFieldMapState, getFieldMapOnArrival, isFieldMapRegion } from '../src/systems/fieldMapWalk.js';
import {
    getFieldNodeLayout,
    resolveFieldNodeStep,
} from '../src/systems/fieldNodeState.ts';
import { planFieldSweep } from '../src/systems/fieldNodeWalk.ts';
import { isFieldAutoResumable } from '../src/utils/fieldAuto.js';

// 사냥 지역 지도 — 지역 목록 · 레벨 구간 · 상자 수 · 새 지도 · 하루 자동 탐험(설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md §2 · §7,
//   2026-12 노드 지도 NODE_MAP_RULES §1 · §6). 노드 지도의 모양 · 걷기 · 안개 · 자동 오르기는 field-node-map-core,
//   리듀서 경로(조우 · 상자 · 꼭대기 마당)는 node-map-game-path-contract가 잡는다.

const HUNTING_REGIONS = Object.entries(DB.MAPS)
    .filter(([, map]) => map.type !== 'safe' && map.level !== 'infinite');

const SEEDS_PER_REGION = 6;

const withThrowingRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('지도 판정은 Math.random을 쓰지 않는다'); };
    try {
        return run();
    } finally {
        Math.random = original;
    }
};

test('구간 표 — 10레벨마다 한 구간, 7구간에서 멈추고 상자는 3 + ⌊구간 ÷ 2⌋ + 0 ~ 1개다', () => {
    const expected = [[1, 0], [15, 1], [25, 2], [35, 3], [45, 4], [55, 5], [65, 6], [75, 7], [99, 7]];
    for (const [level, band] of expected) assert.equal(getFieldMapBand(level), band, `Lv${level}`);
    assert.deepEqual(getFieldChestCountRange(1), [3, 4]);
    assert.deepEqual(getFieldChestCountRange(25), [4, 5]);
    assert.deepEqual(getFieldChestCountRange(45), [5, 6]);
    assert.deepEqual(getFieldChestCountRange(75), [6, 7]);
    assert.equal(getFieldMapBand([12, 18]), 1, '범위 레벨은 최소값으로 읽는다');
});

test('모든 사냥 지역 × 시드 — 상자 수 목표는 그 구간의 범위 안이고 출구는 지역 exits와 같다', () => {
    const bands = new Set();
    for (const [loc, map] of HUNTING_REGIONS) {
        const [chestMin, chestMax] = getFieldChestCountRange(map.level);
        bands.add(getFieldMapBand(map.level));
        for (let index = 0; index < SEEDS_PER_REGION; index += 1) {
            const field = { loc, seed: index * 104729 + 17 };
            const layout = getFieldNodeLayout(field, map);
            assert.ok(layout.targets.chests >= chestMin && layout.targets.chests <= chestMax, `${loc} 상자 ${layout.targets.chests}`);
            assert.ok(layout.nodes.filter((node) => node.kind === 'chest').length >= layout.targets.chests, `${loc} 상자 노드가 모자란다`);
            assert.deepEqual(layout.exits, map.exits ?? [], `${loc} 출구는 지역 exits와 같다`);
        }
    }
    assert.equal(bands.size, 8, '사냥 지역이 8개 구간을 모두 덮는다');
});

test('새 지도는 방문마다 다르다 — 순번이 오르고 입구에서 연 상자 없이 시작한다', () => {
    const map = DB.MAPS['고요한 숲'];
    const player = { stats: { explores: 30 }, fieldMap: null };
    const first = createFieldMapState(player, '고요한 숲');
    const second = createFieldMapState({ ...player, fieldMap: { ...first, openedChests: [0], pos: 3, visited: [0, 1, 3] } }, '고요한 숲');
    assert.equal(first.seq, 1);
    assert.equal(second.seq, 2);
    assert.notEqual(first.seed, second.seed);
    assert.equal(second.shape, 'node');
    assert.deepEqual(second.openedChests, []);
    const layout = getFieldNodeLayout(first, map);
    assert.equal(first.pos, layout.entrance);
    assert.deepEqual(first.visited, [layout.entrance]);
});

test('지역에 들어설 때 — 지도 지역이면 새 지도, 아니면 이전 지도를 처리할 일 없이 남겨 순번을 잇는다', () => {
    const forest = DB.MAPS['고요한 숲'];
    const player = { stats: { explores: 4 }, fieldMap: null };
    const first = getFieldMapOnArrival(player, '고요한 숲', forest);
    assert.equal(first.loc, '고요한 숲');
    const kept = getFieldMapOnArrival({ ...player, fieldMap: { ...first, pending: { kind: 'exit', to: '시작의 마을' } } }, '시작의 마을', DB.MAPS['시작의 마을']);
    assert.equal(kept.seq, first.seq);
    assert.equal(kept.pending, null, '처리할 일은 남기지 않는다');
    assert.equal(getFieldMapOnArrival(player, '시작의 마을', DB.MAPS['시작의 마을']), null, '지도가 없으면 없는 그대로다');
    const again = getFieldMapOnArrival({ ...player, fieldMap: kept }, '고요한 숲', forest);
    assert.equal(again.seq, first.seq + 1, '다시 들어오면 다음 순번의 새 지도');
});

test('오버월드 3단계: 사냥 지역은 모두 지도를 쓴다 — 혼돈의 심연(층) · 안전지대(황금 왕국 포함)는 지금 화면 그대로', () => {
    const hunting = Object.entries(DB.MAPS)
        .filter(([, map]) => map.type !== 'safe' && map.level !== 'infinite' && (map.monsters || []).length > 0)
        .map(([loc]) => loc);
    assert.deepEqual([...BALANCE.FIELD_MAP_REGIONS].sort(), [...hunting].sort(), '목록 = maps.ts의 사냥 지역(새 사냥 지역은 목록에 더할 것)');
    for (const loc of hunting) assert.equal(isFieldMapRegion(loc, DB.MAPS[loc]), true, loc);
    assert.equal(isFieldMapRegion('혼돈의 심연', DB.MAPS['혼돈의 심연']), false);
    assert.equal(isFieldMapRegion('황금 왕국', DB.MAPS['황금 왕국']), false);
    assert.equal(isFieldMapRegion('시작의 마을', DB.MAPS['시작의 마을']), false);
});

test('하루 자동 탐험의 걸음은 막히지 않고 지도의 상자를 모두 열며 꼭대기 마당에서 끝난다 — 모든 사냥 지역, 난수 없음', () => {
    withThrowingRandom(() => {
        for (const loc of BALANCE.FIELD_MAP_REGIONS) {
            const map = DB.MAPS[loc];
            for (let explores = 0; explores < 3; explores += 1) {
                let state = { ...createFieldMapState({ stats: { explores } }, loc), autoRun: true };
                const layout = getFieldNodeLayout(state, map);
                let steps = 0;
                for (let nodeId = planFieldSweep(layout, state); nodeId !== null; nodeId = planFieldSweep(layout, state)) {
                    const result = resolveFieldNodeStep(state, layout, nodeId);
                    assert.notEqual(result.outcome.kind, 'blocked', `${loc} 걸음이 막혔다`);
                    // 조우는 화면 쪽 훅이 탐험 한 번으로 넘긴다
                    state = { ...result.state, pending: null };
                    steps += 1;
                    assert.ok(steps <= layout.nodes.length, `${loc} 경로가 끝나지 않는다`);
                }
                assert.equal(state.pos, layout.summit, `${loc} 꼭대기 마당에서 끝난다`);
                assert.equal(state.openedChests.length, layout.nodes.filter((node) => node.kind === 'chest').length, `${loc} 연 상자 수`);
                assert.equal(isFieldAutoResumable(state, layout), false, '마당에 닿으면 끝');
            }
        }
    });
});

test('자동 탐험은 꼭대기 마당에 닿을 때까지 이어 가기다 — 중간에 멈춰도 다시 켜면 횟수를 쓰지 않는다(설계 §7)', () => {
    const map = DB.MAPS['고요한 숲'];
    const start = { ...createFieldMapState({ stats: { explores: 7 } }, '고요한 숲'), autoRun: true };
    const layout = getFieldNodeLayout(start, map);
    assert.equal(isFieldAutoResumable(start, layout), true, '시작한 지도');
    const middle = layout.nodes.find((node) => node.row === layout.rows);
    const allOpened = layout.nodes.filter((node) => node.kind === 'chest').map((node) => node.chestId);
    assert.equal(isFieldAutoResumable({ ...start, openedChests: allOpened, pos: middle.id }, layout), true, '상자는 다 열었고 마당 앞');
    assert.equal(isFieldAutoResumable({ ...start, pos: layout.summit }, layout), false, '마당에 닿으면 끝');
    assert.equal(isFieldAutoResumable({ ...start, autoRun: false }, layout), false, '손으로 걷는 지도');
    assert.equal(isFieldAutoResumable(start, null), false, '지도 모양이 없으면 이어 갈 수 없다');
});

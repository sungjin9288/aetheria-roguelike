import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { buildFieldMimic, isFieldChestMimic, isFieldMimicRegion } from '../src/systems/fieldChest.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

// 2026-12 소유자 결정 "초반 구간은 미믹 없음"(원장 §202): 지역 레벨 ≤ `EARLY_ELITE_LEVEL_CAP`인 지역의 상자는 미믹이 아니다.
//   자연 플레이 드라이버에서 1회차 Lv5 전 사망의 대부분이 고요한 숲 미믹이었다(드라이버는 도주하지 않는다).
//   판정은 지역 데이터만 읽는다 — 상자 해시(`deriveSeed`)는 그대로이고 난수를 새로 쓰지 않는다.

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
const CAP = BALANCE.EARLY_ELITE_LEVEL_CAP;
const clone = (value) => structuredClone(value);
const levelOf = (loc) => {
    const raw = DB.MAPS[loc].level;
    const first = Array.isArray(raw) ? raw[0] : raw;
    return Number.isFinite(Number(first)) && Number(first) > 0 ? Number(first) : 1;
};
/** 지역 규칙을 빼고 상자 해시만으로 본 미믹 — 초반 지역에서 "미믹이 되었을 상자"를 고르는 데 쓴다. */
const hashMimic = (loc, seed, chestId) => deriveSeed(seed, loc, chestId, 'mimic') / 4294967296 < BALANCE.FIELD_MIMIC_CHANCE;
const EARLY = BALANCE.FIELD_MAP_REGIONS.filter((loc) => levelOf(loc) <= CAP);
const LATER = BALANCE.FIELD_MAP_REGIONS.filter((loc) => levelOf(loc) > CAP);

test('초반 구간 지역은 미믹이 나오지 않고, 그 위 지역은 상자 해시 그대로다 — 지도 지역 전수', () => {
    assert.ok(EARLY.includes(BALANCE.FIELD_MAP_REGIONS[0]), '첫 지도 지역(고요한 숲)은 초반 구간이다');
    assert.ok(EARLY.length >= 4 && LATER.length >= 30, `초반 ${EARLY.length} · 그 위 ${LATER.length}`);
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        assert.equal(isFieldMimicRegion(loc), levelOf(loc) > CAP, `${loc}(Lv${levelOf(loc)})`);
        let hashHits = 0;
        for (let seed = 1; seed <= 400; seed += 1) {
            for (let chestId = 0; chestId < 6; chestId += 1) {
                const hash = hashMimic(loc, seed, chestId);
                if (hash) hashHits += 1;
                assert.equal(isFieldChestMimic(loc, seed, chestId), hash && levelOf(loc) > CAP, `${loc} 씨앗 ${seed} 상자 ${chestId}`);
            }
        }
        assert.ok(hashHits > 0, `${loc}: 표본에 미믹이 되었을 상자가 있다(공허참 방지)`);
    }
    assert.equal(isFieldMimicRegion('없는 지역'), false);
});

test('[리듀서] 초반 지역에서 미믹이 되었을 상자는 보통 상자로 열리고, 그 위 지역의 같은 해시 상자는 미믹이 깨어난다', () => {
    const run = (loc) => {
        const player = {
            ...clone(INITIAL_STATE.player), name: '오르는 사람', job: '전사', level: 10, loc, hp: 500, maxHp: 500, mp: 100, maxMp: 100, inv: [],
        };
        player.stats = { ...player.stats, firstChestRelic: true };
        const base = createFieldMapState(player, loc);
        for (let seed = 1; seed < 20_000; seed += 1) {
            const field = { ...base, seed };
            const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
            const chest = layout.nodes.find((node) => node.kind === 'chest' && hashMimic(loc, seed, node.chestId));
            const parent = chest && layout.nodes.find((node) => node.next.includes(chest.id));
            if (!chest || !parent) continue;
            const standing = { ...field, pos: parent.id, visited: [...new Set([layout.entrance, parent.id])].sort((a, b) => a - b) };
            const state = { ...clone(INITIAL_STATE), bootStage: 'ready', gameState: GS.IDLE, player: { ...player, fieldMap: standing } };
            const original = Math.random;
            Math.random = () => { throw new Error('상자 판정은 Math.random을 쓰지 않는다'); };
            try {
                return { chest, state, opened: gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId: chest.id, auto: false, now: NOW } }) };
            } finally {
                Math.random = original;
            }
        }
        throw new Error(`${loc}: 미믹이 되었을 상자가 있는 씨앗이 없다`);
    };
    const early = run(BALANCE.FIELD_MAP_REGIONS[0]);
    assert.equal(early.opened.player.fieldMap.pending, null, '초반 지역: 미믹이 깨어나지 않는다');
    assert.ok(early.opened.player.fieldMap.openedChests.includes(early.chest.chestId), '초반 지역: 보통 상자로 열린다');
    assert.ok(early.opened.player.gold > early.state.player.gold, '초반 지역: 보통 상자 보상');
    const later = run(LATER[0]);
    assert.deepEqual(later.opened.player.fieldMap.pending, { kind: 'mimic', chestId: later.chest.chestId }, '그 위 지역: 미믹이 깨어난다');
});

test('이전 세이브에 초반 지역 미믹이 기다리고 있으면 그대로 싸운다 — 개체 규칙(초반 공격력 배율)은 남는다', () => {
    const loc = BALANCE.FIELD_MAP_REGIONS[0];
    const player = { ...clone(INITIAL_STATE.player), job: '전사', level: 3, loc };
    const mimic = buildFieldMimic(player, DB.MAPS[loc], { loc, seed: 42, chestId: 1 });
    assert.ok(mimic, '초반 지역 미믹 개체도 만들 수 있다');
    assert.ok(mimic.name.includes('미믹'));
});

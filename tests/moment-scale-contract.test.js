import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import GainFloat from '../src/components/GainFloat.tsx';
import LevelUpBanner from '../src/components/LevelUpBanner.tsx';
import MomentBanners from '../src/components/MomentBanners.tsx';
import MomentSplash from '../src/components/moments/MomentSplash.tsx';
import RoadPickup from '../src/components/field/RoadPickup.tsx';
import TownWorldView from '../src/components/town/TownWorldView.tsx';
import { DB } from '../src/data/db.ts';
import { deriveCharacterAppearance } from '../src/utils/characterAppearance.ts';
import { ENCOUNTER_BANNER_MS } from '../src/hooks/useEncounterBanner.ts';
import { LARGE_MOMENT_LABEL, useLargeMoment } from '../src/hooks/useLargeMoment.ts';
import { useMediumMoment } from '../src/hooks/useMediumMoment.ts';
import {
    LARGE_MOMENT_MS, MOMENT_APPROACH_MS, MOMENT_HOLD_MS, advanceMediumMoment, getClimbKey, getGainSize, getMediumMomentMark, isMediumMoment,
    isMilestoneLevel, isPromotion, startMediumMoments,
} from '../src/utils/momentScale.ts';
import { getBattlePickup } from '../src/utils/worldPickup.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture } from './helpers/render.ts';

/**
 * 순간의 크기(2026-12-28 고도화 설계서 L4) — 작은 것은 숫자만, 중간은 멈추고 다가가고, 큰 것은 화면 전체다. 표시만이다.
 */
const html = (component, props) => renderToStaticMarkup(createElement(component, props));
const FIELD = { shape: 'node', loc: '고요한 숲', seq: 1, seed: 7, pos: 0, visited: [0], openedChests: [] };

test('작은 것 — 숫자의 크기는 얻은 양이 얼마나 큰가를 따른다', () => {
    assert.deepEqual([getGainSize(53, 90_000), getGainSize(9_000, 90_000), getGainSize(89_823, 90_000)], [1, 2, 3]);
    assert.equal(getGainSize(50, 0), 1, '빈손에서 번 첫 골드는 견줄 것이 없다');
    for (const amount of [0, -5, Number.NaN]) assert.equal(getGainSize(amount, 100), 1);
    const result = {
        enemy: '초록슬라임', enemyTier: 'NORMAL', isBoss: false, exp: 60, gold: 40, items: [], leveledUp: false,
        playerHp: 90, playerMaxHp: 100, playerMp: 45, playerMaxMp: 50, invFull: false, upgradeHint: null, traitHint: null, bossRewardHint: null, bossClearBonus: 0, swift: true,
    };
    const pickup = getBattlePickup(result, { nextExp: 100, gold: 240 });
    assert.deepEqual([pickup.expSize, pickup.goldSize], [3, 2], '경험은 전체 100의 60%, 골드는 줍기 전 200의 20%다');
    const lines = html(RoadPickup, { moment: { kind: 'battle', exp: 60, gold: 40, expSize: 3, goldSize: 2, loot: [], restCount: 0, serial: 1 } });
    assert.match(lines, /data-gain-size="3" class="ae-road-pickup-line is-exp"/u);
    assert.match(lines, /data-gain-size="2" class="ae-road-pickup-line is-gold"/u);
    assert.equal(html(GainFloat, { value: 10, epoch: 0, testId: 'gain', className: '' }), '', '처음 값은 얻은 것이 아니다');
});

test('중간 — 레벨 · 축복 · 유물이 늘었을 때만이고, 잃거나 새 여정이 시작된 것은 아니다', () => {
    const mark = { level: 9, blessings: 1, relics: 2 };
    for (const key of Object.keys(mark)) {
        assert.equal(isMediumMoment(mark, { ...mark, [key]: mark[key] + 1 }), true, key);
        assert.equal(isMediumMoment(mark, { ...mark, [key]: mark[key] - 1 }), false, `${key} 줄어듦`);
    }
    assert.equal(isMediumMoment(mark, mark), false);
    assert.equal(isMediumMoment({ level: 0, blessings: 0, relics: 0 }, mark), false, '불러오기 전의 빈 값');
    const player = makePlayerFixture({ loc: '고요한 숲', level: 4, relics: [{ id: 'a', name: '유물' }], fieldMap: { ...FIELD, blessings: ['sweep', 'refill'] } });
    assert.deepEqual(getMediumMomentMark(player), { level: 4, blessings: 2, relics: 1 });
    const borrowed = { ...player, relics: [...player.relics, { id: 'b', name: '빌린 유물', borrowed: true }] };
    assert.equal(getMediumMomentMark(borrowed).relics, 1, '혼돈의 심장이 빌린 유물은 얻은 것이 아니다');
    assert.ok(MOMENT_HOLD_MS < MOMENT_APPROACH_MS && MOMENT_HOLD_MS <= 400, '걸음은 잠깐만 멎는다');
});

test('중간 — 지도가 덮여 있는 동안 일어난 것은 드러날 때까지 기다렸다가 한 번이다', () => {
    const base = { epoch: 0, climbKey: 'a', clear: true };
    const mark = { level: 9, blessings: 0, relics: 1 };
    const start = startMediumMoments(mark, 0);
    assert.equal(advanceMediumMoment(start, { ...base, mark }), start, '바뀐 것이 없으면 같은 객체다(렌더 중 갱신이 되풀이되지 않는다)');
    // 전투로 레벨이 오른다 → 처치 순간 · 결과 카드 → 카드를 닫는다
    const won = advanceMediumMoment(start, { ...base, clear: false, mark: { ...mark, level: 10 } });
    assert.equal(won.moment, null);
    assert.equal(advanceMediumMoment(won, { ...base, clear: false, mark: won.mark }), won);
    const relic = advanceMediumMoment(won, { ...base, clear: false, mark: { ...won.mark, relics: 2 } });
    const shown = advanceMediumMoment(relic, { ...base, mark: relic.mark });
    assert.deepEqual(shown.moment, { serial: 1, level: 10 }, '겹친 레벨과 유물은 한 번이고 오른 레벨을 기억한다');
    assert.equal(advanceMediumMoment(shown, { ...base, mark: shown.mark }), shown, '한 번뿐이다');
    // 덮여 있지 않으면 곧바로다 — 레벨이 아니면 빛은 없다
    assert.deepEqual(advanceMediumMoment(start, { ...base, mark: { ...mark, blessings: 1 } }).moment, { serial: 1, level: null });
    // 떠난 등반 · 지도가 없는 곳 · 복원에서는 버린다
    for (const [name, over] of [['다른 등반', { climbKey: 'b' }], ['지도 없음', { climbKey: null }], ['복원', { epoch: 1 }]]) {
        const left = advanceMediumMoment(won, { ...base, ...over, mark: won.mark });
        assert.deepEqual([left.moment, left.waiting], [null, null], name);
        assert.equal(advanceMediumMoment(left, { ...base, ...over, mark: won.mark }), left, `${name} 뒤에도 뜨지 않는다`);
    }
    const restored = advanceMediumMoment(start, { ...base, epoch: 1, mark: { level: 40, blessings: 2, relics: 5 } });
    assert.deepEqual([restored.moment, restored.waiting], [null, null], '불러온 레벨은 오른 레벨이 아니다');
});

test('중간 — 훅은 그 순간을 잠깐 내놓았다 거둔다', async () => {
    const player = makePlayerFixture({ loc: '고요한 숲', level: 9, fieldMap: FIELD });
    const props = { player, epoch: 0, climbKey: 'a', clear: true };
    const hook = await mountHook(useMediumMoment, props);
    try {
        assert.equal(hook.value(), null, '처음 렌더');
        await hook.render({ ...props, clear: false, player: { ...player, level: 10 } });
        assert.equal(hook.value(), null, '결과 카드가 덮고 있다');
        await hook.render({ ...props, player: { ...player, level: 10 } });
        assert.deepEqual(hook.value(), { serial: 1, level: 10 });
        for (let tries = 0; tries < 400 && hook.value(); tries += 1) await new Promise((resolve) => { setTimeout(resolve, 5); });
        assert.equal(hook.value(), null, '시간이 지나면 걷힌다');
    } finally {
        await hook.unmount();
    }
});

test('중간 — 걷는 마을도 같은 순간을 받는다: 오른 레벨에만 빛이 터진다', () => {
    const player = makePlayerFixture({ loc: '시작의 마을' });
    const town = (moment) => html(TownWorldView, { player, facilityStates: {}, moment, onFacility: () => undefined, onLeave: () => undefined, onNearChange: () => undefined });
    assert.match(town({ serial: 1, level: 10 }), /data-testid="world-level-burst"/u);
    for (const moment of [null, { serial: 1, level: null }]) {
        assert.match(town(moment), /data-testid="town-world-hero"/u, '비공허 — 마을은 서 있다');
        assert.doesNotMatch(town(moment), /world-level-burst/u);
    }
});

test('큰 것 — 움직임 줄이기 동안의 전직은 설정을 끈 뒤에 뜨지 않는다', async () => {
    const props = { encounter: null, climbKey: 'a', job: '모험가', presentationEpoch: 0, reducedMotion: true, timeScale: 1 };
    const [job, after] = [DB.CLASSES['모험가'].next[0], DB.CLASSES[DB.CLASSES['모험가'].next[0]].next[0]];
    const hook = await mountHook(useLargeMoment, props);
    try {
        await hook.render({ ...props, job });
        assert.equal(hook.value().moment, null);
        await hook.render({ ...props, job, reducedMotion: false });
        assert.equal(hook.value().moment, null, '지난 전직이다');
        await hook.render({ ...props, job: after, reducedMotion: false });
        assert.equal(hook.value().moment?.name, after, '비공허 — 끈 뒤의 전직은 뜬다');
    } finally {
        await hook.unmount();
    }
});

test('열 단위 레벨은 숫자가 한 단계 크다', () => {
    assert.deepEqual([9, 10, 11, 60, 0].map(isMilestoneLevel), [false, true, false, true, false]);
    assert.match(html(LevelUpBanner, { level: 10 }), /data-level-milestone="true"[^>]*text-\[30px\]/u);
    assert.doesNotMatch(html(LevelUpBanner, { level: 11 }), /data-level-milestone|text-\[30px\]/u);
});

test('큰 것 — 등반의 열쇠는 지도 한 장이고, 전직은 직업 갈래를 따라 오른 것만이다', () => {
    const at = (over) => getClimbKey(makePlayerFixture({ loc: '고요한 숲', fieldMap: { ...FIELD, ...over } }));
    assert.equal(at({ pos: 5, visited: [0, 5] }), at({}), '같은 지도에서 걸어도 같은 등반이다');
    assert.notEqual(at({ seq: 2 }), at({}));
    const abyss = (abyssFloor) => getClimbKey({ loc: '혼돈의 심연', stats: { abyssFloor } });
    assert.notEqual(abyss(3), abyss(4));
    let promotions = 0;
    for (const [from, { next = [] }] of Object.entries(DB.CLASSES)) {
        for (const to of Object.keys(DB.CLASSES)) {
            assert.equal(isPromotion(from, to), next.includes(to), `${from} → ${to}`);
            promotions += next.includes(to) ? 1 : 0;
        }
        assert.equal(isPromotion(from, '모험가'), false, `${from}의 사망 · 계승`);
    }
    assert.ok(promotions > 10, '비공허');
});

test('큰 연출은 그림일 뿐이다 — 낭독은 알림 칸이 맡고, 수치 · 권고 없이 이름만 말한다', () => {
    const boss = Object.keys(DB.MONSTERS).find((name) => name === '마왕') ?? Object.keys(DB.MONSTERS)[0];
    const splash = html(MomentSplash, { moment: { kind: 'boss', name: boss, serial: 1 }, location: '마왕성', foeName: boss, onDismiss: () => undefined });
    // React가 그림마다 앞에 붙이는 preload 줄은 화면이 아니다
    assert.match(splash, /^(?:<link [^>]*>)*<div aria-hidden="true" data-testid="moment-splash" data-splash-kind="boss"/u);
    assert.match(splash, /class="ae-splash-figure"/u);
    assert.match(splash, /class="ae-splash-scene"/u);
    assert.doesNotMatch(splash, /\d+%|피해|도주|조심/u);
    const hero = deriveCharacterAppearance(makePlayerFixture({ job: '전사' }));
    const promoted = html(MomentSplash, { moment: { kind: 'class', name: '전사', serial: 1 }, location: null, hero, onDismiss: () => undefined });
    assert.match(promoted, /data-splash-kind="class"/u);
    assert.match(promoted, /class="ae-splash-figure"/u);
    assert.doesNotMatch(promoted, /ae-splash-scene/u, '위치를 가리면 뒤 그림이 없다');
    assert.deepEqual(Object.keys(LARGE_MOMENT_LABEL).sort(), ['boss', 'champion', 'class']);
});

test('처음 렌더 · 복원에는 아무 순간도 없고, 큰 연출은 등장 띠보다 오래 머물지 않는다', () => {
    const player = makePlayerFixture({ loc: '고요한 숲', job: '전사', fieldMap: { ...FIELD, blessings: ['sweep'] } });
    const markup = html(MomentBanners, { player, relics: player.relics, presentationEpoch: 3, enemy: { name: '마왕', baseName: '마왕', isBoss: true, hp: 10, maxHp: 10 } });
    assert.doesNotMatch(markup, /moment-splash|encounter-banner|blessing-moment-banner|relic-moment-banner/u);
    assert.ok(LARGE_MOMENT_MS <= ENCOUNTER_BANNER_MS);
});

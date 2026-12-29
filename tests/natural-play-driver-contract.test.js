// 2026-10 Wave 117 — 자연 플레이 측정 드라이버(`scripts/naturalPlay/driver.mjs`)는 저장소 안의 도구다.
// 원장의 측정(사망 · 시간 · 루프)이 모두 이 드라이버에서 나오므로, 게임이 바뀌어도 드라이버가 계속 돌고
// 같은 시드에서 같은 결과를 내는지를 지킨다. 측정 자체는 CI에서 돌리지 않는다(수십 분) — 여기서는 짧은 예산만.
import test from 'node:test';
import assert from 'node:assert/strict';

import { JOB_PATHS, classifyEventFrame, pickAscensionRuleId, pickChapterPickCardId, runNaturalPlay } from '../scripts/naturalPlay/driver.mjs';
import { CHAPTER_PICK_SKIP_ID } from '../src/utils/chapterPick.js';
import { getAscensionRule, getAscensionRuleOffer } from '../src/systems/ascensionRule.js';
import { BALANCE } from '../src/data/constants.js';

const SHORT = { seed: 7, maxSteps: 800 };

test('같은 시드는 같은 결과다 — 전역 난수 · 시계를 시드로 바꾸고 기록 id도 카운터다', async () => {
    const first = await runNaturalPlay(SHORT);
    const second = await runNaturalPlay(SHORT);
    assert.deepEqual(second, first);
    const other = await runNaturalPlay({ ...SHORT, seed: 8 });
    assert.notDeepEqual(other.runs, first.runs, '다른 시드는 다른 회차를 걷는다');
});

test('짧은 예산에서도 실제로 성장한다 — 막힘 감시가 비어 있고 전투 · 레벨이 오른다', async () => {
    const result = await runNaturalPlay(SHORT);
    assert.equal(result.stalled, null, JSON.stringify(result.stalled));
    assert.equal(result.steps, SHORT.maxSteps);
    const [run] = result.runs;
    assert.ok(run.combats >= 30, `전투 ${run.combats}`);
    // 그 회차에 닿은 최고 레벨이다 — 사망하면 여정이 처음부터라(Wave 108) 마지막 레벨은 성장의 척도가 아니다
    //   (Wave 127: 전투 후 회복이 없어진 뒤 시드 7은 Lv11에서 한 번 죽고 Lv3에서 예산이 끝난다).
    const reached = Math.max(...Object.keys(run.levelAt).map(Number));
    assert.ok(reached >= 10, `레벨 ${reached}`);
    assert.ok(run.levelAt[2] > 0, '레벨 도달 시각을 기록한다');
    // Wave 120: 큰 순간(원장 §80 정의 + 토벌 의뢰)을 시각과 함께 남긴다 — 리듬(최장 공백) 측정의 입력이다.
    const kinds = new Set(run.moments.map(([, kind]) => kind));
    assert.ok(run.moments.length >= 10, `큰 순간 ${run.moments.length}`);
    assert.ok(kinds.has('region') && kinds.has('relic'), [...kinds].join(','));
    assert.ok(run.moments.every(([at], index) => at >= 0 && at <= run.hours && (index === 0 || at >= run.moments[index - 1][0])));
});

test('v3 (Wave 128) · v4 (오버월드 3단계) · v5 (노드 지도 측정) · v6 (칸 지도 정리): 받은 곁가지 이야기 임무는 그 이야기가 시작되는 지역에서 끝내고, 회차마다 이야기별 단계를 남긴다', async () => {
    const { DRIVER_VERSION } = await import('../scripts/naturalPlay/driver.mjs');
    assert.equal(DRIVER_VERSION, 7);
    const result = await runNaturalPlay(SHORT);
    assert.equal(result.driverVersion, 7);
    const [run] = result.runs;
    // 본편 장이 여는 이야기(사라진 마법사 · 잊혀진 사령관)와, 게시판에서 받은 곁가지 이야기 임무가 여는 이야기가 함께 열린다.
    for (const chainId of ['lost_wizard', 'forgotten_commander', 'last_hero', 'water_apostle']) {
        assert.ok((run.chainSteps[chainId] ?? 0) >= 1, `${chainId}: ${JSON.stringify(run.chainSteps)}`);
    }
    assert.ok(Object.values(run.chainSteps).every((value) => Number.isInteger(value) && value >= 1 && value <= 3));
});

test('돌린 뒤 전역 Math.random · Date를 되돌린다', async () => {
    const realRandom = Math.random;
    const RealDate = Date;
    await runNaturalPlay({ seed: 3, maxSteps: 50 });
    assert.equal(Math.random, realRandom);
    assert.equal(Date, RealDate);
});

test('직업 경로는 실제 전직 사슬이다', async () => {
    const { CLASSES } = await import('../src/data/classes.js');
    for (const [name, path] of Object.entries(JOB_PATHS)) {
        let current = '모험가';
        for (const job of path) {
            assert.ok(CLASSES[current]?.next?.includes(job), `${name}: ${current} → ${job}`);
            current = job;
        }
    }
});

test('고정 순서 카드 모드는 그 규칙이 패에 있을 때만 고르고, 기본 모드는 고르지 않는다 (Wave 121)', () => {
    // 첫 순환 미리보기 값은 고정 순서 단계(`measuredRank`)에서 잰다 — 패에 없으면 기본 카드로 넘어간다(원장 §121.7 · §128).
    let inHand = 0;
    let outOfHand = 0;
    for (let k = 0; k < 40; k += 1) {
        const player = { meta: { prestigeRank: 3, endgame: { lastEndgameReceiptKey: `probe-${k}` } }, stats: {} };
        const fixed = getAscensionRule(4);
        const offered = getAscensionRuleOffer(player, 4).some((rule) => rule.id === fixed.id);
        assert.equal(pickAscensionRuleId(player, 4, 'fixed'), offered ? fixed.id : undefined);
        assert.equal(pickAscensionRuleId(player, 4, 'default'), undefined);
        if (offered) inHand += 1; else outOfHand += 1;
    }
    assert.ok(inHand > 0 && outOfHand > 0, `패에 있음 ${inHand} · 없음 ${outOfHand}`);
});

test('무작위 카드 모드는 패 안의 카드를 시드 · 단계로 결정론적으로 고르고, 패의 카드가 고르게 나온다 (Wave 122)', () => {
    // 기본 카드 무게표를 잴 때 무게로 고른 카드만 담기는 선택 편향을 없앤다(원장 §129). 게임 난수를 쓰지 않는다.
    const counts = new Map();
    const realRandom = Math.random;
    Math.random = () => { throw new Error('게임 난수를 쓰면 안 된다'); };
    try {
        for (let k = 0; k < 300; k += 1) {
            const player = { meta: { prestigeRank: 3, endgame: { lastEndgameReceiptKey: 'probe-fixed' } }, stats: {} };
            const offer = getAscensionRuleOffer(player, 4).map((rule) => rule.id);
            const picked = pickAscensionRuleId(player, 4, 'random', k);
            assert.ok(offer.includes(picked), picked);
            assert.equal(pickAscensionRuleId(player, 4, 'random', k), picked, '같은 시드 · 단계는 같은 카드');
            counts.set(picked, (counts.get(picked) || 0) + 1);
        }
    } finally {
        Math.random = realRandom;
    }
    assert.equal(counts.size, 3, [...counts.keys()].join(','));
    for (const n of counts.values()) assert.ok(n > 60, `고르게 나온다 ${[...counts.values()]}`);
});

test('경제 정책(E9)은 옵션이다 — 끄면 결과에 흔적이 없고, 켜면 결정론적으로 장비를 팔고 사며 강화를 막은 것을 센다', async () => {
    const off = await runNaturalPlay(SHORT);
    assert.equal(off.economy, undefined, '기본(none) 결과에는 경제 필드가 없다');
    assert.ok(off.runs.every((run) => run.economy === undefined));
    const on = await runNaturalPlay({ ...SHORT, economy: 'basic' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, economy: 'basic' }), on);
    assert.equal(on.economy, 'basic');
    assert.equal(on.stalled, null, JSON.stringify(on.stalled));
    const [run] = on.runs;
    assert.ok(run.economy.sold >= 1, `판매 ${run.economy.sold}`);
    assert.ok(run.economy.gearBought >= 1, `장비 구매 ${run.economy.gearBought}`);
    // 강화는 대기 차례마다 판정한다 — 짧은 예산에서는 재료가 막는다(무엇이 막았는지가 E9의 측정값이다).
    const blocked = run.economy.blockedGold + run.economy.blockedMaterial + run.economy.blockedReserve;
    assert.ok(blocked + run.economy.enhanceTries > 0, '강화를 판정한다');
    assert.equal(run.economy.materialBought, undefined, 'basic은 강화 재료를 사지 않는다');
    // materials = basic + 상점 강화 재료 구매(원장 §164) — 같은 시드에서 결정론적이고 구매 수를 센다.
    const mat = await runNaturalPlay({ ...SHORT, economy: 'materials' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, economy: 'materials' }), mat);
    assert.equal(mat.economy, 'materials');
    assert.ok(Number.isInteger(mat.runs[0].economy.materialBought), JSON.stringify(mat.runs[0].economy));
    await assert.rejects(() => runNaturalPlay({ ...SHORT, economy: 'all' }), /unknown economy/);
});

test('유물 정책(H4)은 옵션이다 — 기본은 흔적이 없고, observe는 행동을 바꾸지 않고 기록만 더하며, aware · first는 결정론적이다', async () => {
    const off = await runNaturalPlay(SHORT);
    assert.equal(off.relicPlay, undefined);
    assert.equal(off.relicPick, undefined);
    assert.ok(off.runs.every((run) => run.behavior === undefined), '기본 결과에는 행동 기록이 없다');
    const observed = await runNaturalPlay({ ...SHORT, relicPlay: 'observe' });
    const strip = ({ relicPlay: _p, runs, ...rest }) => ({ ...rest, runs: runs.map(({ behavior: _b, ...run }) => run) });
    assert.deepEqual(strip(observed), off, 'observe는 기록만 더한다(행동 · 난수 그대로)');
    const [run] = observed.runs;
    assert.ok(run.behavior.attack + run.behavior.skill + run.behavior.item > 0, '전투 행동을 센다');
    for (const key of ['on', 'ready', 'fired', 'plays']) assert.equal(Object.keys(run.behavior[key]).length, 6, key);
    assert.ok(Object.values(run.behavior.plays).every((n) => n === 0), 'observe는 조합 때문에 바꾼 행동이 없다');
    const aware = await runNaturalPlay({ ...SHORT, relicPlay: 'aware' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, relicPlay: 'aware' }), aware);
    assert.equal(aware.relicPlay, 'aware');
    const first = await runNaturalPlay({ ...SHORT, relicPick: 'first' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, relicPick: 'first' }), first);
    assert.equal(first.relicPick, 'first');
    await assert.rejects(runNaturalPlay({ ...SHORT, relicPlay: 'always' }), /unknown relicPlay/);
    await assert.rejects(runNaturalPlay({ ...SHORT, relicPick: 'best' }), /unknown relicPick/);
});

test('장의 선물 정책(H3)은 카드 종류를 고르고, 그 종류가 패에 없으면 유물 카드 · 무작위는 시드로 결정론적이다', () => {
    const full = { chapter: 4, cards: [{ id: 'relic', kind: 'relic' }, { id: 'prefix', kind: 'prefix' }, { id: 'enhance', kind: 'enhance' }] };
    const noGear = { chapter: 5, cards: [{ id: 'relic', kind: 'relic' }, { id: 'relic-2', kind: 'relic' }, { id: 'relic-3', kind: 'relic' }] };
    assert.equal(pickChapterPickCardId(full, 'skip'), CHAPTER_PICK_SKIP_ID);
    for (const kind of ['relic', 'prefix', 'enhance']) {
        assert.equal(pickChapterPickCardId(full, kind), kind);
        assert.equal(pickChapterPickCardId(noGear, kind), 'relic', `${kind}가 없으면 첫 유물 카드`);
    }
    assert.equal(pickChapterPickCardId({ chapter: 7, cards: [] }, 'relic'), CHAPTER_PICK_SKIP_ID, '패가 비면 넘긴다');
    const counts = new Map();
    for (let pickSeed = 0; pickSeed < 300; pickSeed += 1) {
        const id = pickChapterPickCardId(full, 'random', pickSeed);
        assert.equal(id, pickChapterPickCardId(full, 'random', pickSeed));
        counts.set(id, (counts.get(id) || 0) + 1);
    }
    assert.deepEqual([...counts.keys()].sort(), ['enhance', 'prefix', 'relic']);
    for (const n of counts.values()) assert.ok(n > 60, `고르게 나온다 ${[...counts.values()]}`);
});

test('장의 선물(H3): 기본 none은 흔적이 없고, skip은 고르기만 기록해 결과가 none과 같다 — 고르기는 행동 · 난수를 쓰지 않는다', async () => {
    // 한 회차(마왕 처치 → 계승)가 약 5,400행동이라 4 · 5 · 7장을 지나간다.
    const options = { seed: 7, maxSteps: 6000 };
    const none = await runNaturalPlay(options);
    assert.equal(none.chapterPick, undefined);
    assert.ok(none.runs.every((run) => run.chapterPicks === undefined));
    const skip = await runNaturalPlay({ ...options, chapterPick: 'skip' });
    assert.equal(skip.chapterPick, 'skip');
    const picks = skip.runs.flatMap((run) => run.chapterPicks);
    assert.ok(picks.length >= 3, JSON.stringify(picks));
    assert.ok(picks.every(([, chapter, kind]) => [4, 5, 7].includes(chapter) && kind === 'skip'), JSON.stringify(picks));
    const strip = ({ chapterPick: _policy, ...rest }) => ({ ...rest, runs: rest.runs.map(({ chapterPicks: _picks, ...run }) => run) });
    assert.deepEqual(strip(skip), strip(none));
    await assert.rejects(() => runNaturalPlay({ ...SHORT, chapterPick: 'best' }), /unknown chapterPick/);
});

test('이벤트 화면 관찰(H7): 틀을 가르고 숫자만 다른 글은 같은 정체다 — 회차 기록의 합이 맞는다', async () => {
    assert.equal(classifyEventFrame(null), null);
    assert.deepEqual(classifyEventFrame({ _chainId: 'lost_mage', _chainStep: 1, desc: 'x', choices: [] }), { kind: 'chain', key: 'chain:lost_mage:1' });
    assert.equal(classifyEventFrame({ isBoundedEncounter: true, boundedEncounterId: 'forest.a', desc: 'x', choices: [] }).key, 'bounded:forest.a');
    assert.equal(classifyEventFrame({ isCampfire: true, desc: 'd', choices: ['a', 'b'] }).kind, 'campfire');
    assert.equal(classifyEventFrame({ isScout: true, desc: 'd', choices: ['a'] }).kind, 'scout');
    assert.equal(classifyEventFrame({ isWanderingMerchant: true, desc: 'd', choices: [] }).key, 'merchant');
    const fallback = (gold) => classifyEventFrame({ source: 'cave', desc: `골드 ${gold}을 줍는다`, choices: ['줍는다'] });
    assert.equal(fallback(120).kind, 'fallback');
    assert.equal(fallback(120).key, fallback(4500).key, '레벨 비례 수치만 다른 같은 글');

    const result = await runNaturalPlay({ seed: 3, maxSteps: 3000 });
    const events = result.runs[0].events;
    const sum = (obj) => Object.values(obj).reduce((total, n) => total + n, 0);
    assert.ok(events.total > 0, JSON.stringify(events));
    assert.equal(sum(events.byKind), events.total);
    assert.equal(sum(events.firstByKind), events.firstAt.length);
    assert.ok(events.firstAt.length <= events.total);
    for (const [kind, n] of Object.entries(events.firstByKind)) assert.ok(n <= events.byKind[kind], kind);
    assert.ok(events.firstAt.every(([at], i, all) => i === 0 || at >= all[i - 1][0]), '시각 순서');
    assert.equal(result.runs[0].eventSeen, undefined, '내부 집합은 기록에 남기지 않는다');
});

test('연속 탐험 · 가방 여유 정책(H1)은 옵션이다 — 기본은 흔적이 없고, 켜면 결정론적이며 입력 · 연쇄 · 멈춤의 합이 맞는다', async () => {
    const off = await runNaturalPlay(SHORT);
    assert.equal(off.autoExplore, undefined);
    assert.equal(off.bagRoom, undefined);
    assert.ok(off.runs.every((run) => run.autoExplore === undefined), '기본 결과에는 연속 탐험 기록이 없다');
    // 가방이 찬 채로는 결과 카드가 접히지 않아 연쇄를 켤 수 없다(드라이버는 가방을 정리하지 않는다) — 가방 여유 정책과 함께 켠다.
    const ON = { ...SHORT, autoExplore: 'on', bagRoom: 'on' };
    const on = await runNaturalPlay(ON);
    assert.deepEqual(await runNaturalPlay(ON), on);
    assert.equal(on.autoExplore, 'on');
    assert.equal(on.stalled, null, JSON.stringify(on.stalled));
    for (const run of on.runs) {
        const record = run.autoExplore;
        const { inputs, late, chains, stops } = record;
        assert.ok(record.starts >= 1, '첫 전직 뒤 연쇄를 켠다');
        // 회차가 닫힐 때 열린 연쇄도 닫는다 — 켠 수 = 닫힌 연쇄 수 = 멈춤 수.
        assert.equal(chains.length, record.starts);
        assert.equal(Object.values(stops).reduce((a, b) => a + b, 0), chains.length);
        // 연쇄 길이의 합 = 연속 탐험이 낸 입력(탐험 + 일반 공격). 켜는 탭은 수동이다.
        assert.equal(chains.reduce((a, b) => a + b, 0), inputs.autoExplore + inputs.autoAttack + inputs.autoSkill);
        assert.ok(inputs.manualExplore >= record.starts);
        for (const key of Object.keys(inputs)) assert.ok(late[key] <= inputs[key], key);
        assert.equal(record.deathsInChain, 0, '연속 탐험은 한 번에 쓰러지는 적과만 싸운다');
    }
    const bag = await runNaturalPlay({ ...SHORT, bagRoom: 'on' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, bagRoom: 'on' }), bag);
    assert.equal(bag.bagRoom, 'on');
    assert.equal(bag.stalled, null, JSON.stringify(bag.stalled));
    // `tidy`는 `on`에 더해 소모품도 판다(종류마다 몇 개만 남긴다) — 결정론적이고 `on`과 다른 결과다.
    const tidy = await runNaturalPlay({ ...SHORT, bagRoom: 'tidy' });
    assert.deepEqual(await runNaturalPlay({ ...SHORT, bagRoom: 'tidy' }), tidy);
    assert.equal(tidy.bagRoom, 'tidy');
    assert.equal(tidy.stalled, null, JSON.stringify(tidy.stalled));
    await assert.rejects(() => runNaturalPlay({ ...SHORT, autoExplore: 'yes' }), /unknown autoExplore/);
    await assert.rejects(() => runNaturalPlay({ ...SHORT, bagRoom: 'yes' }), /unknown bagRoom/);
});

test('지도 걷기 정책(오버월드 2단계)은 옵션이다 — 기본은 흔적이 없고, 켜면 실제 걷기 전이로 결정론적이며 상자 · 미믹 · 조우의 합이 맞는다', async () => {
    const regions = [...BALANCE.FIELD_MAP_REGIONS];
    const off = await runNaturalPlay(SHORT);
    assert.equal(off.field, undefined);
    assert.ok(off.runs.every((run) => run.field === undefined), '기본 결과에는 지도 기록이 없다');

    const FOREST = { ...SHORT, maxSteps: 1500, field: 'forest' };
    const forest = await runNaturalPlay(FOREST);
    assert.deepEqual(await runNaturalPlay(FOREST), forest);
    assert.equal(forest.field, 'forest');
    assert.equal(forest.stalled, null, JSON.stringify(forest.stalled));
    const record = forest.runs[0].field;
    assert.equal(record.fallbacks, 0, '걷기가 막혀 탐험으로 넘어간 적이 없다');
    assert.ok(record.steps > 0 && record.encounters > 0 && record.chests > 0, JSON.stringify(record));
    assert.ok(record.clears >= 1, '꼭대기 마당에 닿아 클리어한다');
    assert.ok(record.mimicWins + record.mimicFlees + record.mimicDeaths <= record.mimics);
    assert.ok(record.mimicRareWins <= record.mimicWins);
    assert.ok(record.chestGold > 0 && record.goldEarned >= record.chestGold);
    assert.equal(record.autoSteps, 0, '자동 탐험을 켜지 않으면 자동 걸음이 없다');
    assert.ok(forest.runs.every((run) => run.combats > 0));

    // 3단계 전망 — 측정하는 동안만 지도 지역이 사냥 지역 전부이고, 끝나면 되돌린다.
    const ALL = { ...SHORT, maxSteps: 1500, field: 'all' };
    const all = await runNaturalPlay(ALL);
    assert.deepEqual([...BALANCE.FIELD_MAP_REGIONS], regions, '지도 지역 목록을 되돌린다');
    assert.deepEqual(await runNaturalPlay(ALL), all);
    assert.equal(all.runs[0].field.fallbacks, 0);
    assert.ok(all.runs[0].field.maps > record.maps, '모든 사냥 지역에서 걷는다');

    // 자동 탐험 — 클리어한 지역의 새 지도에서 켜고, 하루 횟수를 넘지 않는다(가짜 시계 1,500행동 ≈ 6시간 = 하루 안).
    const AUTO = { ...SHORT, maxSteps: 1500, field: 'forest', fieldAuto: 'on', bagRoom: 'tidy' };
    const auto = await runNaturalPlay(AUTO);
    assert.deepEqual(await runNaturalPlay(AUTO), auto);
    const autoRecord = auto.runs[0].field;
    assert.ok(autoRecord.autoRuns >= 1 && autoRecord.autoRuns <= BALANCE.FIELD_AUTO_RUNS_PER_DAY, JSON.stringify(autoRecord));
    assert.ok(autoRecord.autoSteps > 0 && autoRecord.autoSteps <= autoRecord.steps);
    assert.ok(autoRecord.lateAutoSteps <= autoRecord.lateSteps);
    // 하루 횟수를 다 쓴 뒤 끝난 자동 지도에서 출구로 걷는 걸음이 이어 가기와 진동하지 않는다(걸음 상한 → 탐험 대체 0).
    assert.equal(autoRecord.fallbacks, 0, JSON.stringify(autoRecord));
    for (const key of Object.keys(autoRecord.inputs)) assert.ok(autoRecord.late[key] <= autoRecord.inputs[key], key);
    // 측정 전용 `unlimited`는 하루 횟수를 지운다 — 같은 예산에서 `on`보다 적게 켜지 않는다.
    const unlimited = await runNaturalPlay({ ...AUTO, fieldAuto: 'unlimited' });
    assert.ok(unlimited.runs[0].field.autoRuns >= autoRecord.autoRuns);

    await assert.rejects(() => runNaturalPlay({ ...SHORT, field: 'yes' }), /unknown field/);
    await assert.rejects(() => runNaturalPlay({ ...SHORT, fieldAuto: 'on' }), /needs field/);
});

test('지도 갈래 · 첫 상자 정책(2026-11)은 옵션이다 — 기본은 고르지 않고, 켜면 결정론적이며 게임 난수를 쓰지 않는다', async () => {
    const ALL = { seed: 1, path: 'knight', maxSteps: 1500, field: 'all', bagRoom: 'tidy' };
    const base = await runNaturalPlay(ALL);
    assert.equal(base.mapTrait, undefined);
    assert.equal(base.firstChest, undefined);
    assert.equal(base.runs[0].field.traits, undefined, '고르지 않으면 흔적이 없다');
    assert.deepEqual(await runNaturalPlay({ ...ALL, mapTrait: 'plain', firstChest: 'on' }), base);

    for (const mapTrait of ['random', 'elite', 'chest', 'event', 'quiet']) {
        const run = await runNaturalPlay({ ...ALL, mapTrait });
        assert.deepEqual(await runNaturalPlay({ ...ALL, mapTrait }), run, mapTrait);
        assert.equal(run.mapTrait, mapTrait);
        assert.equal(run.stalled, null, JSON.stringify(run.stalled));
        assert.equal(run.runs[0].field.fallbacks, 0, mapTrait);
        const traits = run.runs[0].field.traits;
        const named = Object.keys(traits).filter((trait) => trait !== 'plain');
        if (mapTrait === 'random') assert.ok(named.length >= 2, JSON.stringify(traits));
        else assert.deepEqual(named, [mapTrait], `${mapTrait}: ${JSON.stringify(traits)}`);
    }

    // 첫 상자 — 끄면 이미 받은 계정으로 시작한다. 켠 쪽은 첫 유물 제안이 더 이르다.
    const off = await runNaturalPlay({ ...ALL, firstChest: 'off' });
    assert.equal(off.firstChest, 'off');
    const firstRelic = (result) => result.runs[0].moments.find(([, kind]) => kind === 'relic')?.[0];
    assert.ok(firstRelic(base) < firstRelic(off), `${firstRelic(base)} < ${firstRelic(off)}`);

    await assert.rejects(() => runNaturalPlay({ ...ALL, mapTrait: 'boss' }), /unknown mapTrait/);
    await assert.rejects(() => runNaturalPlay({ ...SHORT, mapTrait: 'chest' }), /needs field/);
    await assert.rejects(() => runNaturalPlay({ ...ALL, firstChest: 'maybe' }), /unknown firstChest/);
});

test('자동 걷기 정책(오버월드 3단계)은 옵션이다 — 끄면 흔적이 없고, 켜면 결정론적이며 지도를 다 돌고 걸음 · 멈춤의 합이 맞는다', async () => {
    const ALL = { seed: 1, path: 'knight', maxSteps: 1500, field: 'all', bagRoom: 'tidy' };
    const off = await runNaturalPlay(ALL);
    assert.equal(off.fieldWalkAuto, undefined);
    assert.equal(off.runs[0].field.walk, undefined, '끄면 자동 걷기 기록이 없다');

    const WALK = { ...ALL, fieldWalkAuto: 'on' };
    const walk = await runNaturalPlay(WALK);
    assert.deepEqual(await runNaturalPlay(WALK), walk);
    assert.equal(walk.fieldWalkAuto, 'on');
    assert.equal(walk.stalled, null, JSON.stringify(walk.stalled));
    const record = walk.runs[0].field;
    assert.equal(record.fallbacks, 0, JSON.stringify(record));
    assert.ok(record.walk.starts > 0 && record.walk.steps > 0, JSON.stringify(record.walk));
    assert.ok(record.walk.steps <= record.steps && record.walk.lateSteps <= record.walk.steps);
    assert.ok(record.walk.combat <= record.walk.encounters, '조우 중 자동으로 싸운 것은 조우 수를 넘지 않는다');
    const stops = Object.values(record.walk.stops).reduce((sum, value) => sum + value, 0);
    assert.ok(stops <= record.walk.starts, '멈춤은 시작보다 많지 않다');
    assert.ok((record.walk.stops.summit ?? 0) > 0, '지도를 다 돌고 꼭대기에서 멈춘다');
    assert.equal(record.walk.stops.chest, undefined, '상자 앞에서 멈추지 않는다');
    assert.ok(record.doorFights <= record.doorCards, '보스 문 도전은 문 카드 수를 넘지 않는다');

    await assert.rejects(() => runNaturalPlay({ ...SHORT, fieldWalkAuto: 'yes', field: 'all' }), /unknown fieldWalkAuto/);
    await assert.rejects(() => runNaturalPlay({ ...SHORT, fieldWalkAuto: 'on' }), /needs field/);
});

test('노드 지도 손 정책(v5 → v6, 2026-12)은 옵션이다 — 기본은 흔적이 없고, 실제 노드 걸음 · 마당 전이로 결정론적이며 끝나면 지도 지역 목록을 되돌린다', async () => {
    // v6부터 지도는 노드 지도뿐이다 — 지도를 켠 결과가 곧 노드 지도 측정이다(v5의 `mapShape: 'node'`와 같은 결과).
    const regions = [...BALANCE.FIELD_MAP_REGIONS];
    const ALL = { seed: 1, path: 'knight', maxSteps: 1500, field: 'all', bagRoom: 'tidy' };
    const node = await runNaturalPlay(ALL);
    assert.deepEqual(await runNaturalPlay(ALL), node);
    assert.equal(node.mapShape, undefined, '모양 설정은 없다');
    assert.deepEqual([node.nodePath, node.reclimb], [undefined, undefined], '기본 손 정책(상자 최대 · 다시 오르지 않음)은 흔적이 없다');
    assert.deepEqual(await runNaturalPlay({ ...ALL, nodePath: 'chest', reclimb: 'off' }), node, '기본값을 명시해도 같다');
    assert.equal(node.stalled, null, JSON.stringify(node.stalled));
    const record = node.runs[0].field;
    assert.equal(record.fallbacks, 0, JSON.stringify(record));
    assert.ok(record.summits > 0 && record.clears > 0 && record.chests > 0 && record.encounters > 0, JSON.stringify(record));
    assert.ok(record.exits > 0 && record.reclimbs === 0, '다시 오르기를 끄면 마당에서 출구로 나간다');
    assert.ok(record.clears <= record.summits, '클리어는 마당에 처음 닿을 때만이다');

    for (const nodePath of ['fight', 'random']) {
        const run = await runNaturalPlay({ ...ALL, nodePath });
        assert.deepEqual(await runNaturalPlay({ ...ALL, nodePath }), run, nodePath);
        assert.equal(run.nodePath, nodePath);
        assert.equal(run.stalled, null, nodePath);
        assert.equal(run.runs[0].field.fallbacks, 0, nodePath);
        assert.notDeepEqual(run.runs[0].field, record, `${nodePath}는 다른 길을 오른다`);
    }

    const reclimb = await runNaturalPlay({ ...ALL, reclimb: 'on' });
    assert.equal(reclimb.reclimb, 'on');
    assert.equal(reclimb.stalled, null);
    assert.ok(reclimb.runs[0].field.reclimbs > 0, JSON.stringify(reclimb.runs[0].field));

    // 오늘의 시련 — 마지막 지도는 마당의 문이 열려 있다. 노드 지도에서 판이 끝난다(막힘 없음).
    const trial = await runNaturalPlay({ seed: 1, jobPath: ['전사'], runs: 1, maxSteps: 4000, field: 'all', trialDay: '2026-12-01' });
    assert.ok(trial.trial.result, '시련 판이 끝난다');
    assert.deepEqual([...BALANCE.FIELD_MAP_REGIONS], regions, '지도 지역 목록을 되돌린다');

    await assert.rejects(() => runNaturalPlay({ ...ALL, nodePath: 'left' }), /unknown nodePath/);
    await assert.rejects(() => runNaturalPlay({ ...ALL, reclimb: 'always' }), /unknown reclimb/);
    await assert.rejects(() => runNaturalPlay({ ...SHORT, nodePath: 'fight' }), /nodePath · reclimb need field/);
    await assert.rejects(() => runNaturalPlay({ ...ALL, mapShape: 'grid' }), /mapShape was removed/, 'v6은 지도 모양을 고르지 않는다 — 넘기면 조용히 무시하지 않고 던진다');
    await assert.rejects(() => runNaturalPlay({ ...SHORT, reclimb: 'on' }), /nodePath · reclimb need field/);
});

test('새 전투 정책(FOREST_SLICE_SPEC §11)은 옵션이다 — 끄면 흔적이 없고, 켜면 결정론적으로 축복 · 무리 · 지킴이를 만난다', async () => {
    const base = { seed: 4, runs: 1, maxSteps: 1_500, field: 'all' };
    const off = await runNaturalPlay(base);
    assert.equal('slice' in off || 'slice' in off.runs[0].field, false);
    for (const slice of ['strongest', 'read']) {
        const run = await runNaturalPlay({ ...base, slice });
        assert.deepEqual(await runNaturalPlay({ ...base, slice }), run, slice);
        const tally = run.runs[0].field.slice;
        assert.ok(tally.blessings > 0 && tally.packs > 0 && tally.guardians > 0 && tally.fights > 0, JSON.stringify(tally));
        assert.ok(tally.guardianWins <= tally.guardians && tally.deaths <= run.runs[0].deaths);
        assert.equal(run.runs[0].field.fallbacks, 0, '걷기가 막히지 않는다');
    }
    await assert.rejects(runNaturalPlay({ ...base, slice: '모름' }), /unknown slice/);
    await assert.rejects(runNaturalPlay({ ...base, field: 'off', slice: 'read' }), /needs field/);
});

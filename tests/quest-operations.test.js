import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { getAdventureGuidance, getQuestTracker } from '../src/utils/adventureGuide.js';
import { getQuestBoardRecommendations } from '../src/utils/questOperations.js';
import { createQuestActions } from '../src/hooks/gameActions/questActions.js';
import { MAPS } from '../src/data/maps.js';
import { MSG } from '../src/data/messages.js';
import { QUESTS } from '../src/data/quests.js';
import { isMainStoryQuest } from '../src/data/storyChapters.js';
import { AT } from '../src/reducers/actionTypes.js';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { getProtocolDayKey } from '../src/utils/protocolCycle.js';
import QuestBoardPanel from '../src/components/tabs/QuestBoardPanel.tsx';
import { readControlPanelSource } from './helpers/controlPanelSource.mjs';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const runQuestAction = (player, invoke) => {
    let state = {
        ...INITIAL_STATE,
        player: {
            ...structuredClone(INITIAL_STATE.player),
            ...player,
            stats: {
                ...structuredClone(INITIAL_STATE.player.stats),
                ...(player.stats || {}),
            },
        },
        logs: [],
        syncStatus: 'synced',
    };
    const actions = createQuestActions({
        player: state.player,
        grave: null,
        dispatch: (action) => { state = gameReducer(state, action); },
        addLog: (type, text) => {
            state = gameReducer(state, {
                type: AT.ADD_LOG,
                payload: { type, text, id: `test-${state.logs.length}` },
            });
        },
    }, { emitUnlockedTitles: () => {} });

    invoke(actions);
    return state;
};

const SYSTEM_QUEST_TARGETS = new Set([
    'level', 'kills', 'explores', 'deaths', 'rests', 'crafts', 'synths',
    'bossKills', 'bountiesCompleted', 'discoveries', 'discoveryChains',
    'maxKillStreak', 'prestige', 'relicCount', 'abyssRecord', 'demonKingSlain',
    'escapes', 'signaturesDiscovered', 'signatureSetsCompleted', 'total_gold',
    'arcane', 'crusher', 'dual', 'fortress', 'lowHpWins',
]);

const getMapSpawnPool = (map) => new Set([
    ...(map.monsters || []),
    ...(map.bossMonsters || []),
    ...(typeof map.boss === 'string' ? [map.boss] : []),
]);

test('quest board surfaces story and build operations for a fresh run', () => {
    const player = {
        job: '전사',
        level: 8,
        loc: '시작의 마을',
        hp: 180,
        maxHp: 180,
        mp: 32,
        maxMp: 32,
        quests: [],
        relics: [{ effect: 'execute_bonus' }],
        equip: {
            weapon: { type: 'weapon', name: '양손검', val: 22, hands: 2, elem: '물리' },
            offhand: null,
        },
        stats: {
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을', '고요한 숲', '잊혀진 폐허'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    const featuredIds = board.featured.map((entry) => entry.quest.id);
    const featuredLanes = board.featured.map((entry) => entry.lane);

    assert.equal(board.featured[0].lane, 'story');
    assert.ok(featuredLanes.includes('build'));
    assert.ok(featuredIds.includes(68));
    assert.ok(board.featured.some((entry) => isMainStoryQuest(entry.quest)));
});

test('quest board does not offer static quests that already paid their reward', () => {
    const player = {
        job: '모험가',
        level: 1,
        loc: '시작의 마을',
        hp: 178,
        maxHp: 178,
        mp: 52,
        maxMp: 52,
        quests: [],
        relics: [],
        equip: { weapon: null, offhand: null },
        inv: [],
        stats: {
            claimedQuestIds: [80, 81],
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을', '고요한 숲'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    const visibleIds = [
        ...board.featured.map((entry) => entry.quest.id),
        ...board.backlog.map((entry) => entry.quest.id),
        ...board.locked.map((quest) => quest.id),
    ];

    assert.ok(!visibleIds.includes(80));
    assert.ok(!visibleIds.includes(81));
});

test('story missions unlock one chapter at a time even for a high-level player', () => {
    const player = {
        job: '모험가',
        level: 50,
        loc: '시작의 마을',
        hp: 500,
        maxHp: 500,
        mp: 200,
        maxMp: 200,
        quests: [],
        relics: [],
        equip: { weapon: null, offhand: null },
        inv: [],
        stats: {
            claimedQuestIds: [],
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    // Wave 128: 이야기 칸에는 곁가지 이야기를 여는 임무도 들어간다 — 본편 장만 센다(본편은 한 장씩 열린다).
    const availableStoryIds = [...board.featured, ...board.backlog]
        .filter((entry) => entry.lane === 'story' && isMainStoryQuest(entry.quest))
        .map((entry) => entry.quest.id);

    assert.deepEqual(availableStoryIds, [80]);
    assert.equal(board.featured[0].quest.id, 80);
    assert.ok(board.locked.some((quest) => quest.id === 81 && quest.lockLabel === '선행 이야기 필요'));
});

test('story mission data keeps the intended chapter sequence explicit', () => {
    // Wave 74: 중반 8장(207 ~ 214)이 82 → 84 · 83 → 85 사이에 들어갔다.
    const storySequence = [80, 81, 82, 207, 208, 209, 84, 83, 210, 211, 212, 213, 214, 85, 86, 87];
    const storyQuests = new Map(QUESTS.map((quest) => [quest.id, quest]));

    assert.equal(storyQuests.get(storySequence[0]).prerequisiteQuestId, undefined);
    for (let index = 1; index < storySequence.length; index += 1) {
        assert.equal(
            storyQuests.get(storySequence[index]).prerequisiteQuestId,
            storySequence[index - 1],
            `story quest ${storySequence[index]} should follow ${storySequence[index - 1]}`,
        );
    }
});

test('location exploration missions declare exact destinations and surface them as routes', () => {
    const expectedLocations = new Map([
        [80, '고요한 숲'],
        [81, '잊혀진 폐허'],
        [152, '에테르 폐허'],
        [153, '공허의 회랑'],
    ]);
    for (const [questId, location] of expectedLocations) {
        assert.equal(QUESTS.find((quest) => quest.id === questId)?.location, location);
    }

    const player = {
        job: '모험가', level: 5, loc: '시작의 마을', hp: 200, maxHp: 200,
        mp: 80, maxMp: 80, quests: [], relics: [], inv: [],
        equip: { weapon: null, offhand: null },
        stats: { claimedQuestIds: [80], exploresByLocation: {}, visitedMaps: ['시작의 마을'] },
    };
    const board = getQuestBoardRecommendations(player);
    const ruinsStory = [...board.featured, ...board.backlog]
        .find((entry) => entry.quest.id === 81);

    assert.deepEqual(ruinsStory.targetMaps, ['잊혀진 폐허']);
    assert.equal(ruinsStory.brief.route, '잊혀진 폐허');
    assert.equal(ruinsStory.planSteps[2].value, '잊혀진 폐허 진입');
});

test('location quests match an existing map, its spawn pool, and its entry level', () => {
    for (const quest of QUESTS.filter((entry) => entry.location)) {
        const map = MAPS[quest.location];
        assert.ok(map, `quest ${quest.id} location '${quest.location}' should exist`);

        if (!SYSTEM_QUEST_TARGETS.has(quest.target)) {
            assert.ok(
                getMapSpawnPool(map).has(quest.target),
                `quest ${quest.id} target '${quest.target}' should spawn in '${quest.location}'`,
            );
        }

        if (Number.isFinite(map.level)) {
            assert.ok(
                quest.minLv >= map.level,
                `quest ${quest.id} minLv ${quest.minLv} should reach '${quest.location}' at Lv${map.level}`,
            );
        }
    }
});

test('single-map monster quests unlock no earlier than one level before their route', () => {
    for (const quest of QUESTS.filter((entry) => !entry.location && !SYSTEM_QUEST_TARGETS.has(entry.target))) {
        const targetMaps = Object.entries(MAPS)
            .filter(([, map]) => getMapSpawnPool(map).has(quest.target));

        if (targetMaps.length !== 1) continue;
        const [mapName, map] = targetMaps[0];
        if (!Number.isFinite(map.level)) continue;

        assert.ok(
            quest.minLv >= map.level - 1,
            `quest ${quest.id} unlocks at Lv${quest.minLv}, too early for '${mapName}' at Lv${map.level}`,
        );
    }
});

test('late regional operations stay locked until their destination becomes reachable', () => {
    const catalog = QUESTS.filter((quest) => [146, 147, 148].includes(quest.id));
    const makePlayer = (level) => ({
        job: '모험가', level, loc: '시작의 마을', hp: 500, maxHp: 500,
        mp: 200, maxMp: 200, quests: [], relics: [], inv: [],
        equip: { weapon: null, offhand: null },
        stats: { claimedQuestIds: [], visitedMaps: ['시작의 마을'] },
    });

    const earlyBoard = getQuestBoardRecommendations(makePlayer(47), MAPS, catalog);
    assert.deepEqual(earlyBoard.featured, []);
    assert.deepEqual(earlyBoard.backlog, []);
    assert.deepEqual(earlyBoard.locked.map((quest) => quest.id), [146, 147, 148]);
    assert.ok(earlyBoard.locked.every((quest) => quest.lockLabel === '레벨 62 필요'));

    const reachableBoard = getQuestBoardRecommendations(makePlayer(62), MAPS, catalog);
    assert.deepEqual(
        [...reachableBoard.featured, ...reachableBoard.backlog]
            .map((entry) => entry.quest.id)
            .sort((left, right) => left - right),
        [146, 147, 148],
    );
    assert.deepEqual(reachableBoard.locked, []);
});

test('monster quest copy names the actual target', () => {
    for (const quest of QUESTS.filter((entry) => !SYSTEM_QUEST_TARGETS.has(entry.target))) {
        assert.ok(
            `${quest.title} ${quest.desc}`.includes(quest.target),
            `quest ${quest.id} copy should name target '${quest.target}'`,
        );
    }
});

test('quest descriptions that name a map use the same destination', () => {
    for (const quest of QUESTS) {
        const namedMaps = Object.keys(MAPS).filter((mapName) => quest.desc.includes(mapName));
        for (const mapName of namedMaps) {
            assert.equal(
                quest.location,
                mapName,
                `quest ${quest.id} description and destination should agree`,
            );
        }
    }
});

test('quest acceptance records the current destination exploration count as its baseline', () => {
    const player = {
        level: 5,
        loc: '시작의 마을',
        quests: [],
        stats: { claimedQuestIds: [80], exploresByLocation: { '잊혀진 폐허': 6 } },
    };
    const state = runQuestAction(player, (actions) => actions.acceptQuest(81));

    assert.deepEqual(state.player.quests, [{ id: 81, progress: 0, startExploreCount: 6 }]);
});

test('active location exploration guidance names the destination and remaining attempts', () => {
    const tracker = getQuestTracker({
        level: 5,
        loc: '고요한 숲',
        quests: [{ id: 81, progress: 4, startExploreCount: 0 }],
        stats: { exploresByLocation: { '잊혀진 폐허': 4 } },
    });

    assert.equal(tracker.routeLabel, '잊혀진 폐허');
    assert.equal(tracker.nextStep, '잊혀진 폐허 탐험 6번');
});

test('the next story chapter unlocks only after its prerequisite reward was claimed', () => {
    const player = {
        job: '모험가', level: 50, loc: '시작의 마을', hp: 500, maxHp: 500,
        mp: 200, maxMp: 200, quests: [], relics: [], inv: [],
        equip: { weapon: null, offhand: null },
        stats: { claimedQuestIds: [80], crafts: 0, bountiesCompleted: 0, visitedMaps: ['시작의 마을'] },
    };

    const board = getQuestBoardRecommendations(player);
    // Wave 128: 이야기 칸의 곁가지 이야기 임무는 빼고 본편 장만 센다. 받을 본편 장이 이야기 칸을 먼저 쓴다.
    const availableStoryIds = [...board.featured, ...board.backlog]
        .filter((entry) => entry.lane === 'story' && isMainStoryQuest(entry.quest))
        .map((entry) => entry.quest.id);

    assert.deepEqual(availableStoryIds, [81]);
    assert.equal(board.featured[0].quest.id, 81);
    assert.ok(board.locked.some((quest) => quest.id === 82 && quest.lockDetail.includes('폐허의 진실')));
});

test('beginner recommendations prefer a short hunt after the first story quest', () => {
    const player = {
        job: '모험가',
        level: 1,
        loc: '시작의 마을',
        hp: 178,
        maxHp: 178,
        mp: 52,
        maxMp: 52,
        quests: [],
        relics: [],
        equip: { weapon: null, offhand: null },
        inv: [],
        stats: {
            claimedQuestIds: [80],
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을', '고요한 숲'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    const spiderHunt = [...board.featured, ...board.backlog]
        .find((entry) => entry.quest.id === 110);

    assert.equal(board.featured[0].quest.id, 1);
    assert.equal(board.featured[0].quest.title, '슬라임 소탕');
    assert.equal(spiderHunt.lane, 'hunt');
    assert.equal(spiderHunt.meta.label, '토벌 임무');
    assert.equal(spiderHunt.brief.riskLabel, '안정');
});

test('cumulative combat missions use a global combat route instead of exploration copy', () => {
    const player = {
        job: '전사', level: 25, loc: '시작의 마을', hp: 320, maxHp: 320,
        mp: 90, maxMp: 90, quests: [], relics: [], inv: [],
        equip: { weapon: null, offhand: null },
        stats: { kills: 137, bossKills: 4, claimedQuestIds: [], visitedMaps: ['시작의 마을'] },
    };
    const catalog = QUESTS.filter((quest) => [91, 93].includes(quest.id));

    const board = getQuestBoardRecommendations(player, MAPS, catalog);
    const entries = [...board.featured, ...board.backlog];
    const killMission = entries.find((entry) => entry.quest.id === 91);
    const bossMission = entries.find((entry) => entry.quest.id === 93);

    assert.equal(killMission.lane, 'growth');
    assert.equal(killMission.brief.route, '모든 권역');
    assert.equal(killMission.planSteps[2].value, '누적 처치 500회 달성');
    assert.equal(bossMission.brief.route, '보스 권역');
    assert.equal(bossMission.planSteps[2].value, '보스 처치 10회 달성');
});

test('active cumulative combat guidance names the remaining combat goal', () => {
    const killTracker = getQuestTracker({
        level: 25,
        quests: [{ id: 91, progress: 137 }],
        stats: { kills: 137, bossKills: 4 },
    });
    const bossTracker = getQuestTracker({
        level: 25,
        quests: [{ id: 93, progress: 4 }],
        stats: { kills: 137, bossKills: 4 },
    });

    assert.equal(killTracker.routeLabel, '모든 권역');
    // 2026-10 Wave 61: `kills`는 보스 처치도 센다 — '일반 몬스터'라 부르던 문구를 MSG로 바로잡았다.
    assert.equal(killTracker.nextStep, MSG.QUEST_NEXT_STEP_KILLS(363));
    assert.equal(killTracker.returnLabel, '누적 토벌');
    assert.equal(bossTracker.routeLabel, '보스 권역');
    assert.equal(bossTracker.nextStep, '보스 6회 더 처치');
    assert.equal(bossTracker.returnLabel, '보스 토벌');
});

test('a regular monster quest is not treated as a boss quest just because its map has a boss', () => {
    const player = {
        job: '모험가', level: 1, loc: '시작의 마을', hp: 178, maxHp: 178,
        mp: 52, maxMp: 52, quests: [], relics: [], inv: [],
        equip: { weapon: null, offhand: null },
        stats: { crafts: 0, bountiesCompleted: 0, visitedMaps: [] },
    };
    const maps = {
        '시험 숲': { level: 1, monsters: ['거미떼'], boss: '거미 여왕', bossMonsters: ['거미 여왕'] },
    };
    const catalog = [
        { id: 9001, title: '거미 소탕', target: '거미떼', goal: 3, minLv: 1, reward: { exp: 20, gold: 20 } },
        { id: 9002, title: '거미 여왕', target: '거미 여왕', goal: 1, minLv: 1, reward: { exp: 40, gold: 40 } },
    ];

    const board = getQuestBoardRecommendations(player, maps, catalog);
    const entries = [...board.featured, ...board.backlog];

    assert.equal(entries.find((entry) => entry.quest.id === 9001).lane, 'hunt');
    assert.equal(entries.find((entry) => entry.quest.id === 9002).lane, 'boss');
});

test('quest action rejects direct re-accept of a completed static quest', () => {
    const player = {
        level: 1,
        loc: '시작의 마을',
        quests: [],
        stats: { claimedQuestIds: [80] },
    };
    const state = runQuestAction(player, (actions) => actions.acceptQuest(80));

    assert.deepEqual(state.player.quests, []);
    assert.equal(state.logs.length, 1);
    assert.deepEqual({ type: state.logs[0].type, text: state.logs[0].text }, { type: 'info', text: MSG.QUEST_ALREADY_COMPLETED });
});

test('quest action rejects direct acceptance of a locked story chapter', () => {
    const player = {
        level: 50,
        loc: '시작의 마을',
        quests: [],
        stats: { claimedQuestIds: [] },
    };
    const state = runQuestAction(player, (actions) => actions.acceptQuest(87));

    assert.deepEqual(state.player.quests, []);
    assert.equal(state.logs.length, 1);
    assert.deepEqual(
        { type: state.logs[0].type, text: state.logs[0].text },
        { type: 'info', text: MSG.QUEST_PREREQUISITE_REQUIRED('에테르의 균열') },
    );
});

test('quest action abandons an incomplete mission from the town board', () => {
    const player = {
        level: 2,
        loc: '시작의 마을',
        quests: [{ id: 110, progress: 2 }],
        stats: { claimedQuestIds: [80] },
    };
    const state = runQuestAction(player, (actions) => actions.abandonQuest(110));

    assert.deepEqual(state.player.quests, []);
    assert.deepEqual(
        { type: state.logs[0].type, text: state.logs[0].text },
        { type: 'event', text: MSG.QUEST_ABANDONED('거미떼 퇴치') },
    );
});

test('quest action protects a completed mission reward from abandonment', () => {
    const player = {
        level: 1,
        loc: '시작의 마을',
        quests: [{ id: 1, progress: 3 }],
        stats: {},
    };
    const state = runQuestAction(player, (actions) => actions.abandonQuest(1));

    assert.equal(state.player.quests.length, 1);
    assert.deepEqual(
        { type: state.logs[0].type, text: state.logs[0].text },
        { type: 'info', text: MSG.QUEST_ABANDON_REWARD_PENDING },
    );
});

test('quest action rejects abandonment outside a safe zone', () => {
    const player = {
        level: 2,
        loc: '고요한 숲',
        quests: [{ id: 110, progress: 2 }],
        stats: {},
    };
    const state = runQuestAction(player, (actions) => actions.abandonQuest(110));

    assert.equal(state.player.quests.length, 1);
    assert.deepEqual(
        { type: state.logs[0].type, text: state.logs[0].text },
        { type: 'error', text: MSG.QUEST_ABANDON_TOWN_ONLY },
    );
});

test('abandoning a bounty preserves its daily issuance limit', () => {
    const today = getProtocolDayKey(new Date());
    const player = {
        level: 2,
        loc: '시작의 마을',
        quests: [{
            id: 'bounty_test',
            title: '[현상수배] 슬라임 토벌',
            target: '슬라임',
            goal: 5,
            progress: 1,
            isBounty: true,
            reward: { exp: 20, gold: 20 },
        }],
        stats: { bountyDate: today, bountyIssued: true },
    };
    const state = runQuestAction(player, (actions) => actions.abandonQuest('bounty_test'));

    assert.deepEqual(state.player.quests, []);
    assert.equal(state.player.stats.bountyDate, today);
    assert.equal(state.player.stats.bountyIssued, true);
    assert.deepEqual(
        { type: state.logs[0].type, text: state.logs[0].text },
        { type: 'event', text: MSG.BOUNTY_ABANDONED },
    );
});

test('quest board featured operations include a town prep run plan', () => {
    const player = {
        job: '전사',
        level: 8,
        loc: '시작의 마을',
        hp: 70,
        maxHp: 180,
        mp: 32,
        maxMp: 32,
        quests: [],
        relics: [{ effect: 'execute_bonus' }],
        equip: {
            weapon: { type: 'weapon', name: '양손검', val: 22, hands: 2, elem: '물리' },
            offhand: null,
        },
        stats: {
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을', '고요한 숲', '잊혀진 폐허'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    const planSteps = board.featured[0].planSteps;

    assert.deepEqual(planSteps.map((step) => step.label), ['수락', '정비', '목표']);
    assert.equal(planSteps[0].value, '게시판에서 임무 수락');
    assert.equal(planSteps[1].value, '먼저 휴식해 회복');
    assert.match(planSteps[2].value, /(진입|달성|추적|확장|가동)/);
    assert.equal(board.featured[0].brief.riskLabel, '정비 필요');
    assert.match(board.featured[0].brief.extraction, /휴식/);
    assert.ok(board.featured[0].brief.tags.some((tag) => tag.label === '귀환'));
});

test('accepted quest entries retain operation brief metadata', () => {
    const player = {
        job: '전사',
        level: 8,
        loc: '시작의 마을',
        hp: 180,
        maxHp: 180,
        mp: 32,
        maxMp: 32,
        quests: [{ id: 68, progress: 0 }],
        relics: [{ effect: 'execute_bonus' }],
        equip: {
            weapon: { type: 'weapon', name: '양손검', val: 22, hands: 2, elem: '물리' },
            offhand: null,
        },
        inv: [],
        stats: {
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을', '고요한 숲', '잊혀진 폐허'],
        },
    };

    const board = getQuestBoardRecommendations(player);
    const active = board.activeEntries[0];

    assert.ok(active.brief.route);
    assert.match(active.brief.extraction, /(귀환|회수|점검|출발)/);
    assert.deepEqual(active.planSteps.map((step) => step.label), ['수락', '정비', '목표']);
});

test('adventure guidance references the top recommended operation when no quest is active', () => {
    const player = {
        job: '모험가',
        level: 4,
        loc: '시작의 마을',
        hp: 140,
        maxHp: 140,
        mp: 40,
        maxMp: 40,
        quests: [],
        relics: [],
        equip: {
            weapon: { type: 'weapon', name: '낡은 검', val: 8, hands: 1, elem: '물리' },
            offhand: null,
        },
        inv: [],
        stats: {
            crafts: 0,
            bountiesCompleted: 0,
            visitedMaps: ['시작의 마을'],
            exploreState: { sinceNarrativeEvent: 0, sinceDiscovery: 0, sinceRelic: 0, quietStreak: 0 },
        },
    };

    const board = getQuestBoardRecommendations(player);
    const guidance = getAdventureGuidance(player, { maxHp: 140, maxMp: 40 }, { type: 'safe' }, 'idle');

    // 2026-10 Wave 136: 추천 임무는 게시판이 그린다 — 마을 안내는 게시판 단추만 정하고 이유 문구를 싣지 않는다(원장 §150).
    assert.deepEqual(guidance, { primaryAction: { kind: 'open_quest_board' } });
    assert.ok(board.featured[0]?.quest?.title, '게시판의 추천 임무');
});

test('town quest shortcut opens the quest board focus panel, not only the progress tab', async () => {
    const source = await readControlPanelSource();

    assert.match(source, /testId:\s*'control-quests'/);
    assert.match(source, /actions\.setGameState\(GS\.QUEST_BOARD\)/);
    assert.doesNotMatch(source, /handleTabSelect\('quest'\)/);
});

test('safe-zone control grid exposes quest board and rest actions for guidance targets', async () => {
    const source = await readControlPanelSource();

    assert.match(source, /key:\s*'quests'/);
    assert.match(source, /testId:\s*'control-quests'/);
    assert.match(source, /actions\.setGameState\(GS\.QUEST_BOARD\)/);
    assert.match(source, /key:\s*'rest'/);
    assert.match(source, /testId:\s*'control-rest'/);
});

test('control panel renders active mission tracker from accepted quests', async () => {
    const source = await readControlPanelSource();

    assert.match(source, /getQuestTracker/);
    assert.match(source, /data-testid="control-mission-tracker"/);
    assert.match(source, /tracker\.nextStep/);
    assert.match(source, /tracker\.routeLabel/);
    assert.match(source, /tracker\.returnLabel/);
    assert.doesNotMatch(source, /tracker\.chips/);
    assert.match(source, /tracker\.progressPercent/);
});

// 2026-12 묶음 B: 카드마다 되풀이하던 이름표 표(목적지 · 위험 · 보상)는 아이콘 칩이고, 이름은 읽기 전용으로 남는다.
test('quest board shows destination, risk and reward as chips with readable names, for open and active missions alike', () => {
    const player = makePlayerFixture({ level: 5 });
    const { featured } = getQuestBoardRecommendations(player);
    const [first, second] = featured;
    const accepted = { ...player, quests: [{ id: first.quest.id, progress: 0 }] };
    const html = renderStatic(createElement(QuestBoardPanel, { player: accepted, actions: {}, setGameState: () => {} }));
    const readable = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const active = readable(html.slice(html.indexOf('data-testid="quest-board-active"')).split('</section>')[0]);
    const open = readable(html.slice(html.indexOf('data-testid="quest-featured-list"')).split('</section>')[0]);
    for (const [where, text, entry] of [['진행 중', active, first], ['추천', open, second]]) {
        for (const name of [MSG.QUEST_BOARD_DESTINATION, MSG.QUEST_BOARD_RISK, MSG.QUEST_BOARD_REWARD]) {
            assert.ok(text.includes(name), `${where}: 읽기 이름 ${name}`);
        }
        assert.ok(text.includes(entry.brief.route), `${where}: ${entry.brief.route}`);
        assert.ok(text.includes(entry.brief.riskLabel), `${where}: ${entry.brief.riskLabel}`);
    }
    assert.ok(active.includes(MSG.QUEST_BOARD_RETURN), '진행 중 임무는 돌아올 때를 말한다');
});

test('quest board folds missions that are not open yet, with one reason each', () => {
    const player = makePlayerFixture({ level: 1 });
    const { locked } = getQuestBoardRecommendations(player);
    assert.ok(locked.length > 0, '전제: 곧 열릴 임무가 있다');
    const html = renderStatic(createElement(QuestBoardPanel, { player, actions: {}, setGameState: () => {} }));
    const folded = html.slice(html.indexOf('data-testid="quest-board-locked"')).split('</details>')[0];
    assert.ok(!/<details[^>]*\sopen/.test(html), '처음에는 접혀 있다');
    const rows = folded.split('data-testid="quest-locked-row"').slice(1);
    assert.ok(rows.length > 0);
    for (const row of rows) {
        assert.equal(row.split('data-testid="quest-lock-reason"').length - 1, 1, '이유는 줄마다 하나');
        assert.ok(!row.includes('<button'), '받을 수 없는 임무에는 단추가 없다');
    }
});

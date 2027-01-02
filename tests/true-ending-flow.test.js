import test from 'node:test';
import { createElement } from 'react';
import { renderStatic } from './helpers/render.ts';
import TrueEndingScene from '../src/components/TrueEndingScene.tsx';
import { CONSTANTS } from '../src/data/constants.ts';
import { getTownPanorama } from '../src/data/townPanoramas.ts';
import PendingQuestRewardList from '../src/components/PendingQuestRewardList.tsx';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { DB } from '../src/data/db.ts';
import { createAscensionActions } from '../src/hooks/gameActions/ascensionActions.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { GS } from '../src/reducers/gameStates.ts';
import {
    DISTANT_PILLARS,
    ENDING_LINES,
    ENDING_LINE_DAWN,
    ENDING_LINE_GATE_CALLS,
    ENDING_LINE_PILLARS_OUT,
    getNextTrueEndingTimedStep,
    getTrueEndingSceneState,
    resolveTrueEndingBackAction,
} from '../src/utils/trueEndingPresentation.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const questProgress = await import('../src/utils/questProgress.ts');

const makeTrueEndingQuestState = () => {
    const player = structuredClone(INITIAL_STATE.player);
    return {
        ...structuredClone(INITIAL_STATE),
        gameState: GS.TRUE_ENDING,
        player: {
            ...player,
            level: 75,
            loc: '마왕성',
            quests: [{
                id: 87,
                progress: 1,
                title: '위조된 제목',
                reward: { gold: 1 },
                done: true,
                isBounty: false,
            }],
            stats: {
                ...player.stats,
                claimedQuestIds: [],
            },
            meta: {
                ...player.meta,
                prestigeRank: 3,
                endgame: {
                    ...player.meta.endgame,
                    lastEndgameReceiptKey: 'true-boss:87',
                    trueEndingSeen: true,
                },
            },
        },
    };
};

test('true ending timed narrative advances deterministically into a complete surface', () => {
    assert.equal(ENDING_LINES.length, 5);
    assert.deepEqual(getNextTrueEndingTimedStep(0), {
        delayMs: 1800,
        nextLineIndex: 1,
        revealState: 'narrative',
    });
    assert.deepEqual(getNextTrueEndingTimedStep(ENDING_LINES.length), {
        delayMs: 600,
        nextLineIndex: ENDING_LINES.length,
        revealState: 'complete',
    });
});

test('진 엔딩 배경은 글과 함께 간다 — 돌기둥이 꺼지는 줄 · 날이 밝는 줄 · 돌문이 부르는 줄이 그 문장이다', () => {
    assert.match(ENDING_LINES[ENDING_LINE_PILLARS_OUT], /돌기둥이 하나씩 빛을 거둡니다/);
    assert.match(ENDING_LINES[ENDING_LINE_DAWN], /죽음은 다시 한 번뿐/);
    assert.match(ENDING_LINES[ENDING_LINE_GATE_CALLS], /언덕의 돌기둥 하나가, 아직/);
    const states = Array.from({ length: ENDING_LINES.length + 1 }, (_, shown) => Object.values(getTrueEndingSceneState(shown)).join(' '));
    assert.deepEqual(states, [
        'lit night still', 'lit night still', 'lit night still', 'out night still', 'out dawn still', 'out dawn calling',
    ]);
});

test('진 엔딩 배경은 시작의 마을 전경이다 — 먼 돌기둥은 그림 안 · 휴대폰에 보이는 쪽에도 있고, 풀려난 빛은 꺼진 뒤에만 떠오른다', () => {
    const phoneLeftEdge = 43;
    assert.ok(DISTANT_PILLARS.every(({ x, y }) => x > 0 && x < 100 && y > 8 && y < 24), '산과 숲의 자리');
    assert.ok(DISTANT_PILLARS.filter(({ x }) => x > phoneLeftEdge).length >= 5);
    const render = (shownLines) => renderStatic(createElement(TrueEndingScene, { shownLines }));
    const before = render(0);
    const after = render(ENDING_LINES.length);
    assert.ok(before.includes(getTownPanorama(CONSTANTS.START_LOCATION)));
    assert.equal(before.split('data-testid="true-ending-pillar"').length - 1, DISTANT_PILLARS.length);
    assert.ok(before.includes('data-testid="town-gate-glow"'));
    assert.match(before, /<div data-testid="true-ending-scene"[^>]*aria-hidden="true"/);
    assert.ok(!before.includes('ambient-motes') && after.includes('ambient-motes'));
    // 새벽 층은 전경과 한 칸 안에 있다 — 칸이 갈라지면 그림과 섞이지 않고 덮기만 해서 화면이 뿌옇다.
    assert.match(before, /<div class="ae-town-gate-art"[^>]*><img [^>]*class="ae-ending-scene-art"[^>]*\/?>(?:<span data-dawn="\w+" class="ae-ending-dawn"><\/span>){3}<\/div>/);
});

test('platform back reveals an incomplete ending and consumes a completed ending', () => {
    assert.equal(resolveTrueEndingBackAction('narrative'), 'reveal_all');
    assert.equal(resolveTrueEndingBackAction('complete'), 'consume');
});

test('true ending eligibility uses canonical quest metadata and claimed ids', () => {
    assert.equal(typeof questProgress.getClaimableQuestEntries, 'function');
    if (typeof questProgress.getClaimableQuestEntries !== 'function') return;

    const state = makeTrueEndingQuestState();
    const canonicalQuest = DB.QUESTS.find((quest) => quest.id === 87);
    const entries = questProgress.getClaimableQuestEntries(state.player);

    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 87);
    assert.equal(entries[0].quest, canonicalQuest);
    assert.equal(entries[0].progress, 1);

    const claimedState = makeTrueEndingQuestState();
    claimedState.player.stats.claimedQuestIds = ['87'];
    assert.deepEqual(questProgress.getClaimableQuestEntries(claimedState.player), []);
});

// 2026-10 Wave 108 (소유자 결정 "계승하면 임무 · 이야기도 처음부터"): 수령은 계승 전에 받고, 새 여정에서는 수령 기록이 빈다.
test('true ending blocks ASCEND until the pending quest is claimed, then starts New Game+ with a fresh quest ledger', () => {
    const state = makeTrueEndingQuestState();
    const ascend = {
        type: AT.ASCEND,
        payload: {
            expectedPrestigeRank: 3,
            sourceReceiptKey: 'true-boss:87',
        },
    };

    const blocked = gameReducer(state, ascend);
    assert.equal(blocked, state);

    const claimed = gameReducer(state, {
        type: AT.CLAIM_QUEST_REWARD,
        payload: { questId: 87 },
    });
    assert.equal(claimed.player.quests.some((quest) => quest.id === 87), false);
    assert.ok(claimed.player.stats.claimedQuestIds.includes(87));
    assert.ok(claimed.player.inv.some((item) => item.name === '성검 에테르니아'));

    const replayed = gameReducer(claimed, {
        type: AT.CLAIM_QUEST_REWARD,
        payload: { questId: 87 },
    });
    assert.equal(replayed, claimed);

    const ascended = gameReducer(claimed, ascend);
    assert.equal(ascended.gameState, GS.IDLE);
    assert.equal(ascended.player.meta.prestigeRank, 4);
    assert.equal(ascended.player.meta.endgame.trueEndingSeen, true);
    assert.equal(ascended.player.meta.endgame.lastEndgameReceiptKey, 'true-boss:87');
    assert.deepEqual(ascended.player.stats.claimedQuestIds, []);
    assert.equal(ascended.player.quests.some((quest) => quest.id === 87), false);
});

test('true ending confirmation does not dispatch or log while a quest reward is pending', () => {
    const state = makeTrueEndingQuestState();
    const dispatched = [];
    const logs = [];
    const actions = createAscensionActions({
        player: state.player,
        gameState: state.gameState,
        dispatch: (action) => dispatched.push(action),
        addLog: (type, text) => logs.push({ type, text }),
    });

    actions.confirmAscension();

    assert.deepEqual(dispatched, []);
    assert.deepEqual(logs, []);
});

test('true ending source exposes immediate skip, reduced-motion, safe-area and one-shot controls', async () => {
    const source = await readFile(path.join(ROOT, 'src/components/TrueEndingScreen.tsx'), 'utf8');

    assert.doesNotMatch(source, /Math\.random/);
    assert.match(source, /useReducedMotion\(\)/);
    assert.match(source, /data-testid="true-ending-skip"/);
    assert.match(source, /revealAll/);
    assert.match(source, /usePlatformBackHandler\(true,[\s\S]*500\)/);
    assert.match(source, /confirmationAcceptedRef/);
    assert.match(source, /h-\[100dvh\]/);
    assert.match(source, /overflow-y-auto/);
    assert.match(source, /overflow-x-hidden/);
    assert.match(source, /min-h-\[44px\]/);
    assert.match(source, /--aether-safe-area-top/);
    assert.match(source, /--aether-safe-area-bottom/);
    assert.match(source, /true-ending-pending-quests/);
    const rewards = renderStatic(createElement(PendingQuestRewardList, {
        entries: questProgress.getClaimableQuestEntries(makeTrueEndingQuestState().player), testIdPrefix: 'true-ending',
    }));
    assert.match(rewards, /data-testid="true-ending-claim-quest-87"/);
    assert.match(rewards, /aria-label="세계의 끝 보상 받기"/);
    assert.match(source, /true-ending-continue/);
    assert.match(source, /completeQuest/);
    assert.match(source, /cancelAscension/);
});

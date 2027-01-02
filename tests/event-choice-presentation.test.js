import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildCampfireEvent } from '../src/utils/campfireEvent.js';
import { buildScoutEvent } from '../src/utils/scoutEvents.js';
import { buildBossChallengeEvent } from '../src/utils/bossGauge.js';
import { BOUNDED_ENCOUNTERS } from '../src/data/boundedEncounters.js';
import { buildBoundedEncounterEvent } from '../src/utils/boundedEncounterEvent.js';
import { EVENT_CHAINS } from '../src/data/eventChains.js';
import {
    formatEventText,
    getEventChoicePreview,
    getEventPanelCopy,
    getEventPreviewPieces,
} from '../src/utils/eventPresentation.js';
import { MSG } from '../src/data/messages.js';
import { STRUCTURED_FALLBACK_HIDDEN_EVENTS, STRUCTURED_FALLBACK_TRANSACTIONS } from '../src/data/structuredFallbackEvents.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const readSrc = (relativePath) => readFile(path.join(ROOT, relativePath), 'utf8');

test('event text converts internal stat and reward units into player language', () => {
    assert.equal(
        formatEventText('보상 (+50EXP +200G), 피해 -30HP, 회복 +12MP, ATK +3, DEF +2'),
        '보상 (경험 +50 골드 +200), 피해 생명 -30, 회복 기력 +12, 공격력 +3, 방어력 +2',
    );
    assert.equal(formatEventText('내기 수락 (500G)'), '내기 수락 (골드 500)');
    assert.equal(formatEventText('Lv. 12'), '레벨 12');
});

test('event heading reflects the current encounter without exposing internal event labels', () => {
    assert.deepEqual(getEventPanelCopy({}), { title: '뜻밖의 조우', kind: '조우' });
    assert.deepEqual(getEventPanelCopy({ isCampfire: true }), { title: '모닥불 앞에서', kind: '휴식처' });
    assert.deepEqual(getEventPanelCopy({ isScout: true }), { title: '앞길 정찰', kind: '정찰' });
    assert.deepEqual(
        getEventPanelCopy({ isBossGaugeChallenge: true, bossName: '호수의 수호신' }),
        { title: '호수의 수호신의 흔적', kind: '보스' },
    );
    assert.deepEqual(
        getEventPanelCopy({ _chainId: 'ancient_prophecy', title: '예언의 돌판' }),
        { title: '예언의 돌판', kind: '이야기' },
    );
});

test('ordinary events reveal useful outcome categories without disclosing exact hidden results', () => {
    const event = {
        choices: ['조사한다', '숨을 고른다', '억지로 연다', '지나친다'],
        outcomes: [
            { choiceIndex: 0, gold: 40 },
            { choiceIndex: 1, hp: 20, mp: 10 },
            { choiceIndex: 2, hp: -30 },
            { choiceIndex: 3 },
        ],
    };

    assert.deepEqual(getEventChoicePreview(event, 0), { text: '보상 가능', tone: 'reward' });
    assert.deepEqual(getEventChoicePreview(event, 1), { text: '회복 가능', tone: 'recovery' });
    assert.deepEqual(getEventChoicePreview(event, 2), { text: '생명 손실 위험', tone: 'danger' });
    assert.deepEqual(getEventChoicePreview(event, 3), { text: '결과는 선택 뒤에 드러남', tone: 'unknown' });
});

test('확장 어휘 결과(정예/상태이상/유물/버프)는 선택 전에 위험과 보상이 읽힌다', () => {
    const event = {
        choices: ['정면으로 맞선다', '실선을 끊는다', '봉인을 연다', '저울에 올라선다'],
        outcomes: [
            { choiceIndex: 0, elite: true },
            { choiceIndex: 1, gold: 260, hp: -18, status: { id: 'bleed', turns: 2 } },
            { choiceIndex: 2, gold: 180, relic: { count: 1 } },
            { choiceIndex: 3, buff: { atkMult: 1.2, turns: 5 } },
        ],
    };

    assert.deepEqual(getEventChoicePreview(event, 0), { text: '정예 전투로 이어짐', tone: 'danger' });
    // 2026-10: 이 결과는 생명도 18 잃는다 — 상태이상 줄이 위험 판정보다 먼저 반환하던 동안 생명 손실이 빠졌다.
    assert.deepEqual(getEventChoicePreview(event, 1), { text: '보상 가능 · 상태이상 위험 · 생명 손실 위험', tone: 'danger' });
    assert.deepEqual(getEventChoicePreview(event, 2), { text: '유물 선택지가 열림', tone: 'reward' });
    assert.deepEqual(getEventChoicePreview(event, 3), { text: '다음 전투 강화', tone: 'reward' });
});

test('known campfire, scout, and boss rules are explained before commitment', () => {
    const campfire = buildCampfireEvent({ maxHp: 200, maxMp: 100 });
    assert.deepEqual(getEventChoicePreview(campfire, 0), { text: '생명 +80 · 기력 +40', tone: 'recovery' });
    assert.match(getEventChoicePreview(campfire, 1).text, /다음 전투 공격력 \+\d+% · \d+턴/);

    const scout = buildScoutEvent({ stats: {} }, { type: 'dungeon' }, () => 0.99);
    assert.deepEqual(getEventChoicePreview(scout, 0), { text: '전투 확정 · 처치 보상 증가', tone: 'reward' });
    assert.deepEqual(getEventChoicePreview(scout, 1), { text: '전투 없이 이변과 유물 발견', tone: 'story' });

    const boss = buildBossChallengeEvent('호수의 수호신');
    assert.deepEqual(getEventChoicePreview(boss, 0), { text: '호수의 수호신 전투 시작', tone: 'danger' });
    // 어긋남 점검 결함 6: 회피는 탐험 BOSS_GAUGE_EVADE_EXPLORES(5)번 동안 카드를 띄우지 않는다 — 미리보기가 그 수를 말한다.
    assert.deepEqual(getEventChoicePreview(boss, 1), { text: '이번에는 물러남 · 탐험 5번 동안 다시 묻지 않음', tone: 'unknown' });
});

test('bounded events show their region-incident title and exact canonical trade-offs', () => {
    const event = buildBoundedEncounterEvent(BOUNDED_ENCOUNTERS[0], 7);
    assert.deepEqual(getEventPanelCopy(event), { title: '돌기둥의 속삭임', kind: '지역 사건' });
    assert.deepEqual(getEventChoicePreview(event, 0), {
        text: '기력 10을 들여 다음 전투의 방어를 단단히 합니다.',
        tone: 'story',
    });
    assert.deepEqual(getEventChoicePreview(event, 1), {
        text: '생명 8을 감수하고 골드 60을 바로 챙깁니다.',
        tone: 'danger',
    });
});

test('new signature and boss-history encounters keep canonical presentation copy and tones', () => {
    const signature = BOUNDED_ENCOUNTERS.find((entry) => entry.id === 'forest-engraved-echo');
    const signatureEvent = buildBoundedEncounterEvent(signature, 7);
    assert.deepEqual(getEventPanelCopy(signatureEvent), { title: '각인의 메아리', kind: '지역 사건' });
    assert.deepEqual(getEventChoicePreview(signatureEvent, 0), {
        text: '기력 10을 들여 다음 전투의 공격과 방어를 함께 다듬습니다.',
        tone: 'story',
    });
    assert.deepEqual(getEventChoicePreview(signatureEvent, 1), {
        text: '생명 8을 감수하고 강화 재료 1개를 확보합니다.',
        tone: 'danger',
    });

    const waterway = BOUNDED_ENCOUNTERS.find((entry) => entry.id === 'plain-guardian-waterway');
    const waterwayEvent = buildBoundedEncounterEvent(waterway, 7);
    assert.deepEqual(getEventPanelCopy(waterwayEvent), { title: '메마른 수로의 잔향', kind: '지역 사건' });
    assert.deepEqual(getEventChoicePreview(waterwayEvent, 0), {
        text: '기력 10을 들여 생명 18을 회복합니다.',
        tone: 'story',
    });
    assert.deepEqual(getEventChoicePreview(waterwayEvent, 1), {
        text: '생명 8을 감수하고 골드 70을 찾아냅니다.',
        tone: 'danger',
    });
});

test('story-chain previews describe progression and reward type without exposing outcome prose', () => {
    const chainEvent = {
        _chainId: 'dragon_legacy',
        choices: ['받는다', '거절한다'],
        outcomes: [
            { type: 'chain_advance', reward: { type: 'relic' }, log: '숨겨진 결말' },
            { type: 'chain_advance_fail', reward: null, log: '또 다른 결말' },
        ],
    };

    assert.deepEqual(getEventChoicePreview(chainEvent, 0), { text: '이야기 진행 · 유물 보상', tone: 'reward' });
    // 2026-10: 실패 선택은 체인을 'failed'로 닫는다(갈래가 없다) — "흐름이 달라질 수 있음"은 거짓이었다.
    assert.deepEqual(getEventChoicePreview(chainEvent, 1), { text: '이야기가 여기서 끝남 · 이번 여정에서는 다시 이어지지 않음', tone: 'danger' });
});

test('story-chain gold costs are exact danger previews while positive gold remains a reward', () => {
    const eventFor = (chainId, step) => {
        const chain = EVENT_CHAINS.find((candidate) => candidate.id === chainId);
        const stepData = chain.steps.find((candidate) => candidate.step === step);
        return { ...stepData.event, _chainId: chainId, _chainStep: step };
    };

    // Wave 128: 최후의 영웅 0단계(치료비 300)는 임무로 연다 — 남은 이야기 골드 지불은 그림자 길드 1단계다.
    assert.deepEqual(getEventChoicePreview(eventFor('shadow_guild', 1), 0), {
        text: '이야기 진행 · 골드 2000 소모 · 상인의 인장 획득',
        tone: 'danger',
    });
    assert.deepEqual(getEventChoicePreview(eventFor('shadow_guild', 2), 1), {
        text: '이야기 진행 · 골드 보상',
        tone: 'reward',
    });
});

test('event screen and result log keep the same natural player vocabulary', async () => {
    const [panel, actions, smokeInjector, messages] = await Promise.all([
        // 선택지 카드는 사건 화면과 지도 위 사건이 같이 쓰는 부품이다(2026-12) — 두 파일을 함께 본다
        Promise.all([readSrc('src/components/EventPanel.tsx'), readSrc('src/components/event/EventChoices.tsx')]).then((sources) => sources.join('\n')),
        readSrc('src/hooks/gameActions/eventActions.ts'),
        readSrc('src/hooks/useGameTestApi.ts'),
        readSrc('src/data/messages.ts'),
    ]);

    assert.match(panel, /getEventChoicePreview/);
    assert.doesNotMatch(panel, /Decision Window|>Event<|>Prompt<|Choice \{idx \+ 1\}|>\s*Commit\s*</);

    assert.match(actions, /formatEventText\(selectedOutcome\.log/);
    // 2026-09 Wave 3 I4: 문구 자체는 MSG로 옮겼다 — 훅은 MSG를 부르고, 문장은 messages.ts에 있다.
    assert.match(actions, /MSG\.CHAIN_REWARD_STAT_BONUS\(parts\)/);
    assert.match(messages, /CHAIN_REWARD_STAT_BONUS: \(parts: string\) => `이야기 보상 · \$\{parts\}`/);
    assert.doesNotMatch(actions, /`ATK \+|`DEF \+|`HP \+|`MP \+|\[체인 보상\]/);
    assert.doesNotMatch(smokeInjector, /\[TEST EVENT\]/);
});

// 2026-12 화면 정리 C(소유자 "더 깔끔하고 명료해야 해"): 이름표를 걷고 선택지 카드 = 결과 아이콘 + 제목 + 칩.
//   걷은 이름표가 하던 말은 카드의 읽기 이름이 그대로 한다.
const renderPanel = async (currentEvent, props = {}) => {
    const [{ default: EventPanel }, { renderStatic }, React] = await Promise.all([
        import('../src/components/EventPanel.tsx'), import('./helpers/render.ts'), import('react'),
    ]);
    return renderStatic(React.createElement(EventPanel, { currentEvent, actions: {}, ...props }));
};
const textOf = (html) => html.replace(/<span class="sr-only">[\s\S]*?<\/span>/gu, '').replace(/<[^>]*>/gu, '|').replace(/\|+/gu, '|');
const cardOf = (html, index) => {
    const at = html.indexOf(`data-testid="event-choice-${index}"`);
    return html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at));
};
const ariaOf = (card) => card.match(/aria-label="([^"]*)"/u)?.[1];

test('화면에는 이름표가 없고, 카드의 읽기 이름이 순서 · 제목 · 예상 결과를 말한다', async () => {
    const event = {
        title: '길가의 상자', desc: '수상한 상자가 있다.', choices: ['상자를 연다', '지나간다'],
        outcomes: [{ choiceIndex: 0, gold: 120, hp: -10, log: '' }, { choiceIndex: 1, log: '' }],
    };
    const html = await renderPanel(event);
    const text = textOf(html);
    assert.doesNotMatch(text, /탐험 중 마주친 일|지금 상황|어떤 길을|선택 \d|예상 결과/u);
    assert.ok(text.includes('수상한 상자가 있다.') && text.includes('|상자를 연다|') && text.includes('|지나간다|'), '글은 그대로 있다');
    event.choices.forEach((title, index) => {
        const aria = ariaOf(cardOf(html, index));
        const preview = getEventChoicePreview(event, index);
        assert.ok(aria.startsWith(`선택 ${index + 1} · ${title} · 예상 결과 · ${preview.text}`), aria);
    });
    assert.ok(html.includes(`role="group" aria-label="${MSG.EVENT_CHOICES_ARIA}"`), '선택지 묶음의 읽기 이름');
});

test('짧은 결과는 칩이고 이어 읽으면 미리보기 문구 그대로다 — 문장은 칩으로 쪼개지 않는다', () => {
    const preview = { text: '이야기 진행 · 골드 2000 소모 · 상인의 인장 획득', tone: 'danger' };
    const pieces = getEventPreviewPieces(preview);
    assert.equal(pieces.map((piece) => piece.text).join(' · '), preview.text);
    assert.deepEqual(pieces.map((piece) => piece.text), ['이야기 진행', '골드 2000 소모', '상인의 인장 획득']);
    assert.equal(pieces[1].tone, 'danger', '치르는 것은 위험 색이다');
    assert.notEqual(pieces[2].tone, 'danger', '얻는 것은 위험 색이 아니다');
    // 조건이 붙은 결과는 칩으로 떼면 뜻이 바뀐다('이기면 골드 1000'의 판돈이 얻는 것으로 읽힌다).
    const wager = Object.values(STRUCTURED_FALLBACK_TRANSACTIONS).map((entry) => entry.preview).filter((text) => text.includes('이기면'));
    assert.ok(wager.length > 0, '실제 내기 문구');
    for (const text of [...wager, ...STRUCTURED_FALLBACK_HIDDEN_EVENTS.map((entry) => entry.preview), '어떤 결과가 나올지 알 수 없습니다. 골드를 얻거나 잃을 수 있습니다.', '생명이 12 필요하지만 지금은 5뿐입니다. 회복한 뒤 다시 고르세요.']) {
        assert.equal(getEventPreviewPieces({ text, tone: 'unknown' }), null, text);
    }
});

test('거부 안내 · 결과를 숨긴 선택지는 말줄임 없는 온전한 문장으로 보인다', async () => {
    const refusal = MSG.EVENT_CHOICE_RESOURCE_SHORT('골드', 300, 12);
    const event = {
        title: '노점', desc: '노점이 있다.', choices: ['산다', '지나간다'],
        outcomes: [{ choiceIndex: 0, gold: -300, log: '' }, { choiceIndex: 1, log: '' }],
        choiceFeedback: { choiceIndex: 0, text: refusal },
    };
    const refused = cardOf(await renderPanel(event), 0);
    assert.ok(textOf(refused).includes(`|${refusal}|`), textOf(refused));
    assert.doesNotMatch(refused, /\btruncate\b|line-clamp/u);
    assert.ok(ariaOf(refused).includes(refusal));

    for (const hidden of STRUCTURED_FALLBACK_HIDDEN_EVENTS) {
        const gamble = { ...hidden.event, source: 'fallback', choices: [...hidden.event.choices], outcomes: [...hidden.event.outcomes] };
        const html = await renderPanel(gamble);
        gamble.choices.forEach((_choice, index) => {
            const card = cardOf(html, index);
            const { text } = getEventChoicePreview(gamble, index);
            assert.ok(textOf(card).includes(text), `${hidden.id}: ${text}`);
            assert.doesNotMatch(card, /\btruncate\b|line-clamp|event-choice-stakes/u);
        });
    }
});

test('사건 화면 위쪽은 큰 삽화다 — 이야기 단계는 그 장면, 그 밖의 사건은 지역 그림 (2026-12 V4)', async () => {
    const [{ default: EventPanel }, { renderStatic }, React, controlPanel] = await Promise.all([
        import('../src/components/EventPanel.tsx'),
        import('./helpers/render.ts'),
        import('react'),
        readSrc('src/components/ControlPanel.tsx'),
    ]);
    const render = (currentEvent, location) => renderStatic(React.createElement(EventPanel, { currentEvent, location, actions: {} }));
    const plain = { title: '길가의 상자', desc: '수상한 상자가 있다.', choices: ['연다', '지나간다'], outcomes: [] };

    const region = render(plain, '수정 동굴');
    assert.match(region, /data-testid="event-scene-art"[^>]*data-scene-kind="region"[^>]*data-scene-key="crystal-cave"/);
    assert.match(region, /src="\/assets\/scenes\/region\/crystal-cave\.webp"/);
    // 삽화는 본문 · 선택지 앞이다.
    assert.ok(region.indexOf('event-scene-art') < region.indexOf('event-situation'));
    assert.ok(region.indexOf('event-situation') < region.indexOf('event-choice-list'));

    const chain = EVENT_CHAINS.find((entry) => entry.id === 'lost_wizard');
    const step = chain.steps.find((entry) => entry.step === 1);
    const story = render({ ...step.event, _chainId: 'lost_wizard', _chainStep: 1 }, '수정 동굴');
    assert.match(story, /data-scene-kind="story"[^>]*data-scene-key="lost_wizard-1"/);
    assert.match(story, /src="\/assets\/scenes\/story\/lost_wizard-1\.webp"/);

    // 모르는 지역(길 잃은 여행의 자리표시 이름)은 지역 그림이 없다.
    assert.doesNotMatch(render(plain, '???'), /event-scene-art/);
    // Wave 62 (원장 §61.2 A10): 길 잃은 여행이면 자리표시 이름이 넘어간다(utils/challengeRules.ts).
    assert.match(controlPanel, /<EventPanel[\s\S]*?location=\{getVisibleLocationName\(player, player\.loc\)\}/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MSG } from '../src/data/messages.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import IntroScreen from '../src/components/IntroScreen.tsx';
import { getFirstVisitReward } from '../src/utils/exploreUtils.js';
import { readControlPanelSource } from './helpers/controlPanelSource.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

test('first-play surfaces use player-facing Korean labels', async () => {
    const [controlPanel, dashboard, mapNavigator, returnBriefing, jobChangePanel, classCard, classPresentation, messages] = await Promise.all([
        readControlPanelSource(),
        readSrc('src/components/Dashboard.tsx'),
        readSrc('src/components/MapNavigator.tsx'),
        readSrc('src/components/ReturnBriefingCard.tsx'),
        readSrc('src/components/tabs/JobChangePanel.tsx'),
        readSrc('src/components/ClassCard.tsx'),
        readSrc('src/utils/classPresentation.ts'),
        readSrc('src/data/messages.ts'),
    ]);

    assert.match(controlPanel, /현재 임무/);
    assert.match(controlPanel, /다음 행동/);
    assert.match(controlPanel, /이동 경로/);
    assert.doesNotMatch(controlPanel, />\s*(Mission|Route Map|Recommended|CANCEL|NEXT)\s*</);

    assert.match(controlPanel, /testId: 'control-rest'[^]*label: '휴식'/);
    assert.match(controlPanel, /testId: 'control-class'[^]*label: '전직'/);
    assert.match(controlPanel, /testId: 'control-quests'[^]*label: '임무'/);
    assert.match(controlPanel, /testId: 'control-craft'[^]*label: '제작'/);
    assert.match(dashboard, /<span>다시 시작<\/span>/);
    assert.match(dashboard, /<span>현재 여정 다시 시작<\/span>/);
    // 2026-10 Wave 109: 보존 · 새로 시작 목록은 사망의 표(JOURNEY_RESET_SURFACE)에서 그린다 — 실제 전이 대조는 journey-surface-copy-contract.
    assert.match(dashboard, /MSG\.MENU_RESET_PRESERVED\(getJourneySurfaceText\('death', 'kept'\)\)/);
    assert.match(dashboard, /<span>취소<\/span>/);

    assert.match(mapNavigator, /세계 지도/);
    assert.match(mapNavigator, /전체 경로/);
    assert.match(mapNavigator, /지역 이야기/);
    assert.match(mapNavigator, /data-testid="map-navigator"/);
    // 2026-10 Wave 61: 띠의 레벨 범위는 실제 지역에서 세어 MSG로 그린다(고정 '레벨 1~10'은 Lv15 쉼터를 품고 있었다).
    assert.match(messages, /MAP_BAND_LEVEL_RANGE: [^]*?`레벨 \$\{minLevel\}~\$\{maxLevel\}`/);
    assert.doesNotMatch(mapNavigator, />\s*(Atlas Map|Current Position|World Routes|Area Lore)\s*</);
    assert.doesNotMatch(mapNavigator, /`Lv\.\$\{|\}G<\/span>/);


    assert.match(returnBriefing, /다시 만난 모험가에게/);
    assert.match(messages, /RETURN_BRIEFING_STATUS_LABEL: '현재 상태'/);
    assert.match(messages, /RETURN_BRIEFING_DAILY_LABEL: '오늘의 진행'/);
    assert.match(messages, /RETURN_BRIEFING_REWARDS_LABEL: '받을 임무 보상'/);

    for (const label of ['성장 갈림길', '전직 선택', '현재 직업', '가지 선택', '가방']) {
        assert.match(jobChangePanel, new RegExp(label));
    }
    for (const label of ['전직 가능', '대표 기술', '사용 기술', '다음 계보']) {
        assert.match(`${classCard}\n${jobChangePanel}`, new RegExp(label));
    }
    assert.match(classPresentation, /매우 높음/);
    assert.doesNotMatch(jobChangePanel, /Class Circuit|Class Advancement|Current Class|MAXIMUM POTENTIAL|archiveLabel="INV"/);
    assert.doesNotMatch(classCard, /\{skillCount\} skills|>x\{value\}</);
});

test('menu, settings, and device playtest use one natural Korean vocabulary', async () => {
    const [intro, constants, messages, dashboard, controlPanel, systemTab, checklist] = await Promise.all([
        readSrc('src/components/IntroScreen.tsx'),
        readSrc('src/data/constants.ts'),
        readSrc('src/data/messages.ts'),
        readSrc('src/components/Dashboard.tsx'),
        readControlPanelSource(),
        readSrc('src/components/tabs/SystemTab.tsx'),
        readSrc('docs/PLAYTEST_CHECKLIST.md'),
    ]);

    // 2026-10 Wave 58: 도전 규칙 선택은 ChallengeModifierPicker(계승 화면과 공용)가 그린다 — 렌더 결과로 확인한다.
    const introHtml = renderToStaticMarkup(createElement(IntroScreen, { onStart: () => {} }));
    for (const label of ['돌아올 때마다, 봉인은 마른다', '첫 여정', '시작의 마을', '모험가의 이름', '도전 규칙', '모험 시작']) {
        assert.match(introHtml, new RegExp(label));
    }
    assert.match(introHtml, /<details[\s\S]*data-testid="intro-challenge-settings"/);
    assert.doesNotMatch(intro, /MOONLIT FIELD LEDGER|Challenge Modifiers|Up to|기록 개시/);
    assert.match(constants, /label: '약한 생명력'/);
    assert.match(constants, /label: '빈손의 시작'/);
    assert.match(constants, /label: '강적의 길'/);
    assert.doesNotMatch(constants, /label: '(반피 런|엘리트 런|금욕)'|Elite 판정/);
    assert.match(messages, /CHALLENGE_NO_CONSUMABLE: '물약 없이:/);
    assert.match(messages, /COMBAT_CHAOS_SKILL: \(name: string\) => `뒤섞인 기술:/);

    for (const label of ['장비', '가방', '임무', '업적', '기술', '지도', '상태', '도감', '시즌', '묘비', '설정']) {
        assert.match(dashboard, new RegExp(`label: '${label}'`));
    }
    assert.match(dashboard, /모험 기록/);
    assert.match(dashboard, /data-testid="archive-tab-rail"/);
    assert.match(dashboard, /sideTab === 'system'[^]*data-testid="system-reset-section"/);
    assert.doesNotMatch(dashboard, /TOWN_MENU_ACTIONS|menu-town-/);
    assert.doesNotMatch(dashboard, /label: '(Equipment|Inventory|Quest|Achievements|Skills|Map|Stats|Codex|Pass|Graves|System)'/);
    assert.doesNotMatch(dashboard, />\s*(RESET|Menu Console|Town Ops|SAFE ZONE|Archive Dock|Archive|Open)\s*</);

    assert.match(controlPanel, />\s*모험 기록\s*</);
    assert.doesNotMatch(controlPanel, />\s*Menu\s*</);

    // 소유자 결정 2026-10-26 D2: 장기 성장 칸(에테르 거울 · 교환소)과 보유 유물은 설정 탭을 떠났다(마을 시설 · 상태 탭).
    for (const label of ['플레이 설정', '화면 선명도', '장비 설명', '칭호', '명예의 전당', '플레이 기록 저장', '의견 보내기', '저장과 기기 점검']) {
        assert.match(systemTab, new RegExp(label));
    }
    assert.doesNotMatch(systemTab, /장기 성장/);
    assert.match(systemTab, /offline: '연결 안 됨'/);
    assert.match(systemTab, /synced: '저장됨'/);
    assert.match(systemTab, /testId="system-support-tools"/);
    assert.doesNotMatch(systemTab, /오늘의 임무/);
    assert.doesNotMatch(systemTab, />\s*(READABILITY|QA READOUT|COPY|EXPORT|Relics|Titles|Daily Protocol|HALL OF FAME|DOWNLOAD LOGS|ADMIN CONTROLS|TRANSMIT)\s*</);

    assert.match(checklist, /처음 보는 사람도 3초 안에 다음 행동 하나를 고를 수 있다/);
    assert.match(checklist, /첫 일반 전투가 대략 4~6턴 안에 끝나는지/);
    assert.match(checklist, /캐릭터와 아이템 디자인 통일성/);
    assert.doesNotMatch(checklist, /Field Log|Status Strip|Field Actions|Archive Dock|QA READOUT|EXPORT|`RESET`/);
});

test('first-session record uses natural player language from start through growth', () => {
    const messages = [
        MSG.START_JOURNEY('아리아'),
        MSG.START_SKILL('강타'),
        MSG.MOVE_ARRIVED('고요한 숲'),
        MSG.MOVE_NEW_AREA('고요한 숲'),
        MSG.MOVE_AREA_DANGER(1),
        MSG.VICTORY(20, 18),
        MSG.FIRST_BOSS_GOLD(120),
        MSG.BLOOD_OATH_HEAL(10),
        MSG.WORLD_DEVOUR_HEALTH(8),
        MSG.IMMORTAL_WARRIOR_HEAL(12),
        MSG.STAR_CORE_RESTORE,
        MSG.LEGACY_ESSENCE(2),
        MSG.LEGACY_RANK(1),
        MSG.LEVEL_UP(2, 3, 20),
        MSG.LEVEL_MILESTONE(5, 250),
        MSG.LEVEL_MAJOR_MILESTONE(10, 4, 25, 12),
        MSG.EQUIP_LEVEL_REQUIRED('강철 검', 4),
        MSG.SKILL_NO_MP,
        MSG.SKILL_ON_COOLDOWN('강타', 2),
        MSG.CAMPFIRE_REST_LOG(20, 10),
        MSG.REST_DONE_FULL(30),
        MSG.COMBAT_DIGEST_BOSS_REWARD(120, '전설 각인'),
        MSG.KILL_STACK_ATTACK('허공의 왕좌', 15),
        MSG.TITLE_UNLOCKED('첫 번째 사냥꾼'),
        MSG.DEFEAT,
        MSG.FIRST_DEATH_META(1, 10),
    ];
    const record = messages.join(' ');

    for (const phrase of ['첫 여정', '첫 기술', '고요한 숲에 도착', '처음 발견한 지역', '경험 +20', '골드 +18', '계승 정수', '공격력 +3', '생명 +20', '기력이 부족', '새 칭호']) {
        assert.ok(record.includes(phrase), `첫 세션 기록에 "${phrase}"가 있어야 합니다.`);
    }
    assert.doesNotMatch(record, /EXP|Gold|Lv\.|ATK|HP|MP|레거시|빌드|콜사인|초기 스킬|🏆|🗺️|⚠️/);
});

test('skill growth uses natural labels and hides internal choice codes', async () => {
    const [skills, classTree, skillPresentation, messages] = await Promise.all([
        readSrc('src/components/SkillTreePreview.tsx'),
        readSrc('src/components/ClassTree.tsx'),
        readSrc('src/utils/skillPresentation.ts'),
        readSrc('src/data/messages.ts'),
    ]);

    for (const label of ['기술 구성', '현재 기술', '다음 전직 기술 미리보기', '기술 성장 선택', '첫 선택은 무료', '선택 결과', "buff: '강화'", "debuff: '약화'"]) {
        assert.match(`${skills}\n${classTree}`, new RegExp(label));
    }
    // Wave 129: "○○(으)로 성장 확정"은 이름의 받침에 맞춰 MSG가 만든다(data/koreanParticles.ts).
    assert.match(messages, /SKILL_BRANCH_CONFIRM: .*성장 확정/);
    assert.match(skills, /MSG\.SKILL_BRANCH_CONFIRM\(/);
    assert.match(skillPresentation, /기력 소모 없음/);
    assert.match(skillPresentation, /추가 효과|EFFECT_LABELS/);
    assert.match(skills, /formatSkillText\(branch\.desc\)/);
    assert.match(skills, /pendingGrowth/);
    assert.match(skills, /skill-growth-confirm-/);
    assert.doesNotMatch(skills, />\s*(Skill Ledger|Current Loadout|Effect|Advancement Preview|Skill Branches)\s*</);
    assert.doesNotMatch(skills, /\{skill\.mp\} MP|Lv\.\{jobData\.reqLv\}|\{swapCost\}G|>\{branch\.choice\}</);

    assert.match(classTree, /`레벨 \$\{requirement\}`/);
    assert.doesNotMatch(classTree, /Lv\.\{job\.reqLv\}|>\s*T\{tier\}\s*</);
    assert.match(messages, /SKILL_BRANCH_ALREADY_CHOSEN/);
    assert.doesNotMatch(messages, /스킬 교체:|분기 \$\{choice\}/);
});

test('event decisions use player language from situation through expected outcome', async () => {
    const [eventPanel, eventPresentation, eventActions, messages] = await Promise.all([
        readSrc('src/components/EventPanel.tsx'),
        readSrc('src/utils/eventPresentation.ts'),
        readSrc('src/hooks/gameActions/eventActions.ts'),
        readSrc('src/data/messages.ts'),
    ]);

    // 2026-12 화면 정리 C: 이름표는 화면에서 걷고 읽기 이름(MSG)만 말한다 — 렌더 계약은 tests/event-choice-presentation.test.js.
    for (const label of ['탐험 중 마주친 일', '지금 상황', '어떤 길을 택하시겠습니까?', '예상 결과 ·']) {
        assert.ok(!eventPanel.includes(`>${label}`) && !eventPanel.includes(`'${label}'`), label);
    }
    assert.match(messages, /EVENT_CHOICE_ARIA: [\s\S]{0,240}예상 결과/);
    assert.match(messages, /EVENT_CHOICES_ARIA: '어떤 길을 택하시겠습니까\?'/);
    for (const label of ['보상 가능', '회복 가능', '생명 손실 위험', '이야기가 다음 단계로 이어짐']) {
        assert.match(eventPresentation, new RegExp(label));
    }
    assert.doesNotMatch(eventPanel, /Decision Window|>Event<|>Prompt<|Choice \{idx \+ 1\}|>\s*Commit\s*</);
    assert.match(eventActions, /formatEventText\(selectedOutcome\.log/);
    assert.doesNotMatch(eventActions, /`ATK \+|`DEF \+|`HP \+|`MP \+|\[체인 보상\]/);
});

test('first-visit rewards keep the first journey in natural player language', () => {
    const locations = [
        '고요한 숲', '서쪽 평원', '호수의 신전', '잊혀진 폐허', '버려진 광산',
        '어둠의 동굴', '화염의 협곡', '용의 둥지', '사막 오아시스', '피라미드',
        '얼음 성채', '빙하 심연', '북부 요새', '기계 폐도', '천공 정원',
        '심해 회랑', '에테르 관문', '암흑 성', '마왕성', '혼돈의 심연', '고대 보물고',
    ];

    for (const location of locations) {
        const reward = getFirstVisitReward(location, { stats: { visitedMaps: [] } });
        assert.ok(reward, `${location} 첫 방문 보상이 있어야 합니다.`);
        assert.match(reward.msg, /골드 [\d,]+ · 경험 \d+/);
        assert.doesNotMatch(reward.msg, /EXP|Gold|\+\d+G|\[첫 방문\]/);
    }
});

import type { ElementKey, SliceIntent } from '../types/index.js';
import { withJosa } from './koreanParticles.js';
import type { CompanionDef, CompanionWhen } from './companionRoster.js';
import type { FieldRoadTime, FieldRoadWeather } from './fieldRoadAtmosphere.js';

export { COMPANIONS, type CompanionDef, type CompanionWhen } from './companionRoster.js';

/**
 * 길동무(2026-12-29, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md) — 길에서 하는 일과 문구다. 누구를 어떤 때 데려오는지의 표는
 * `companionRoster.ts`이고, 누가 함께 걷는지는 `systems/companion.ts`, 손을 내밀 때의 판정은 `systems/companionReach.ts`다. 능력치는 주지 않는다.
 *
 * 우리 쪽은 언제나 '길동무'다 — '동료'는 적 무리의 이름이다.
 */

/** 길에서 하는 일(COMPANION_LOOP_SPEC §3) — 길동무의 원소가 정한다 */
export type CompanionRoadWork = 'thicket' | 'boulder' | 'glow' | 'freeze' | 'scent' | 'altar';

/** 길동무의 원소 여섯 — 드문 셋은 가까운 원소로 친다(바람은 자연, 에테르는 빛, 물리는 대지). 길의 일과 싸움의 도움이 함께 읽는다 */
export type CompanionElement = Exclude<ElementKey, '바람' | '에테르' | '물리'>;
export const COMPANION_ELEMENT: Readonly<Record<ElementKey, CompanionElement>> = Object.freeze({
    자연: '자연', 대지: '대지', 화염: '화염', 냉기: '냉기', 어둠: '어둠', 빛: '빛', 바람: '자연', 에테르: '빛', 물리: '대지',
});

export const COMPANION_ROAD_WORK: Readonly<Record<CompanionElement, CompanionRoadWork>> = Object.freeze({
    자연: 'thicket', 대지: 'boulder', 화염: 'glow', 냉기: 'freeze', 어둠: 'scent', 빛: 'altar',
});

const pct = (ratio: number): string => `${Math.round(ratio * 100)}%`;

const INTENT_WORD: Readonly<Record<SliceIntent, string>> = { attack: '공격', heavy: '강타', guard: '방어 자세', counter: '반격 자세' };

const WEATHER_WORD: Readonly<Record<FieldRoadWeather, string>> = {
    clear: '맑은 날', mist: '안개 낀 날', rain: '비 오는 날', snow: '눈 오는 날', embers: '불티가 날리는 날', ash: '재가 내리는 날', leaves: '잎이 지는 날',
    motes: '빛 알갱이가 떠도는 날', dust: '모래바람이 부는 날',
};
const TIME_WORD: Readonly<Record<FieldRoadTime, string>> = { dawn: '새벽', day: '낮', dusk: '해 질 녘', night: '밤' };

const getPlaceTexts = ({ weather, time, climb, chest, blessed, friend, torches }: CompanionWhen): (string | false | undefined)[] => [
    weather && WEATHER_WORD[weather],
    time && TIME_WORD[time],
    climb && `지도의 ${climb === 'low' ? '아래쪽' : '위쪽'} 절반에서`,
    chest && (chest === 'opened' ? '이 지도에서 상자를 연 뒤' : '이 지도에서 상자를 하나도 열지 않았을 때'),
    blessed && (blessed === 'some' ? '이 지도에서 받은 축복이 있을 때' : '이 지도에서 받은 축복이 없을 때'),
    friend && (friend === 'none' ? '길동무 없이 혼자 걸을 때' : `${friend} 길동무와 함께 걸을 때`),
    torches && (torches === 'lit' ? '켠 횃불이 있을 때' : '켠 횃불이 없을 때'),
];

const getHeroTexts = ({ heroHpAtMost, heroHpAtLeast, heroMpAtMost, heroMpAtLeast }: CompanionWhen): (string | false)[] => [
    heroHpAtMost !== undefined && `내 생명이 ${pct(heroHpAtMost)} 이하일 때`,
    heroHpAtLeast !== undefined && `내 생명이 ${pct(heroHpAtLeast)} 이상일 때`,
    heroMpAtMost !== undefined && `내 기력이 ${pct(heroMpAtMost)} 이하일 때`,
    heroMpAtLeast !== undefined && `내 기력이 ${pct(heroMpAtLeast)} 이상일 때`,
];

/** 조건을 이은 말 — 데려온 뒤의 도감이 읽는다. 데이터에서 만들어 문구와 판정이 갈라지지 않는다 */
export const getCompanionWhenText = (when: CompanionWhen): string => [
    ...getPlaceTexts(when),
    ...getHeroTexts(when),
    when.pack && '적의 무리에 동료가 남아 있을 때',
    when.foeUnhurt && '상대가 한 번도 다치지 않았을 때',
    when.foeHpAtMost !== undefined && `상대의 생명이 ${pct(when.foeHpAtMost)} 이하일 때`,
    when.intent && `${withJosa(INTENT_WORD[when.intent], '을/를')} 예고했을 때`,
    when.foeActed !== undefined && `상대가 ${when.foeActed}번 행동한 뒤`,
    when.guarded !== undefined && `${when.guarded}번 이어서 막은 뒤`,
    when.staggerHeld && '받아냄을 얻은 뒤',
].filter(Boolean).join(' · ');

export const COMPANION_TEXT = {
    TITLE: '길동무',
    ACTION: '손 내밀기',
    ACTION_ARIA: (name: string, chance: number | null): string => (chance === null ? `${name}에게 손 내밀기, 아직 때가 아닙니다` : `${name}에게 손 내밀기, 받아들일 확률 ${pct(chance)}`),
    CHANCE: pct,
    HABIT: (name: string, habit: string): string => `「${name}」 ${habit}`,
    CLOSED: '지금은 손을 내밀 수 없습니다.',
    REACH: (name: string): string => `「${name}」에게 손을 내밀었습니다.`,
    REFUSED: (name: string): string => `${withJosa(name, '이/가')} 손을 뿌리쳤습니다.`,
    JOINED: (name: string): string => `${withJosa(name, '이/가')} 손을 받아들였습니다. 이제 함께 걷습니다.`,
    /** 길에서 하는 일 — 데려온 뒤의 목록이 읽는다 */
    WORK: {
        thicket: '덤불에 막힌 샛길을 헤쳐 엽니다.',
        boulder: '바위에 막힌 샛길을 밀어 엽니다.',
        glow: '거미줄과 눈벽에 막힌 샛길을 태워 열고, 굴에서는 둘레가 더 넓게 보입니다.',
        freeze: '웅덩이에 막힌 샛길을 얼려 건넙니다.',
        scent: '미믹이 든 상자 앞에서 경계합니다.',
        altar: '제단이 축복을 하나 더 보입니다.',
    } satisfies Record<CompanionRoadWork, string>,
    CACHE_FOUND: (name: string, gold: number, items: readonly string[]): string => `${withJosa(name, '이/가')} 연 샛길 끝 — ${[`골드 ${gold}`, ...items].join(' · ')}`,
    WARY: '길동무가 경계합니다',
    SHEET_DESC: '하나만 함께 걷고, 나머지는 광장에서 기다립니다.',
    SHEET_CLOSE_ARIA: '길동무 닫기',
    WALKING: '함께 걷는 중',
    CHOSEN: (name: string): string => `이제 ${withJosa(name, '이/가')} 함께 걷습니다.`,
    STAY_HERE: '모두 광장에 두기',
    LEFT: (name: string): string => `${withJosa(name, '은/는')} 광장에서 기다립니다.`,
    AID_RULE: (element: string): string => `${element}에 약한 무리와 싸울 때, 처음 막거나 강타를 끊으면 하나가 물러납니다.`,
    CODEX: ({ when, chance }: CompanionDef): string => `${getCompanionWhenText(when)} 손을 내밀면 받아들일 확률이 ${pct(chance)}입니다.`,
    INN: (name: string): string => `${withJosa(name, '이/가')} 부엌 앞을 떠나지 않아요. 뭐라도 하나 내줘야겠네요.`,
    WENT_HOME: (name: string): string => `${withJosa(name, '은/는')} 먼저 마을로 돌아갔습니다.`,
    AID: (name: string, foe: string, left: number): string => `[길동무] ${withJosa(name, '이/가')} 으르대자 ${foe} 하나가 물러났습니다.${left > 0 ? ` 남은 수 ${left}.` : ''}`,
} as const;

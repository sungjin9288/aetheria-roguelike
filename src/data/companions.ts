import type { ElementKey, SliceIntent } from '../types/index.js';
import { withJosa } from './koreanParticles.js';

/**
 * 길동무(2026-12-29, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md) — 싸움에서 손을 내밀어 데려오는 몬스터의 표다. 소유자 결정: "픽업 조건은
 * 각 몬스터마다 조금씩 다른 걸로, 확률도 존재해야 한다". 그래서 종마다 `when`(손을 볼 수 있는 때)과 `chance`(그때의 성공 확률)가 따로 있고, 같은
 * 조건은 둘이 없다(계약). 능력치는 주지 않는다. 판정은 `systems/companion.ts` 하나다.
 *
 * 우리 쪽은 언제나 '길동무'다 — '동료'는 적 무리의 이름이다.
 */

/** 손을 내밀 수 있는 때 — 적힌 것이 모두 맞아야 한다. 화면이 이미 보이는 것만 읽는다. */
export interface CompanionWhen {
    /** 적의 생명이 이 비율 이하 */
    readonly foeHpAtMost?: number;
    /** 적이 한 번도 다치지 않았다 */
    readonly foeUnhurt?: true;
    /** 적이 다음 행동으로 이것을 예고했다 */
    readonly intent?: SliceIntent;
    /** 적이 이만큼 행동했다 */
    readonly foeActed?: number;
    /** 바로 앞까지 이만큼 이어서 막았다 */
    readonly guarded?: number;
    /** 받아냄을 들고 있다(강타를 막았거나 반격 자세를 헛돌렸다) */
    readonly staggerHeld?: true;
    /** 이 지도에서 켠 횃불이 있다 · 없다 */
    readonly torches?: 'lit' | 'none';
}

export interface CompanionDef {
    readonly when: CompanionWhen;
    /** 조건이 맞을 때 손을 한 번 내밀어 데려올 확률 */
    readonly chance: number;
    /** 아직 때가 아닐 때 보이는 한 줄 — 그 몬스터의 버릇이고, 무엇을 하라고 말하지 않는다 */
    readonly habit: string;
}

export const COMPANIONS: Readonly<Record<string, CompanionDef>> = Object.freeze({
    // 고요한 숲
    '슬라임': { when: { foeHpAtMost: 0.5 }, chance: 0.45, habit: '힘이 빠지면 말랑하게 늘어져 손길을 피하지 않는다.' },
    '늑대': { when: { staggerHeld: true }, chance: 0.3, habit: '가장 센 일격을 받아 낸 이만 제 무리로 여긴다.' },
    '숲의 정령': { when: { intent: 'guard' }, chance: 0.5, habit: '몸을 웅크리려 할 때에만 바깥의 소리를 듣는다.' },
    '거미떼': { when: { foeHpAtMost: 0.3 }, chance: 0.4, habit: '거의 흩어질 지경이 되어야 남의 등에 올라탄다.' },
    '독버섯': { when: { guarded: 2 }, chance: 0.45, habit: '두 번 잇달아 건드리지 않으면 포자를 거둔다.' },
    '거대 사슴벌레': { when: { intent: 'heavy' }, chance: 0.3, habit: '온 힘으로 들이받으려는 그 순간에만 눈이 마주친다.' },
    '숲 요정': { when: { foeUnhurt: true }, chance: 0.2, habit: '조금이라도 다치면 다시는 다가오지 않는다.' },
    // 버려진 광산
    '광석골렘': { when: { foeHpAtMost: 0.7, intent: 'guard' }, chance: 0.6, habit: '금이 간 채 웅크리려 할 때 속의 불씨가 드러난다.' },
    '코볼트 광부': { when: { foeHpAtMost: 0.5, torches: 'lit' }, chance: 0.5, habit: '지치면 켜진 횃불 쪽을 돌아본다.' },
    '광산 박쥐': { when: { torches: 'none' }, chance: 0.5, habit: '아직 아무 불도 켜지 않은 어둠에서만 내려앉는다.' },
    '거대 지렁이': { when: { foeActed: 3 }, chance: 0.3, habit: '오래 버티고 선 이를 땅의 일부로 여긴다.' },
    '암흑 마법사': { when: { intent: 'counter' }, chance: 0.5, habit: '되받아칠 틈을 노리는 동안에는 귀도 열려 있다.' },
    '거대 지네': { when: { foeHpAtMost: 0.6, intent: 'heavy' }, chance: 0.4, habit: '다친 채 마지막 힘을 모을 때 빈틈이 생긴다.' },
});

/** 길에서 하는 일(COMPANION_LOOP_SPEC §3) — 길동무의 원소가 정한다 */
export type CompanionRoadWork = 'thicket' | 'boulder' | 'glow' | 'scent';

export const COMPANION_ROAD_WORK: Readonly<Partial<Record<ElementKey, CompanionRoadWork>>> = Object.freeze({
    자연: 'thicket', 대지: 'boulder', 화염: 'glow', 어둠: 'scent',
});

const pct = (ratio: number): string => `${Math.round(ratio * 100)}%`;

const INTENT_WORD: Readonly<Record<SliceIntent, string>> = { attack: '공격', heavy: '강타', guard: '방어 자세', counter: '반격 자세' };

/** 조건을 이은 말 — 데려온 뒤의 도감이 읽는다. 데이터에서 만들어 문구와 판정이 갈라지지 않는다 */
export const getCompanionWhenText = (when: CompanionWhen): string => [
    when.foeUnhurt && '한 번도 다치지 않았을 때',
    when.foeHpAtMost !== undefined && `생명이 ${pct(when.foeHpAtMost)} 아래일 때`,
    when.intent && `${withJosa(INTENT_WORD[when.intent], '을/를')} 예고했을 때`,
    when.foeActed !== undefined && `${when.foeActed}번 행동한 뒤`,
    when.guarded !== undefined && `${when.guarded}번 이어서 막은 뒤`,
    when.staggerHeld && '받아냄을 얻은 뒤',
    when.torches === 'lit' && '켠 횃불이 있을 때',
    when.torches === 'none' && '켠 횃불이 없을 때',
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
        glow: '굴에서 둘레가 더 넓게 보입니다.',
        scent: '미믹이 든 상자 앞에서 경계합니다.',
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

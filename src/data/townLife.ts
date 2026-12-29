import type { TownPeopleSheet } from './townMaps';

/**
 * 마을이 여정을 기억하는 것(2026-12-29, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §3) — 여관의 한 끼와 데려온 사람의 표다.
 * 판정은 `systems/townMeal.ts` · `systems/townGuest.ts`가 소유한다. 한 끼는 능력치가 아니라 행동 규칙이고, 데려온 사람은 능력치를 주지 않는다.
 */

/** 데려온 사람 */
export const TOWN_GUEST_IDS = ['miner'] as const;
export type TownGuestId = typeof TOWN_GUEST_IDS[number];

export interface TownGuestDef {
    readonly name: string;
    /** 마을에 자리를 잡은 뒤의 이름 */
    readonly homeName: string;
    /** 길을 잃고 서 있는 지역 */
    readonly lostIn: string;
    /** 돌아와 자리를 잡는 마을과 그 앞의 걷는 칸 [칸, 줄] · 서는 쪽 */
    readonly home: string;
    readonly stand: readonly [col: number, row: number];
    readonly side: 'left' | 'right';
    /** 이미 있는 마을 사람 시트의 칸 */
    readonly sheet: TownPeopleSheet;
    readonly cell: number;
    /** 마을에서 하는 말 */
    readonly line: string;
}

export const TOWN_GUESTS: Readonly<Record<TownGuestId, TownGuestDef>> = {
    miner: {
        name: '길 잃은 광부', homeName: '돌아온 광부', lostIn: '버려진 광산', home: '시작의 마을', stand: [5, 14], side: 'left', sheet: 'oasis', cell: 4,
        line: '그 횃불이 아니었으면 아직 굴속이었네. 여관에 등불씨를 맡겨 두었으니 들어 보게.',
    },
};

/** 여관의 한 끼 */
export const TOWN_MEAL_IDS = ['tea', 'skewer', 'lantern'] as const;
export type TownMealId = typeof TOWN_MEAL_IDS[number];

export interface TownMealDef {
    readonly name: string;
    readonly desc: string;
    /** `slice` = 새 전투가 서는 지도에서, `cave` = 굴에서만 듣는다 */
    readonly place: 'slice' | 'cave';
    /** 이 사람을 데려온 뒤에 나온다 */
    readonly guest?: TownGuestId;
}

export const TOWN_MEALS: Readonly<Record<TownMealId, TownMealDef>> = {
    tea: { name: '맑은 차', desc: '돌기둥이 축복을 하나 더 보입니다.', place: 'slice' },
    skewer: { name: '매운 꼬치', desc: '싸움마다 처음 막을 때 동료 하나가 쓰러집니다.', place: 'slice' },
    lantern: { name: '등불씨 볶음', desc: '굴에서 둘레가 더 넓게 보입니다.', place: 'cave', guest: 'miner' },
};

export const TOWN_LIFE_TEXT = {
    MEAL_TITLE: '여관의 한 끼',
    MEAL_DESC: '하나를 들고 떠나면 다음에 걷는 지도 한 장 동안 이어집니다. 떠나기 전에는 바꿀 수 있습니다.',
    MEAL_ACTION: '한 끼',
    MEAL_NONE: '아직 고르지 않음',
    MEAL_CHOSEN_TAG: '고른 한 끼',
    MEAL_CLOSE_ARIA: '여관의 한 끼 닫기',
    MEAL_CHOSEN: (meal: string) => `「${meal}」 여관에서 한 끼를 들었습니다. 다음에 걷는 지도 한 장 동안 이어집니다.`,
    GUEST_FOUND: '횃불 곁에 길 잃은 광부가 있었습니다. 함께 돌아가기로 했습니다.',
} as const;

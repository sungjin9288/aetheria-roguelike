import type { TownPeopleSheet } from './townMaps';

/**
 * 마을이 여정을 기억하는 것(2026-12-29, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §3) — 여관의 한 끼와 데려온 사람의 표다.
 * 판정은 `systems/townMeal.ts` · `systems/townGuest.ts`가 소유한다. 한 끼는 능력치가 아니라 행동 규칙이고, 데려온 사람은 능력치를 주지 않는다.
 */

/** 데려온 사람 */
export const TOWN_GUEST_IDS = ['miner', 'porter', 'guide', 'scout', 'acolyte', 'scribe'] as const;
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
    /** 만난 순간의 기록 */
    readonly found: string;
    /** 마을에서 하는 말 */
    readonly line: string;
}

export const TOWN_GUESTS: Readonly<Record<TownGuestId, TownGuestDef>> = {
    miner: {
        name: '길 잃은 광부', homeName: '돌아온 광부', lostIn: '버려진 광산', home: '시작의 마을', stand: [5, 14], side: 'left', sheet: 'oasis', cell: 4,
        found: '횃불 곁에 길 잃은 광부가 있었습니다. 함께 돌아가기로 했습니다.',
        line: '그 횃불이 아니었으면 아직 굴속이었네. 여관에 등불씨를 맡겨 두었으니 들어 보게.',
    },
    porter: {
        name: '길 잃은 짐꾼', homeName: '돌아온 짐꾼', lostIn: '고대 하수도', home: '여행자의 쉼터', stand: [9, 8], side: 'left', sheet: 'fortress', cell: 2,
        found: '물길 옆에 길 잃은 짐꾼이 있었습니다. 함께 돌아가기로 했습니다.',
        line: '짐보다 목숨이 먼저더군요. 주먹밥 싸는 법은 다른 여관에도 적어 보냈어요.',
    },
    guide: {
        name: '길 잃은 길잡이', homeName: '돌아온 길잡이', lostIn: '피라미드', home: '사막 오아시스', stand: [4, 7], side: 'right', sheet: 'start', cell: 2,
        found: '벽에 기댄 길 잃은 길잡이가 있었습니다. 함께 돌아가기로 했습니다.',
        line: '길잡이가 길을 잃다니 우습죠. 대추야자는 이제 어느 여관에서나 드실 수 있어요.',
    },
    scout: {
        name: '길 잃은 정찰병', homeName: '돌아온 정찰병', lostIn: '얼음 성채', home: '북부 요새', stand: [4, 8], side: 'right', sheet: 'rest', cell: 8,
        found: '얼어붙은 복도에 길 잃은 정찰병이 있었습니다. 함께 돌아가기로 했습니다.',
        line: '구하러 온 건 자네뿐이었네. 육포는 여관마다 한 꾸러미씩 보내 두었어.',
    },
    acolyte: {
        name: '길 잃은 견습 사제', homeName: '돌아온 견습 사제', lostIn: '천공 정원', home: '허공의 섬', stand: [6, 11], side: 'right', sheet: 'start', cell: 5,
        found: '꽃밭 사이에 길 잃은 견습 사제가 있었습니다. 함께 돌아가기로 했습니다.',
        line: '구름이 걷히지 않아 며칠을 헤맸어요. 구름떡 찌는 법을 땅의 여관들에도 알려 드렸어요.',
    },
    scribe: {
        name: '길 잃은 필경사', homeName: '돌아온 필경사', lostIn: '금지된 도서관', home: '황금 왕국', stand: [5, 10], side: 'left', sheet: 'rest', cell: 1,
        found: '서가 사이에 길 잃은 필경사가 있었습니다. 함께 돌아가기로 했습니다.',
        line: '책에 홀려 날짜를 잊었네. 만찬의 차림표를 베껴 여관마다 돌려 두었지.',
    },
};

/** 여관의 한 끼 */
export const TOWN_MEAL_IDS = ['tea', 'skewer', 'lantern', 'riceball', 'dates', 'jerky', 'cloudcake', 'feast'] as const;
export type TownMealId = typeof TOWN_MEAL_IDS[number];

export interface TownMealDef {
    readonly name: string;
    readonly desc: string;
    /** `slice` = 새 전투가 서는 지도에서, `cave` = 굴에서만, `field` = 걷는 사냥 지역 어디서나 듣는다 */
    readonly place: 'slice' | 'cave' | 'field';
    /** 이 마을의 여관이 언제나 내는 것(마을의 특기) — 없으면 `guest`만 읽는다 */
    readonly town?: string;
    /** 이 사람을 데려온 뒤에는 어느 여관에서나 나온다 */
    readonly guest?: TownGuestId;
}

export const TOWN_MEALS: Readonly<Record<TownMealId, TownMealDef>> = {
    tea: { name: '맑은 차', desc: '돌기둥이 축복을 하나 더 보입니다.', place: 'slice' },
    skewer: { name: '매운 꼬치', desc: '싸움마다 처음 막을 때 동료 하나가 쓰러집니다.', place: 'slice' },
    lantern: { name: '등불씨 볶음', desc: '굴에서 둘레가 더 넓게 보입니다.', place: 'cave', guest: 'miner' },
    riceball: { name: '길손의 주먹밥', desc: '길동무 없이도 막힌 샛길이 열립니다. 잠긴 방 같은 땅의 규칙은 그대로입니다.', place: 'slice', town: '여행자의 쉼터', guest: 'porter' },
    dates: { name: '대추야자 절임', desc: '걷는 동안 떠돌이 행상인이 한 번 찾아옵니다.', place: 'field', town: '사막 오아시스', guest: 'guide' },
    jerky: { name: '훈제 육포', desc: '강타를 막아 내면 적이 다음 행동을 잃습니다.', place: 'slice', town: '북부 요새', guest: 'scout' },
    cloudcake: { name: '구름떡', desc: '미믹이 든 상자에 표시가 섭니다.', place: 'field', town: '허공의 섬', guest: 'acolyte' },
    feast: { name: '황금 만찬', desc: '맑은 차와 매운 꼬치가 함께 듣습니다.', place: 'slice', town: '황금 왕국', guest: 'scribe' },
};

export const TOWN_LIFE_TEXT = {
    MEAL_TITLE: '여관의 한 끼',
    MEAL_DESC: '하나를 들고 떠나면 다음에 걷는 지도 한 장 동안 이어집니다. 떠나기 전에는 바꿀 수 있습니다.',
    MEAL_ACTION: '한 끼',
    MEAL_NONE: '아직 고르지 않음',
    MEAL_CHOSEN_TAG: '고른 한 끼',
    MEAL_CLOSE_ARIA: '여관의 한 끼 닫기',
    MEAL_CHOSEN: (meal: string) => `「${meal}」 여관에서 한 끼를 들었습니다. 다음에 걷는 지도 한 장 동안 이어집니다.`,
    /** 구름떡이 알리는 상자 */
    MIMIC_NEAR: '미믹의 기척이 있습니다',
} as const;

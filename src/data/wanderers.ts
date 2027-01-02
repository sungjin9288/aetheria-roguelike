/**
 * 떠도는 모험가 여섯(2026-12-30, docs/design/overhaul-2026-12/SHARED_WORLD_PLAN.md §4) — 마을 광장과 길에서 되풀이해 만나는 게임 속 인물이다. 접속하지
 * 않았거나 명예의 전당이 비어도 세상이 비지 않게 하는 몫이고, 실제 플레이어인 척하지 않는다(이름표가 다르다). 언제 어디에 있는지는 `systems/wanderer.ts`다.
 *
 * 말은 사람됨과 지금 여정의 결만 말한다 — 얻는 법 · 갈 곳 · 추천을 말하지 않고, 되돌림의 이야기는 증언(`data/deathLore.ts`)에 있는 것만 쓴다.
 */
export const WANDERER_IDS = ['moreun', 'orben', 'pico', 'lowell', 'lian', 'barkan'] as const;
export type WandererId = typeof WANDERER_IDS[number];

/** 여정의 결 — 첫 여정 · 쓰러졌다 돌아온 뒤 · 먼 땅까지 간 뒤 */
export type WandererMood = 'fresh' | 'returned' | 'far';
export type WandererPlace = 'town' | 'road';

export interface WandererDef {
    readonly name: string;
    /** 사건의 배우 시트(`data/eventActors.ts`의 `EVENT_PEOPLE`)의 칸 */
    readonly cell: number;
    readonly lines: Readonly<Record<WandererPlace, Readonly<Record<WandererMood, string>>>>;
}

/** 이 레벨부터 '먼 땅까지 간' 말을 한다 */
export const WANDERER_FAR_LEVEL = 30;
/** 탐험 이만큼마다 떠돌이들이 마을을 옮긴다 */
export const WANDERER_STAY_EXPLORES = 12;
/** 길 지도 한 장에 떠돌이가 서 있을 비율(지도 씨앗의 도메인 난수) */
export const WANDERER_ROAD_CHANCE = 0.35;

export const WANDERERS: Readonly<Record<WandererId, WandererDef>> = Object.freeze({
    moreun: {
        name: '길손 모른', cell: 2,
        lines: {
            town: {
                fresh: '발자국이 가볍군. 이제 막 길을 나선 사람의 걸음이야.',
                returned: '자네 발자국은 나간 것만 있고 돌아온 것이 없더군. 돌기둥으로 왔구먼.',
                far: '신발에 먼 땅의 흙이 묻어 있군. 나도 한때 거기까지 걸었지.',
            },
            road: {
                fresh: '앞서간 발자국이 하나 있네. 자네 것은 아니야.',
                returned: '이 길을 또 걷는군. 땅은 자네를 기억하고 있을 걸세.',
                far: '여기부터는 발자국이 드물어. 그래도 아주 없지는 않네.',
            },
        },
    },
    orben: {
        name: '늙은 마법사 오르벤', cell: 3,
        lines: {
            town: {
                fresh: '돌기둥의 글씨를 베끼는 중이라네. 같은 이름이 자꾸 나오는군.',
                returned: '어젯밤 돌기둥이 울렸지. 자네였나?',
                far: '돌기둥의 빛이 예전만 못해. 나만 그리 느끼는 건 아니겠지.',
            },
            road: {
                fresh: '무릎이 쉬어 가자는군. 먼저 가게.',
                returned: '또 만났군. 돌아온 사람은 걸음 소리로 알 수 있지.',
                far: '이 근처 돌기둥은 글씨가 다 닳았어. 얼마나 많은 이가 돌아왔을까.',
            },
        },
    },
    pico: {
        name: '광대 피코', cell: 4,
        lines: {
            town: {
                fresh: '웃지 않아도 돼. 웃는 건 내 일이니까.',
                returned: '쓰러졌다 일어나는 재주라면 네가 나보다 낫네!',
                far: '그 먼 데서도 사람들이 웃던가? 다음엔 나도 데려가.',
            },
            road: {
                fresh: '쉿, 연습 중이야. 넘어지는 연습.',
                returned: '넘어질 땐 크게 넘어져. 그래야 일어날 때 박수를 받지.',
                far: '여긴 관객이 없네. 너라도 봐 줄래?',
            },
        },
    },
    lowell: {
        name: '카드꾼 로웰', cell: 5,
        lines: {
            town: {
                fresh: '한 장 뽑아 보겠나? 농담일세. 첫날부터 운을 쓰면 안 되지.',
                returned: '버린 패도 다시 섞으면 새 패라네. 자네처럼.',
                far: '판이 커졌군. 이쯤에서 일어나는 사람을 여럿 봤지.',
            },
            road: {
                fresh: '길목이 장사하기 제일 좋아. 지나는 사람이 있다면 말이지.',
                returned: '지난번보다 좋은 패를 들었기를 비네.',
                far: '이 앞은 나도 걸지 않아. 자네는 걸 셈이군.',
            },
        },
    },
    lian: {
        name: '견습 검사 리안', cell: 6,
        lines: {
            town: {
                fresh: '나도 곧 떠날 거야! 검집만 고치면.',
                returned: '돌아왔구나! 무섭지 않았어? 나는 조금 무서웠어.',
                far: '거기까지 다녀왔다고? 나도 꼭 따라잡을 거야.',
            },
            road: {
                fresh: '같은 길이네! 내가 먼저 가려고 했는데.',
                returned: '나도 어제 돌기둥에서 눈을 떴어. 비밀이야.',
                far: '여기까지 혼자 왔어. 다리가 떨리는 건 추워서야.',
            },
        },
    },
    barkan: {
        name: '철갑 기사 바르칸', cell: 9,
        lines: {
            town: {
                fresh: '검을 쥔 손에 힘을 빼라. 오래 걸을 사람의 손이 아니다.',
                returned: '몇 번째인지 세지 마라. 세기 시작하면 걸음이 무거워진다.',
                far: '어깨가 달라졌다. 많은 것을 지고 온 어깨다.',
            },
            road: {
                fresh: '잠시 서 있을 뿐이다. 지나가라.',
                returned: '쓰러진 자리를 비켜 걷는군. 나도 그랬다.',
                far: '이 앞에서 물러난다고 부끄러울 것은 없다.',
            },
        },
    },
});

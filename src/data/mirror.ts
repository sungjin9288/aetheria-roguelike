/**
 * 에테르 거울 (Essence Mirror) — 에센스(meta.essence) 소비 영구 업그레이드 트리.
 *
 * 2026-07 감사 — 장르 갭 (a): 에센스는 획득처 3곳(승천 +200 / 일일 프로토콜 /
 *   rank1·8 배율)이 있었지만 소비처가 0건이라 StatsPanel "LEGACY ESSENCE" 표시만
 *   있는 죽은 통화였다. Hades의 "거울"(통화를 모아 선택적으로 영구 투자)을 이식해
 *   "한 판 더"의 명분을 만든다.
 *
 * 설계 원칙: 신규 메커닉 최소 — 8개 노드 모두 기존 시스템 파라미터의 "노드화"
 *   (시작 골드 / 시작 부트 선택지 / 캠프파이어 확률 / 유물 pity / 휴식 비용 /
 *   부활 / 에센스 획득 / 무료 정찰 횟수). 단일 진실 원천은 systems/mirrorUpgrades.ts의
 *   getMirrorEffects(meta) — getPrestigeUnlocks 패턴을 그대로 모방한다.
 *
 * 저장: player.meta.mirror = { [nodeId]: level } — 레벨 0(또는 키 없음)은 미구매.
 */
import { BALANCE } from './constants.js';

export interface MirrorNodeDef {
    id: string;
    name: string;
    desc: string;
    maxLevel: number;
    /** 레벨별 누적 비용 배열 — costs[0]은 Lv0→1, costs[1]은 Lv1→2 ... (끝없는 단계는 비어 있고 비용은 공식이다) */
    costs: number[];
    /**
     * 2026-10 Wave 96: 끝없는 단계 — 단계 상한이 없고 비용은 `getMirrorNodeCost`의 공식이다. 단계마다 이 영구 능력치가 오른다
     * (`meta.bonusAtk` · `bonusHp` · `bonusMp` — 정수 사다리와 같은 영구 보너스, 레벨 비례 · 에테르 초월 배율도 같다).
     */
    endless?: { stat: MirrorEndlessStat };
}

export type MirrorEndlessStat = 'atk' | 'hp' | 'mp';

/**
 * 2026-09 감사 G3: 구 트리는 13레벨 / 총액 2,570 정수 — Lv30 지역 ~68킬이면 완주해
 *   첫 회차 안에 소비처가 사라졌다. 스케일 노드에 단계를 더하고 기하급수 비용
 *   (대략 ×2)으로 늘려 총액을 14,150 정수(26레벨)로 재설계한다.
 *
 *   초반 접근성은 그대로: 가장 싼 첫 3구매(유산의 금고 60 + 야영 기술 80 +
 *   모닥불의 인도 100 = 240 정수)는 Lv5~10 구간 정수 획득량(≈7~13/킬)으로
 *   ~30킬 안에 닿는다.
 *
 *   총액 내역 — 유산의 금고 1,800 · 각성의 선택 1,200 · 모닥불의 인도 1,500 ·
 *   유물 감응 1,800 · 야영 기술 1,200 · 에테르 수호 2,000 · 에센스 공명 4,650
 *   = 14,150 정수 / 26레벨.
 */
export const MIRROR_NODES: MirrorNodeDef[] = [
    {
        id: 'start_gold',
        name: '유산의 금고',
        desc: '단계마다 새 여정의 시작 골드를 늘립니다.',
        maxLevel: 5,
        costs: [60, 120, 240, 480, 900], // 1,800
    },
    {
        id: 'start_boot_extra',
        name: '각성의 선택',
        desc: '새 여정에서 고르는 첫 유물 선택지를 늘립니다.',
        maxLevel: 2,
        costs: [300, 900], // 1,200
    },
    {
        id: 'campfire_rate',
        name: '모닥불의 인도',
        desc: '탐험 중 모닥불을 더 자주 발견합니다.',
        maxLevel: 4,
        costs: [100, 200, 400, 800], // 1,500
    },
    {
        id: 'relic_pity',
        name: '유물 감응',
        desc: '유물이 나오지 않는 동안 다음 유물을 만날 확률이 더 빨리 오릅니다.',
        maxLevel: 4,
        costs: [120, 240, 480, 960], // 1,800
    },
    {
        id: 'rest_discount',
        name: '야영 기술',
        // 2026-10 Wave 58: 휴식은 안전지대에서만 할 수 있다 — "마을 밖 휴식"이라는 문구를 그대로 구현하면 이 노드의 효과가
        //   0이 된다(이미 구매한 단계가 무의미해진다). 그래서 동작이 아니라 문구를 고쳤다(원장 §58).
        desc: '안전지대 휴식에 드는 골드를 줄입니다.',
        maxLevel: 4,
        costs: [80, 160, 320, 640], // 1,200
    },
    {
        id: 'revive',
        name: '에테르 수호',
        desc: '한 여정에 한 번 치명상을 버티고 다시 일어납니다.',
        maxLevel: 2,
        costs: [500, 1500], // 2,000 — 2단계는 부활 시 회복량이 두 배
    },
    {
        id: 'essence_flow',
        name: '정수 공명',
        desc: '전투와 계승으로 얻는 계승 정수를 늘립니다.',
        maxLevel: 5,
        costs: [150, 300, 600, 1200, 2400], // 4,650
    },
    // 2026-09 D1 — 플레이어 호출 정찰의 영구 보상. 원정마다 무료 정찰 횟수를 주며,
    //   사용 기록은 원정 id 기준이라 새 원정이 시작되면 자동으로 다시 채워진다.
    {
        id: 'scout_charges',
        name: '앞길을 읽는 눈',
        desc: '원정마다 골드 없이 정찰할 기회를 얻습니다.',
        maxLevel: 2,
        costs: [140, 280],
    },
];

/**
 * 2026-10 Wave 96 (소유자 결정 "거울 확장 — 적은 능력치를 많은 정수로"): 거울 8노드를 모두 채우면 열리는 끝없는 단계.
 *   정수는 회차마다 18만 ~ 30만씩 쌓이고 거울 8노드는 1회차 약 15시간에 다 차서, 7회차 끝에 쓸 곳 없는 정수가 중앙값 167만이었다
 *   (원장 §101). 비용이 단계마다 오르는 작은 영구 능력치라 강해지는 속도가 느리다.
 * 2026-10 Wave 114 (소유자 결정 "정수로 올릴 수 있는 능력치의 한계"): 능력치마다 `MIRROR_ENDLESS_MAX_LEVEL` 단계까지다.
 */
export const MIRROR_ENDLESS_NODES: MirrorNodeDef[] = [
    {
        id: 'endless_atk',
        name: '끝없는 날',
        desc: `영구 공격력을 조금 올립니다. 비용은 단계마다 오르다가 상한에서 멈추고, 최대 ${BALANCE.MIRROR_ENDLESS_MAX_LEVEL}단계까지 새깁니다.`,
        maxLevel: BALANCE.MIRROR_ENDLESS_MAX_LEVEL,
        costs: [],
        endless: { stat: 'atk' },
    },
    {
        id: 'endless_hp',
        name: '끝없는 심장',
        desc: `영구 생명을 조금 올립니다. 새 여정 · 전직부터 생명에 더해집니다. 비용은 단계마다 오르다가 상한에서 멈추고, 최대 ${BALANCE.MIRROR_ENDLESS_MAX_LEVEL}단계까지 새깁니다.`,
        maxLevel: BALANCE.MIRROR_ENDLESS_MAX_LEVEL,
        costs: [],
        endless: { stat: 'hp' },
    },
    {
        id: 'endless_mp',
        name: '끝없는 샘',
        desc: `영구 기력을 조금 올립니다. 새 여정 · 전직부터 기력에 더해집니다. 비용은 단계마다 오르다가 상한에서 멈추고, 최대 ${BALANCE.MIRROR_ENDLESS_MAX_LEVEL}단계까지 새깁니다.`,
        maxLevel: BALANCE.MIRROR_ENDLESS_MAX_LEVEL,
        costs: [],
        endless: { stat: 'mp' },
    },
];

/** 트리 전체를 완주하는 데 드는 계승 정수 총액 (2026-09 기준 14,150) — 끝없는 단계는 넣지 않는다. */
export const MIRROR_TREE_TOTAL_COST = MIRROR_NODES.reduce(
    (total, node) => total + node.costs.reduce((sum, cost) => sum + cost, 0),
    0,
);

// 배율/가산 계수는 밸런스 조정 대상이므로 BALANCE로 노출.
// (MIRROR_NODES.costs/maxLevel는 트리 구조라 데이터 파일에 유지 — relics.ts의
//  RELICS 배열과 동일 관례.)
export const MIRROR_EFFECT_VALUES = {
    START_GOLD_PER_LEVEL: BALANCE.MIRROR_START_GOLD_PER_LEVEL,
    CAMPFIRE_BONUS_PER_LEVEL: BALANCE.MIRROR_CAMPFIRE_BONUS_PER_LEVEL,
    RELIC_PITY_BONUS_PER_LEVEL: BALANCE.MIRROR_RELIC_PITY_BONUS_PER_LEVEL,
    REST_DISCOUNT_PER_LEVEL: BALANCE.MIRROR_REST_DISCOUNT_PER_LEVEL,
    ESSENCE_FLOW_BONUS_PER_LEVEL: BALANCE.MIRROR_ESSENCE_FLOW_BONUS_PER_LEVEL,
    REVIVE_HP_RATIO: BALANCE.MIRROR_REVIVE_HP_RATIO,
    FREE_SCOUT_PER_LEVEL: BALANCE.MIRROR_FREE_SCOUT_PER_LEVEL,
};

export const getMirrorNode = (nodeId: string): MirrorNodeDef | undefined =>
    MIRROR_NODES.find((n) => n.id === nodeId) ?? MIRROR_ENDLESS_NODES.find((n) => n.id === nodeId);

import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import type { PostCombatResult } from '../types/combat.js';
import type { RunSummary } from '../reducers/actionTypes.js';
import { RECOVERY_INVENTORY_FILTER, type InventoryFilterId } from './inventoryFilters.js';

/**
 * 전투 결과 카드의 판정 입력 — 생산자 타입 `PostCombatResult`(types/combat.ts)의 부분 집합.
 * 테스트 픽스처와 QA 시드가 부분 객체를 넘기므로 Partial로 받는다.
 * `loot` 별칭 폴백은 생산자가 없어(W8-Z1 확인) 제거했다.
 */
type PostCombatResultLike = Partial<PostCombatResult>;

/** `getPostCombatRecommendation` · `isSwiftPostCombat`의 전리품 집계. */
interface PostCombatDecisionContext {
    nonSignatureLootCount?: number;
    signatureLootCount?: number;
}

const clampRatio = (current: number | undefined, max: number | undefined) => {
    const currentNum = Number(current);
    const maxNum = Number(max);
    if (!Number.isFinite(currentNum) || !Number.isFinite(maxNum) || maxNum <= 0) return 0;
    return Math.max(0, Math.min(1, currentNum / maxNum));
};

/** 승리 뒤 생명 · 기력이 낮은가 — 추천 · 한 행동 처치 판정(D1) · 결과 카드의 막대 표시가 같은 문턱을 읽는다. */
export const getPostCombatVitalsLow = (result: PostCombatResultLike) => ({
    hpLow: typeof result.hpLow === 'boolean'
        ? result.hpLow
        : clampRatio(result.playerHp, result.playerMaxHp) <= BALANCE.POST_COMBAT_HP_LOW_RATIO,
    mpLow: typeof result.mpLow === 'boolean'
        ? result.mpLow
        : clampRatio(result.playerMp, result.playerMaxMp) <= BALANCE.POST_COMBAT_MP_LOW_RATIO,
});

export interface PostCombatRecommendation {
    target: 'inventory' | 'continue';
    label: string;
    /** 가방으로 보낼 때 열 분류 — 없으면 가방이 지금 고른 분류 그대로다. */
    inventoryFilter?: InventoryFilterId;
}

export const getPostCombatRecommendation = (result: PostCombatResultLike, context: PostCombatDecisionContext = {}): PostCombatRecommendation => {
    const { hpLow, mpLow } = getPostCombatVitalsLow(result);
    const invFull = typeof result.invFull === 'boolean' ? result.invFull : false;
    const enemyTier = result.enemyTier || 'NORMAL';
    const droppedItems = Array.isArray(result.items) ? result.items : [];
    const nonSignatureLootCount = Number.isFinite(context.nonSignatureLootCount)
        ? Number(context.nonSignatureLootCount)
        : droppedItems.length;
    const signatureLootCount = Number.isFinite(context.signatureLootCount)
        ? Number(context.signatureLootCount)
        : 0;
    const hasUpgradeHint = Boolean(result.upgradeHint);
    const hasTraitHint = Boolean(result.traitHint);

    if (hpLow) return { target: 'inventory', label: '회복 아이템 확인', inventoryFilter: RECOVERY_INVENTORY_FILTER };
    if (invFull) return { target: 'inventory', label: '가방 정리' };
    if (mpLow) return { target: 'inventory', label: '기력 회복 확인', inventoryFilter: RECOVERY_INVENTORY_FILTER };
    if (signatureLootCount > 0 || hasUpgradeHint || hasTraitHint) {
        return { target: 'inventory', label: '장비 확인' };
    }
    if (nonSignatureLootCount > 0) return { target: 'inventory', label: '전리품 확인' };
    if (enemyTier === 'BOSS' || enemyTier === 'ELITE') {
        return { target: 'inventory', label: '소모품 확인', inventoryFilter: RECOVERY_INVENTORY_FILTER };
    }
    return { target: 'continue', label: '계속 탐험' };
};

/**
 * 소유자 결정 2026-10-26 D1(감사 CL-01): 한 행동에 끝난 일반 전투 — 결과 카드는 이 결과를 조우 · 처치 · 전리품 한 장으로 접고
 * 주 행동을 '계속 탐험'으로 둔다. 판단할 거리가 하나라도 있으면 원래 카드다: 정예 · 보스, 적이 한 번이라도 행동했음,
 * 레벨 상승, 전설 각인 · 장비 갱신 · 성향 공명 · 보스 보상, 가방 가득, 생명 · 기력 낮음(위 추천과 같은 문턱).
 * 수치 · 전투 규칙은 바꾸지 않는다 — 보이는 모양만이다(Wave 53 · 60 원칙).
 */
export const isSwiftPostCombat = (result: PostCombatResultLike, context: PostCombatDecisionContext = {}): boolean => {
    if (result.swift !== true || (result.enemyTier || 'NORMAL') !== 'NORMAL' || result.isBoss) return false;
    if (result.leveledUp || result.invFull || result.upgradeHint || result.traitHint || result.bossRewardHint) return false;
    if (Number(context.signatureLootCount) > 0) return false;
    // 일반 전리품은 판단이 아니다(이미 가방에 들어갔다) — 생명 · 기력 · 가방 · 장비만 접기를 막는다.
    const { hpLow, mpLow } = getPostCombatVitalsLow(result);
    return !hpLow && !mpLow;
};

/**
 * 런 요약 분석 입력 — 생산자 `buildRunSummary`(gameUtils)의 반환형 부분 집합.
 * 테스트 픽스처가 부분 객체를 넘기므로 Partial로 받는다(손으로 쓴 필드 목록은 W8 통합에서 제거).
 */
type RunSummaryLike = Partial<RunSummary>;

/**
 * 보스에게 막혀 끝난 여정인가 — 보스를 하나도 잡지 못했고 **실제로 쓰러뜨린 상대가 보스**일 때만이다.
 * 레벨과 보스 처치 수만 보던 동안(2026-12까지) 일반 몬스터에게 죽은 Lv12 이상의 여정이 '보스 앞에서 멈춤'이라 말했다.
 * 상대를 모르는 기록(전투가 아닌 종료 · 이전 요약)은 보스라 말하지 않는다.
 */
const isStoppedByBoss = (summary: RunSummaryLike): boolean => (
    (summary.bossKills || 0) === 0 && (summary.level || 0) >= 12 && summary.killer?.isBoss === true
);

export const getRunSummaryAnalysis = (summary: RunSummaryLike) => {
    const headline = (summary.bossKills || 0) > 0
        ? '보스 구간까지 닿은 여정'
        : (summary.level || 0) >= 20
            ? '중후반까지 이어진 여정'
            : (summary.level || 0) >= 10
                ? '성장 방향을 잡은 여정'
                : '초반에 멈춘 여정';

    const notes: string[] = [];
    if (summary.primaryBuild) notes.push(`성장 방향: ${summary.primaryBuild}`);
    if (summary.difficultyLabel) notes.push(`체감 난이도: ${summary.difficultyLabel}`);
    if (Number.isFinite(summary.recentWinRate)) notes.push(`최근 승률: ${summary.recentWinRate}%`);

    const focus: string[] = [];
    if ((summary.relicsFound || 0) <= 1) focus.push('얻은 유물이 적었습니다. 탐험 중 새로운 이벤트를 더 찾아보세요.');
    if (isStoppedByBoss(summary)) focus.push('보스에 도전하기 전에 방어 장비와 회복 수단을 갖추면 한 단계 더 올라갈 수 있습니다.');
    if ((summary.kills || 0) < 30) focus.push('초반 교전 수가 적었습니다. 첫 두 지역에서 더 싸우며 성장하세요.');
    if ((summary.totalGold || 0) > 0 && (summary.totalGold || 0) < 1500) focus.push('모은 골드가 적었습니다. 서둘러 사지 말고 장비를 바꿀 때를 골라 보세요.');
    // cycle 87: cycle 78/84의 escapes/discoveries 시그널을 reflection focus로 연결.
    // 도주가 많은데 보스 진입이 적으면 성장 보강 권장, 탐험이 좁으면 지역 확장 권장,
    // 탐험이 넓으면 칭찬 라인. silence-over-noise — 조건 미충족 시 추가 안 됨.
    if ((summary.escapes || 0) >= 3 && (summary.bossKills || 0) <= 1) {
        focus.push('도주가 많았고 보스전은 적었습니다. 장비와 레벨을 갖춘 뒤 보스에 도전하세요.');
    }
    if ((summary.discoveries || 0) <= 1 && (summary.level || 0) >= 10) {
        focus.push('발견한 지역이 적었습니다. 새로운 길로 나서면 유물과 이벤트를 더 만납니다.');
    }
    if ((summary.discoveries || 0) >= 5) {
        focus.push('탐험 폭이 넓었습니다. 같은 호기심으로 다음 여정도 시작하세요.');
    }
    // cycle 97: maxKillStreak (cycle 95 신규 카운터) 기반 reflection.
    // KILL_STREAK_TIERS [3,5,10,20] 중 10 이상이면 공격 운영 칭찬 — tier 3 진입.
    // 레벨 10 이상인데 최대 연속 처치가 3 미만이면 공격 흐름을 익힐 필요가 있다.
    if ((summary.maxKillStreak || 0) >= 10) {
        focus.push(MSG.RUN_SUMMARY_FOCUS_STRONG_STREAK);
    }
    if ((summary.maxKillStreak || 0) < 3 && (summary.level || 0) >= 10) {
        focus.push('연속 처치가 자주 끊겼습니다. 장비를 갖추고 약한 적부터 쓰러뜨려 흐름을 이어 가세요.');
    }
    if (focus.length === 0) focus.push('이번 여정은 기반이 탄탄했습니다. 같은 성장 방향을 더 밀어붙여도 좋습니다.');

    return {
        headline,
        notes: notes.slice(0, 3),
        focus: focus.slice(0, 3),
    };
};

/** 사망 화면의 돌아보기 두 줄 — 무엇이 있었고(원인 · 배운 점) 다음 여정에 무엇이 남는가. 화면은 이 값을 그리기만 한다. */
export const getRunSummaryReflectionStrip = (
    summary: RunSummaryLike,
    analysis: ReturnType<typeof getRunSummaryAnalysis> | null | undefined,
) => {
    const level = Number.isFinite(summary.level) ? Number(summary.level) : 0;
    const kills = Number.isFinite(summary.kills) ? Number(summary.kills) : 0;
    const bossKills = Number.isFinite(summary.bossKills) ? Number(summary.bossKills) : 0;
    const relicsFound = Number.isFinite(summary.relicsFound) ? Number(summary.relicsFound) : 0;
    const totalGold = Number.isFinite(summary.totalGold) ? Number(summary.totalGold) : 0;
    const escapes = Number.isFinite(summary.escapes) ? Number(summary.escapes) : 0;
    const discoveries = Number.isFinite(summary.discoveries) ? Number(summary.discoveries) : 0;
    const maxKillStreak = Number.isFinite(summary.maxKillStreak) ? Number(summary.maxKillStreak) : 0;
    const focusText = Array.isArray(analysis?.focus) ? analysis.focus.join(' ') : '';

    const highEscapes = escapes >= 3 && bossKills <= 1;
    const lowRelics = relicsFound <= 1;
    const lowKills = kills < 30;
    const lowGold = totalGold > 0 && totalGold < 1500;
    const lowDiscovery = discoveries <= 1 && level >= 10;
    const wideDiscovery = discoveries >= 5;
    const strongStreak = maxKillStreak >= 10;
    const lowStreak = maxKillStreak < 3 && level >= 10;

    const text = MSG.RUN_REFLECTION;
    let tone = 'steady';
    let cause = text.steady.cause;
    let lesson = analysis?.headline || text.steady.lesson;
    let next = text.steady.next;

    if (highEscapes || /도주.*보스/.test(focusText)) {
        tone = 'pressure';
        ({ cause, lesson, next } = text.escapes);
    } else if (lowRelics || /얻은 유물/.test(focusText)) {
        // 감사 UX-14: '/유물/'이던 동안 지역 발견 조언("…유물과 이벤트를 만날 기회를…")도 여기로 와, 유물을 넉넉히 얻은 여정에
        //   "유물이 적었음"이라 말했고 아래 탐험 폭 갈래는 닿을 수 없었다.
        tone = 'pressure';
        ({ cause, lesson, next } = text.relics);
    } else if (isStoppedByBoss(summary)) {
        tone = 'pressure';
        ({ cause, lesson, next } = text.bossGate);
    } else if (lowKills || /교전 수/.test(focusText)) {
        tone = 'pressure';
        ({ cause, lesson, next } = text.kills);
    } else if (lowGold || /모은 골드/.test(focusText)) {
        tone = 'growth';
        ({ cause, lesson, next } = text.gold);
    } else if (lowDiscovery || /발견한 지역/.test(focusText)) {
        tone = 'growth';
        ({ cause, lesson, next } = text.discovery);
    } else if (lowStreak || /연속 처치가 끊/.test(focusText)) {
        tone = 'growth';
        ({ cause, lesson, next } = text.streakBroken);
    } else if ((bossKills >= 3 && relicsFound >= 4) || strongStreak || wideDiscovery) {
        tone = 'breakthrough';
        const breakthrough = text.breakthrough;
        cause = bossKills >= 3 ? breakthrough.causeBoss : strongStreak ? breakthrough.causeStreak : breakthrough.causeDiscovery;
        // 원인과 배운 점이 한 줄에 나란히 선다 — 원인이 이미 말한 강점은 되풀이하지 않는다.
        lesson = strongStreak && cause !== breakthrough.causeStreak
            ? breakthrough.lessonStreak
            : wideDiscovery && cause !== breakthrough.causeDiscovery ? breakthrough.lessonDiscovery : breakthrough.lessonGrowth;
        next = bossKills >= 3 ? breakthrough.nextBoss : breakthrough.nextKeep;
    } else if (bossKills > 0) {
        // 문구가 '보스를 쓰러뜨렸음'이라 실제로 잡은 여정만 온다 — 보스를 잡지 못한 여정은 레벨과 무관하게 위의 고른 성장 문구다.
        tone = 'growth';
        ({ cause, lesson, next } = text.growth);
    }

    return { tone, cause, lesson, next };
};

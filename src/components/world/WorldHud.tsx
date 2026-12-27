import { useMemo } from 'react';
import { Coins, Gift, MapPin } from 'lucide-react';
import GainFloat from '../GainFloat';
import QuestMark from '../QuestMark';
import WorldHudChips from './WorldHudChips';
import WorldVitals from './WorldVitals';
import { MSG } from '../../data/messages';
import { getQuestTracker, type QuestTracker } from '../../utils/adventureGuide';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName } from '../../utils/challengeRules';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getStillSrc } from '../../utils/spriteArt';
import type { FieldNodeViewModel } from '../../utils/fieldNodeView';
import type { FullStats, Player } from '../../types/index.js';

interface WorldHudProps {
    player: Player;
    stats?: FullStats | null;
    /** 길 지도의 상자 · 보스 문 — 마을에는 없다 */
    view?: Pick<FieldNodeViewModel, 'chestsOpened' | 'chestsTotal' | 'summit'> | null;
    /** 혼돈의 심연에서 지금 싸우는 층 */
    floor?: number | null;
    /** 꼭대기의 고르기 카드가 떠 있는가 */
    summitOpen?: boolean;
    /** 시설 시트가 열린 동안 — 초상 · 막대 · 지역 · 골드만 남긴다(목표 · 상황 표시는 시트가 쓸 자리를 비킨다) */
    compact?: boolean;
    /** 복원 epoch — 실제로 늘어난 골드 · 바뀐 생명만 띄운다 */
    epoch: number | string;
    /** 모험 기록을 연다(`openArchive` 액션을 거친다) */
    onOpenArchive: () => void;
}

/** 지금 목표 한 줄 — 원정 임무 카드와 같은 뷰모델이다. 다음 걸음은 낭독기 · 길게 누른 설명이 말한다. */
const WorldGoal = ({ tracker }: { tracker: QuestTracker }) => {
    const claimable = tracker.kind === 'claimable';
    return (
        <p
            data-testid="world-goal"
            data-tracker-kind={tracker.kind}
            title={tracker.nextStep}
            className="ae-world-pill ae-world-goal font-readable text-[12px] font-semibold leading-tight text-ae-ink"
        >
            <span className="sr-only">{MSG.WORLD_GOAL_ARIA}</span>
            {claimable && <Gift size={13} aria-hidden="true" className="shrink-0 text-ae-gold" />}
            <span className="min-w-0"><QuestMark mark={tracker.mark} />{tracker.title}</span>
            <span className={`shrink-0 tabular-nums ${claimable ? 'text-ae-gold-text' : 'text-ae-ink-2'}`}>{tracker.progressLabel}</span>
            <span className="sr-only">{tracker.nextStep}</span>
        </p>
    );
};

/** 어디 — 지역 · 골드와 지금 목표. 길 잃은 여행이면 지역 이름을 가린다. */
const WorldWhere = ({ player, epoch, compact, floor }: Pick<WorldHudProps, 'player' | 'epoch' | 'compact' | 'floor'>) => {
    const tracker = useMemo(() => getQuestTracker(player), [player]);
    const gold = player.gold || 0;
    return (
        <div className="ae-world-where">
            <div className="ae-world-pill font-readable text-[12px] font-semibold leading-tight">
                <MapPin size={12} aria-hidden="true" className="ae-world-pin shrink-0" />
                <span data-testid="status-location" className="min-w-0 text-ae-ink">{floor ? MSG.WORLD_ABYSS_FLOOR(floor) : getVisibleLocationName(player, player.loc)}</span>
                <span className="relative ml-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-ae-gold-text">
                    <GainFloat value={gold} epoch={epoch} testId="status-gold-gain" className="text-ae-gold-text" />
                    <Coins size={12} aria-hidden="true" />
                    <span data-testid="world-hud-gold" className="tabular-nums">{gold}</span>
                    <span className="sr-only">{MSG.SHELL_GOLD_UNIT}</span>
                </span>
            </div>
            {tracker && !compact && <WorldGoal tracker={tracker} />}
        </div>
    );
};

/**
 * 넓은 지도 화면의 위 표시(2026-12, ONE_WORLD_PLAN §4.1) — 왼쪽은 나(초상 · 레벨 · 생명 · 기력 · 경험), 오른쪽은 어디(지역 · 골드 · 지금 목표)다.
 * 초상이 모험 기록의 입구다. 지도를 덮는 바탕은 글자 뒤에만 깐다. '지난 소식' 단추는 기록 띠(TerminalView)의 것이 목표 줄 옆에 선다.
 */
const WorldHud = ({ player, stats, view = null, floor = null, summitOpen = false, compact = false, epoch, onOpenArchive }: WorldHudProps) => {
    const portraitSrc = useMemo(() => {
        const src = getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0];
        return src ? getStillSrc('hero', src) : null;
    }, [player]);
    const level = player.level ?? 1;
    const vitals = [
        { kind: 'life', label: MSG.SHELL_LIFE, value: Math.max(0, player.hp || 0), max: Math.max(1, stats?.maxHp || player.maxHp || 1) },
        { kind: 'will', label: MSG.SHELL_WILL, value: Math.max(0, player.mp || 0), max: Math.max(1, stats?.maxMp || player.maxMp || 1) },
        { kind: 'exp', label: MSG.WORLD_EXP, value: Math.max(0, player.exp || 0), max: Math.max(1, player.nextExp || 1) },
    ] as const;

    return (
        <section data-testid="world-hud" aria-label={MSG.A11Y_PLAYER_STATUS_HEADING} className="ae-world-hud">
            <div className="ae-world-hud-row">
                <div className="ae-world-self">
                    <button
                        type="button"
                        data-testid="world-hud-portrait"
                        aria-label={MSG.STATUS_AVATAR_ARCHIVE_ARIA}
                        title={MSG.STATUS_AVATAR_ARCHIVE_ARIA}
                        onClick={onOpenArchive}
                        className="ae-world-portrait"
                    >
                        <span className="ae-world-portrait-face">
                            {portraitSrc && <img src={portraitSrc} alt="" draggable={false} />}
                        </span>
                        <span aria-hidden="true" data-testid="world-hud-level" className="ae-world-level text-[11px] font-bold tabular-nums">{level}</span>
                    </button>
                    <span className="sr-only">{player.name} {MSG.SHELL_LEVEL(level)}</span>
                    <WorldVitals vitals={vitals} epoch={epoch} />
                </div>
                <WorldWhere player={player} epoch={epoch} compact={compact} floor={floor} />
            </div>
            {!compact && <WorldHudChips player={player} view={view} summitOpen={summitOpen} />}
        </section>
    );
};

export default WorldHud;

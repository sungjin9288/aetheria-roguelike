import { motion as Motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import PixelIcon from './ui/PixelIcon';
import { BLESSING_PIXEL } from './ui/pixelIconNames';
import { MSG } from '../data/messages';
import { MOMENT_DUR_UI, MOMENT_EASE } from './moments/momentMotion';
import { useEncounterBanner, type EncounterBannerMoment } from '../hooks/useEncounterBanner';
import { useRelicAcquisitionMoment, type RelicAcquisitionBannerMoment } from '../hooks/useRelicAcquisitionMoment';
import { getRelicDisplayName } from '../utils/relicPresentation';
import { useStageToasts } from '../hooks/useStageToasts';
import MomentSplash from './moments/MomentSplash';
import StageToastStack from './moments/StageToastStack';
import { useBlessingMoment, type BlessingMoment } from '../hooks/useBlessingMoment';
import { LARGE_MOMENT_LABEL, useLargeMoment } from '../hooks/useLargeMoment';
import { getVisibleLocationName } from '../utils/challengeRules';
import { deriveCharacterAppearance } from '../utils/characterAppearance';
import { getClimbKey } from '../utils/momentScale';
import type { Monster, Player, Relic } from '../types/index.js';

interface MomentBannersProps {
    /** 지금 싸우는 적 — 전투가 아니면 null(GameRoot가 넘긴다). */
    enemy?: Monster | null;
    /** 가진 유물 — 새 유물이 들어온 순간을 잡는다. */
    relics?: readonly Relic[] | null;
    presentationEpoch: number;
    /** 레벨 상승 띠가 위쪽 알림 자리에 떠 있다 — 그 아래로 내려 겹치지 않는다. */
    belowLevelUp?: boolean;
    /** 지금 플레이어 — 무대 알림층(V1)이 직전과 비교한다. */
    player?: Player | null;
    /** 지금 화면이 무대(마을 · 필드 · 지도)다 — 표식을 상태 표시줄이 아니라 무대의 빈 위쪽에 띄운다. */
    overStage?: boolean;
    /** 넓은 지도 화면의 위 표시(초상 · 위치 · 목표) 아래에 뜬다 — 덮지 않는다 */
    belowHud?: boolean;
    /** 얻은 아이템을 알리지 않는다 — 전투 결과 카드 · 상점처럼 그 화면이 이미 보일 때. */
    suppressStageItems?: boolean;
    /** 전투 속도 설정의 배율 — 큰 연출의 시간 */
    timeScale?: number;
}

const BANNER_MOTION = {
    initial: { opacity: 0, y: -12, scale: 0.96 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: -8 },
    transition: { duration: MOMENT_DUR_UI, ease: MOMENT_EASE },
} as const;

/** 2026-10 화면 디자인 3차: 순간 띠는 모두 같은 불투명 유리 알약이다 — 색만 다르다(보스 위협 · 우두머리 금 · 유물 물빛 · 전설 조합 산호). */
const PILL_CLASS = 'ae-moment-pill flex max-w-full items-center gap-3 rounded-ae-lg py-2 pl-2 pr-5 text-left';
const PILL_ICON_CLASS = 'ae-moment-pill-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-ae-sm';
const PILL_LABEL_CLASS = 'ae-moment-pill-label font-readable text-[11px] font-bold';
const PILL_NAME_CLASS = 'mt-0.5 break-keep font-display text-[18px] font-extrabold leading-tight text-ae-ink';

const EncounterBannerCard = ({ banner }: { banner: EncounterBannerMoment }) => {
    const isChampion = banner.kind === 'champion';
    return (
        <Motion.div
            data-testid="encounter-banner"
            data-encounter-kind={banner.kind}
            {...BANNER_MOTION}
            className={`${PILL_CLASS} ${isChampion ? 'is-gold' : 'is-threat'}`}
        >
            <span className={PILL_ICON_CLASS} aria-hidden="true">
                {isChampion ? <PixelIcon name="crown" scale={2} /> : <PixelIcon name="skull" scale={2} />}
            </span>
            <div className="min-w-0">
                <div className={PILL_LABEL_CLASS}>
                    {isChampion ? MSG.HUNT_CHAMPION_ENTRY_BANNER : MSG.BOSS_ENTRY_BANNER}
                </div>
                <div className={PILL_NAME_CLASS}>
                    {banner.name}
                </div>
            </div>
        </Motion.div>
    );
};

const RELIC_PILL_TONE = Object.freeze({ plain: 'is-ether', pair: 'is-ether', legendary: 'is-legendary' } as const);

const RelicMomentCard = ({ moment }: { moment: RelicAcquisitionBannerMoment }) => {
    const synergy = moment.synergy;
    const kind = !synergy ? 'plain' : synergy.legendary ? 'legendary' : 'pair';
    return (
        <Motion.div
            data-testid="relic-moment-banner"
            data-relic-moment={kind}
            {...BANNER_MOTION}
            className={`${PILL_CLASS} ${RELIC_PILL_TONE[kind]}`}
        >
            <span className={PILL_ICON_CLASS} aria-hidden="true">
                {kind === 'plain' ? <PixelIcon name="crystal" scale={2} /> : <PixelIcon name="star" scale={2} />}
            </span>
            <div className="min-w-0">
                <div className={PILL_LABEL_CLASS}>
                    {!synergy
                        ? MSG.RELIC_ACQUIRED_LABEL
                        : synergy.legendary ? MSG.RELIC_SYNERGY_LEGENDARY_COMPLETE : MSG.RELIC_PAIR_COMPLETE_BADGE}
                </div>
                <div className={PILL_NAME_CLASS}>
                    {synergy ? synergy.label : getRelicDisplayName(moment.relicName)}
                </div>
                {synergy?.drawback && (
                    <div data-testid="relic-moment-drawback" className="mt-1 break-keep font-readable text-[11px] font-semibold text-ae-ink-2">
                        {MSG.RELIC_SYNERGY_DRAWBACK_LINE(synergy.drawback)}
                    </div>
                )}
            </div>
        </Motion.div>
    );
};

const BlessingMomentCard = ({ moment }: { moment: BlessingMoment }) => (
    <Motion.div data-testid="blessing-moment-banner" {...BANNER_MOTION} className={`${PILL_CLASS} is-ether`}>
        <span className={PILL_ICON_CLASS} aria-hidden="true"><PixelIcon name={BLESSING_PIXEL[moment.id]} scale={2} /></span>
        <div className="min-w-0">
            <div className={PILL_LABEL_CLASS}>{MSG.BLESSING_GAINED_LABEL}</div>
            <div className={PILL_NAME_CLASS}>{moment.name}</div>
        </div>
    </Motion.div>
);

/**
 * 보상 · 조우의 짧은 순간 띠 — 2026-10 (감사 GF-08 · GF-09). 위쪽 알림 자리(레벨 상승 띠와 같은 줄, 떠 있으면 그 아래)에
 *   보스 · 토벌 의뢰 우두머리가 처음 나타난 순간(1.2초)과 유물을 받은 순간(1.4초, 조합이 켜지면 이름 · 대가와 함께 2초)을 보인다.
 * 판정은 hooks(`useEncounterBanner` · `useRelicAcquisitionMoment`)가, 화면은 누르는 것을 받지 않는다(pointer-events none).
 * 위협 수치 · 권고는 싣지 않는다 — 수치는 기록 줄(BOSS_THREAT)이 말한다(Wave 88 · 111). 기록 줄은 더하지 않는다.
 * 2026-12-28 고도화 L4: 등반에서 처음 나온 보스 · 우두머리와 전직은 띠 대신 화면 전체를 쓴다(`MomentSplash`) — 이름은 이 알림 칸이 읽는다.
 * 상태 알림 칸(role=status)은 늘 있어 띠가 나타나면 화면 낭독기가 읽는다.
 */
const MomentBanners = ({
    enemy, relics, presentationEpoch, belowLevelUp = false, player = null, suppressStageItems = false, overStage = false, belowHud = false, timeScale = 1,
}: MomentBannersProps) => {
    const encounter = useEncounterBanner(enemy, presentationEpoch);
    const relicMoment = useRelicAcquisitionMoment(relics, presentationEpoch);
    const blessing = useBlessingMoment(player, presentationEpoch);
    const { moment: large, coversEncounter, dismiss } = useLargeMoment({
        encounter, climbKey: getClimbKey(player), job: player?.job, presentationEpoch, timeScale, reducedMotion: useReducedMotion() === true,
    });
    // 표식은 한 번에 하나다 — 싸우는 동안과 더 큰 순간 띠가 떠 있는 동안에는 기다렸다가 이어서 뜬다.
    const toastsHeld = Boolean(enemy) || belowLevelUp || encounter != null || relicMoment != null || blessing != null || large != null;
    const stageToasts = useStageToasts(player, presentationEpoch, { suppressItems: suppressStageItems }, toastsHeld).slice(0, 1);
    return (
        <>
        <div
            role="status"
            data-testid="moment-banners"
            className={`pointer-events-none fixed ae-over-world inset-x-0 z-[60] flex flex-col items-center gap-2 px-4 ${
                belowHud ? (belowLevelUp ? 'top-[calc(var(--aether-safe-area-top)+12.75rem)]' : 'top-[calc(var(--aether-safe-area-top)+7.5rem)]')
                    : belowLevelUp ? 'top-[calc(var(--aether-safe-area-top)+6.25rem)]'
                    : overStage && stageToasts.length > 0 ? 'top-[calc(var(--aether-safe-area-top)+12.25rem)]'
                        : 'top-[calc(var(--aether-safe-area-top)+0.5rem)]'
            }`}
        >
            {large && <span className="sr-only">{LARGE_MOMENT_LABEL[large.kind]} {large.name}</span>}
            <AnimatePresence>
                {encounter && !coversEncounter && <EncounterBannerCard key={`encounter_${encounter.serial}`} banner={encounter} />}
                {relicMoment && <RelicMomentCard key={`relic_${relicMoment.serial}`} moment={relicMoment} />}
                {blessing && <BlessingMomentCard key={`blessing_${blessing.serial}`} moment={blessing} />}
            </AnimatePresence>
            <StageToastStack toasts={stageToasts} />
        </div>
        {large && (
            <MomentSplash
                key={`${large.kind}_${large.serial}`}
                moment={large}
                location={player ? getVisibleLocationName(player, player.loc) : null}
                foeName={enemy?.baseName}
                hero={player ? deriveCharacterAppearance(player) : null}
                onDismiss={dismiss}
            />
        )}
        </>
    );
};

export default MomentBanners;

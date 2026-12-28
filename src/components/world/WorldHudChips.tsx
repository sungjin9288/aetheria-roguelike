import type { ReactNode } from 'react';
import { DoorOpen, Flame, Package, Skull } from 'lucide-react';
import Chip from '../ui/Chip';
import ClimbBlessingChip from '../field/ClimbBlessingChip';
import { MSG } from '../../data/messages';
import { getCombatMarkIconSrc } from '../../data/combatMarks';
import { getBossGaugeChip, getBossGaugeTicks } from '../../utils/expeditionHud';
import { getBossGaugeValue } from '../../utils/bossGauge';
import type { FieldNodeViewModel } from '../../utils/fieldNodeView';
import type { Player } from '../../types/index.js';

/** 연속 처치는 이만큼부터 보인다 — 상태 표시줄과 같은 기준. */
const KILL_STREAK_MIN = 3;

interface WorldHudChipsProps {
    player: Player;
    /** 길 지도의 상자 · 보스 문 — 마을이면 null이고 그 둘은 그리지 않는다 */
    view: Pick<FieldNodeViewModel, 'chestsOpened' | 'chestsTotal' | 'summit'> | null;
    /** 꼭대기의 고르기 카드가 떠 있는가 — 카드가 문을 말한다 */
    summitOpen: boolean;
}

/** 그림 + 수 — 이름은 낭독기만 읽는다. */
const IconChip = ({ icon, tone, value, name, testId }: { icon: ReactNode; tone: 'ether' | 'gold' | 'threat'; value: ReactNode; name: string; testId: string }) => (
    <Chip tone={tone} icon={icon} data-testid={testId} title={name} className="ae-world-chip tabular-nums">
        <span aria-hidden="true">{value}</span>
        <span className="sr-only">{name}</span>
    </Chip>
);

/** 보스에 얼마나 다가갔는가 — 문이 열렸으면 문, 아니면 눈금이다. 고르기 카드가 같은 문을 말하는 꼭대기에서는 그리지 않는다. */
const BossChip = ({ player, view, summitOpen }: WorldHudChipsProps & { view: NonNullable<WorldHudChipsProps['view']> }) => {
    const { door } = view.summit;
    if (door.state === 'open') {
        if (summitOpen) return null;
        return (
            <Chip tone="threat" icon={<DoorOpen size={13} />} data-testid="field-door-chip" className="ae-world-chip">
                {MSG.FIELD_DOOR_CHIP(door.bossName)}
            </Chip>
        );
    }
    const gauge = getBossGaugeChip(player);
    if (!gauge || !player.loc) return null;
    const { ticks, total } = getBossGaugeTicks(getBossGaugeValue(player, player.loc));
    return <IconChip testId="status-bossGauge-chip" tone="gold" name={gauge.label} icon={<Skull size={13} />} value={MSG.WORLD_COUNT(ticks, total)} />;
};

/** 걸린 상태이상 — 전투 표식과 같은 픽셀 아이콘이다. */
const AilmentChips = ({ player }: { player: Player }) => {
    const ailments = [...new Set(player.status ?? [])].filter((id) => MSG.STATUS_LABELS[id]);
    if (ailments.length === 0) return null;
    return (
        <span
            role="img"
            data-testid="status-debuff-chip"
            data-debuff-count={ailments.length}
            aria-label={MSG.STATUS_AILMENT_ARIA(ailments.length, ailments.map((id) => MSG.STATUS_LABELS[id]).join(', '))}
            className="ae-chip ae-chip-threat ae-world-chip"
        >
            {ailments.map((id) => <img key={id} src={getCombatMarkIconSrc(id)} alt="" title={MSG.STATUS_LABELS[id]} width={18} height={18} />)}
        </span>
    );
};

/**
 * 넓은 지도 화면의 상황 표시 — 상태 표시줄 · 지도 윗줄이 들던 것 가운데 걷는 동안 판단에 쓰는 것만 작은 그림으로 남긴다:
 * 상자 · 보스(문 · 눈금) · 연속 처치 · 상태이상.
 */
const WorldHudChips = ({ player, view, summitOpen }: WorldHudChipsProps) => {
    const streak = player.killStreak || 0;
    return (
        <div data-testid="world-hud-chips" className="ae-world-chips">
            {view && (
                <>
                    <IconChip
                        testId="field-map-chests"
                        tone="ether"
                        name={MSG.FIELD_CHESTS_LEFT(view.chestsOpened, view.chestsTotal)}
                        icon={<Package size={13} />}
                        value={MSG.WORLD_COUNT(view.chestsOpened, view.chestsTotal)}
                    />
                    <BossChip player={player} view={view} summitOpen={summitOpen} />
                </>
            )}
            {streak >= KILL_STREAK_MIN && (
                <IconChip testId="world-kill-streak" tone="gold" name={MSG.SHELL_KILL_STREAK(streak)} icon={<Flame size={13} />} value={streak} />
            )}
            <AilmentChips player={player} />
            {view && <ClimbBlessingChip player={player} className="ae-world-chip" />}
        </div>
    );
};

export default WorldHudChips;

import PixelIcon from '../ui/PixelIcon';
import AltarSheet from './AltarSheet';
import { useAltarSheet } from './useAltarSheet';
import ActionButton from '../ui/ActionButton';
import { useSheetEscape } from '../world/useSheetEscape';
import { MSG } from '../../data/messages';
import type { GameActions } from '../../hooks/actionDeps';
import type { Player } from '../../types/index.js';

/** 틀 안의 지도(넓은 지도 화면을 끈 플레이어 · 노드 지도)의 돌기둥 고르기 — 지도 칸 위에 뜨고, 닫으면 그 자리에 다시 여는 단추가 남는다. */
const FieldAltarOverlay = ({ player, actions }: { player: Player; actions: Pick<GameActions, 'fieldChooseBlessing'> }) => {
    const { offer, open, close, reopen } = useAltarSheet(player);
    useSheetEscape(open, close);
    if (!offer) return null;
    return (
        <div data-testid="field-altar-overlay" className={`ae-field-altar${open ? ' is-open' : ''}`}>
            {open
                ? <AltarSheet offer={offer} onChoose={(id) => actions.fieldChooseBlessing(id)} onClose={close} />
                : <ActionButton data-testid="altar-reopen" icon={<PixelIcon name="pillar" />} label={MSG.SLICE_ALTAR_REOPEN} sublabel={MSG.SLICE_ALTAR_REOPEN_HINT} onClick={reopen} />}
        </div>
    );
};

export default FieldAltarOverlay;

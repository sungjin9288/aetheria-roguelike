import PixelIcon from '../ui/PixelIcon';
import { LARGE_MOMENT_LABEL, type LargeMoment } from '../../hooks/useLargeMoment';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getMonsterVisual } from '../../utils/monsterVisuals';
import { getRegionSceneArt } from '../../utils/sceneArt';
import { getStillSrc } from '../../utils/spriteArt';

interface MomentSplashProps {
    moment: LargeMoment;
    /** 보이는 지역 이름 — 가렸으면(길 잃은 여행) 뒤 그림이 없다 */
    location: string | null | undefined;
    /** 상대의 종 — 그림은 표시 이름이 아니라 종으로 찾는다 */
    foeName?: string | null;
    /** 전직한 모습 */
    hero?: Parameters<typeof getAvatarSpriteCandidates>[0] | null;
    onDismiss: () => void;
}

const ICON = { boss: 'skull', champion: 'crown', class: 'star' } as const;

/**
 * 화면 전체를 쓰는 순간(설계서 L4) — 그 지역의 그림이 어두워지고 보스 · 새 직업의 모습이 크게 들어선 뒤 돌판에 이름이 새겨진다. 누르면 걷히고, 그 손가락은
 * 뒤의 단추에 닿지 않는다. 낭독은 알림 칸(`MomentBanners`의 role=status)이 맡으므로 이 그림은 숨긴다. 수치 · 권고는 싣지 않는다.
 */
const MomentSplash = ({ moment, location, foeName, hero, onDismiss }: MomentSplashProps) => {
    const scene = getRegionSceneArt(location);
    const foe = moment.kind === 'class' ? null : getMonsterVisual(foeName ?? moment.name);
    const heroArt = moment.kind === 'class' && hero ? getAvatarSpriteCandidates(hero)[0] : null;
    const figure = foe ? getStillSrc('monster', foe.src) : heroArt ? getStillSrc('hero', heroArt) : null;
    return (
        <div aria-hidden="true" data-testid="moment-splash" data-splash-kind={moment.kind} onClick={onDismiss} className={`ae-splash is-${moment.kind}`}>
            {scene && <img className="ae-splash-scene" src={scene.src} alt="" decoding="async" />}
            <span className="ae-splash-rays" />
            {figure && <img className="ae-splash-figure" src={figure} alt="" />}
            <div className="ae-splash-plate ae-stone-slab">
                <span className="ae-splash-label font-readable"><PixelIcon name={ICON[moment.kind]} />{LARGE_MOMENT_LABEL[moment.kind]}</span>
                <span className="ae-splash-name font-display">{moment.name}</span>
            </div>
        </div>
    );
};

export default MomentSplash;

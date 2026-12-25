import { useEffect } from 'react';
import { DB } from '../data/db';
import { getStageHeroArt, getStageMonsterArt } from '../utils/combatStageLayout';

/**
 * 2026-12-25 전투 무대의 그림 미리 받기 — 지역에 들어오면 그 지역에서 만날 종과 주인공의 전투 시트를 받아 둔다. 조우한 뒤에 받기 시작하던 동안에는
 * 첫 만남(1초 이내)에 적의 자리가 비어 보였다. 받기만 한다 — 화면 · 상태 · 난수를 건드리지 않고, 실패는 무대가 그릴 때 다시 다룬다.
 */
export const getStageSheetSrcs = (loc: string, heroSrc: string | null): string[] => {
    const map = DB.MAPS[loc];
    const species = map ? [...(map.monsters ?? []), ...(map.bossMonsters ?? []), ...(typeof map.boss === 'string' ? [map.boss] : [])] : [];
    const srcs = [heroSrc ? getStageHeroArt(heroSrc).src : null, ...species.map((name) => getStageMonsterArt(name)?.src ?? null)];
    return [...new Set(srcs.filter((src): src is string => Boolean(src)))];
};

export const useStageSheetPreload = (loc: string | undefined, heroSrc: string | null): void => {
    useEffect(() => {
        getStageSheetSrcs(loc ?? '', heroSrc).forEach((src) => { new Image().src = src; });
    }, [loc, heroSrc]);
};

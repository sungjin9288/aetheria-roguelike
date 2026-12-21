// 글 흔적 걷어내기 V4 — 만들 장면 그림 목록(지역 큰 그림 · 이야기 단계 장면)을 게임 데이터에서 만든다.
// scripts/visual_first_scenes.py 가 이 출력(JSON)을 읽는다. 데이터를 손으로 옮기지 않는다.
//   node --import tsx scripts/visual_first_scenes_manifest.mjs
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { getLocationVisual } from '../src/utils/locationVisuals.ts';

const regions = Object.entries(DB.MAPS).map(([name, map]) => {
    const visual = getLocationVisual(name);
    if (!visual) throw new Error(`지역 그림 키가 없다: ${name}`);
    return {
        key: `region:${name}`, kind: 'region', slug: visual.key, name,
        desc: map.desc ?? '', lore: map.lore ?? '', iconSrc: visual.src,
    };
});

const stories = EVENT_CHAINS.flatMap((chain) => chain.steps
    .filter((step) => step.event)
    .map((step) => {
        const visual = getLocationVisual(step.loc);
        if (!visual) throw new Error(`이야기 단계 지역 그림 키가 없다: ${chain.id} ${step.step} ${step.loc}`);
        return {
            key: `story:${chain.id}:${step.step}`, kind: 'story', slug: `${chain.id}-${step.step}`,
            chain: chain.label, title: step.event.title, loc: step.loc, desc: step.event.desc ?? '', iconSrc: visual.src,
        };
    }));

process.stdout.write(JSON.stringify([...regions, ...stories], null, 1));

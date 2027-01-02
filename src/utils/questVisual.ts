/**
 * 2026-12 글 흔적 걷어내기 V7 — 임무 카드의 목표 그림.
 * 목표가 몬스터(종)면 그 초상, 목표 지역이 있으면 그 지역 그림, 둘 다 아니면(횟수 · 골드 · 제작 임무) 그림이 없다.
 * 임무 문장이 이미 목표를 말하므로 그림은 새 정보를 주지 않는다 — 장식이라 화면은 `aria-hidden`으로 그린다.
 */
import { DB } from '../data/db';
import { isMainStoryQuest } from '../data/storyChapters';
import type { Quest, QuestMarkKind } from '../types';
import { getLocationVisual } from './locationVisuals';
import { getMonsterVisual } from './monsterVisuals';
import { getStillSrc } from './spriteArt';

/** 제목 앞 아이콘 — 본편 장은 장 id가, 보스 · 심연 임무는 데이터가 정한다. 제목 글자로 정하지 않는다. */
export const getQuestMark = (quest: Pick<Quest, 'id' | 'mark'> | null | undefined): QuestMarkKind | null => (
    isMainStoryQuest(quest) ? 'story' : quest?.mark ?? null
);

export type QuestVisualKind = 'monster' | 'region';

export interface QuestVisual {
    readonly kind: QuestVisualKind;
    readonly key: string;
    readonly src: string;
}

export const getQuestVisual = (quest: Pick<Quest, 'target' | 'location'> | null | undefined): QuestVisual | null => {
    if (!quest) return null;
    const target = typeof quest.target === 'string' ? quest.target : '';
    if (target && Object.hasOwn(DB.MONSTERS, target)) {
        const monster = getMonsterVisual(target);
        if (monster) return { kind: 'monster', key: monster.key, src: getStillSrc('monster', monster.src) };
    }
    const place = quest.location || (target && Object.hasOwn(DB.MAPS, target) ? target : '');
    const region = place ? getLocationVisual(place) : null;
    return region ? { kind: 'region', key: region.key, src: region.src } : null;
};

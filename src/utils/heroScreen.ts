/**
 * 영웅 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.7) — 모험 기록의 열한 탭을 다섯 묶음으로 보인다. 탭의 id · 내용 · 게이트는 그대로이고
 * (`openArchive`가 여는 탭이 정본이다) 여기서는 어느 탭이 어느 묶음에 드는지만 정한다. 지도는 묶음이 아니다 — 세계 지도는 지도 아이콘이 여는 제 화면이다.
 */
export const HERO_GROUPS = [
    { id: 'gear', tabs: ['inventory', 'equipment'] },
    { id: 'growth', tabs: ['skills', 'stats'] },
    { id: 'quest', tabs: ['quest', 'achievements'] },
    { id: 'codex', tabs: ['codex'] },
    { id: 'record', tabs: ['pass', 'graves', 'system'] },
] as const;

export type HeroGroupId = typeof HERO_GROUPS[number]['id'];

/** 묶음 밖의 탭 — 주인공 무대 없이 화면 전체를 쓴다 */
export const HERO_MAP_TAB = 'map';

/** 이 탭이 든 묶음 — 지도면 null */
export const getHeroGroup = (tab: string): HeroGroupId | null => (
    HERO_GROUPS.find(({ tabs }) => (tabs as readonly string[]).includes(tab))?.id ?? null
);

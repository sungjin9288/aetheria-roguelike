/**
 * 사건의 배우(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.3) — 지도 위에서 사건이 열리면 주인공 옆에 서는 사람과 물건이다. 순서가 곧 그림
 * 시트의 칸 번호다(`public/assets/sprites/actor/people.png` · `prop/objects.png`, 원본 프롬프트는 `scripts/world_people_sprites.py`).
 * 어느 사건에 누가 서는지는 사건 데이터의 `actor`가 정한다 — 글이 그 사람 · 물건을 말하는 사건에만 적는다. 없으면 빛나는 선돌이다.
 */
export const EVENT_PEOPLE = [
    'merchant', 'peddler', 'stranger', 'mage', 'jester', 'gambler', 'youngFighter', 'fallenWarrior', 'collapsedKnight', 'gatekeeper', 'shadow', 'forestSpirit',
] as const;

export const EVENT_PROPS = [
    'chest', 'statue', 'altar', 'runeSlab', 'gravestone', 'jar', 'cart', 'backpack', 'crystals', 'automaton', 'rift', 'well',
] as const;

export type EventPersonId = typeof EVENT_PEOPLE[number];
export type EventPropId = typeof EVENT_PROPS[number];
export type EventActorId = EventPersonId | EventPropId;

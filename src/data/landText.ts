import type { FieldLandRule } from '../types/fieldRoad.js';
import { withJosa } from './koreanParticles.js';

/** 땅의 규칙이 남기는 말(LAND_RULES_SPEC) — 일어난 일만 말하고 무엇을 하라고 하지 않는다 */
const listFound = (gold: number, items: readonly string[]): string => [...(gold > 0 ? [`골드 ${gold}`] : []), ...items].join(' · ');

export const LAND_TEXT = {
    KEY_FOUND: '녹슨 열쇠를 주웠습니다. 이 지도의 잠긴 방 하나에 맞습니다.',
    SLUICE_TURNED: '물레가 돌아 물길이 바뀌었습니다.',
    FOUND: (gold: number, items: readonly string[]): string => `샛길 끝 — ${listFound(gold, items)}`,
    CRUST_FOUND: (gold: number, items: readonly string[]): string => `굳은 용암 너머 — ${listFound(gold, items)}. 다른 쪽이 무너졌습니다.`,
    FRIEND_FOUND: (name: string, gold: number, items: readonly string[]): string => `${withJosa(name, '이/가')} 연 샛길 끝 — ${listFound(gold, items)}`,
} as const;

/** 무대 알림(`utils/stageToast.ts`)의 이름표와 이름 — 문 · 물길은 멀리 있어 화면에서 바뀐 것이 보이지 않을 수 있다 */
export const LAND_TOAST = {
    key: { label: '획득', name: '녹슨 열쇠' },
    waterwheel: { label: '물레', name: '물길이 바뀌었습니다' },
} as const;

/** 색 테마와 땅의 모양이 다른 지역의 규칙 — 이름이 말하는 땅을 따른다. 어둠의 동굴은 굴이라 규칙이 없다(판정은 `systems/fieldLand.ts`) */
export const LAND_REGION_RULE: Readonly<Record<string, FieldLandRule | null>> = {
    '어둠의 동굴': null,
    '고대 하수도': 'flood', '영혼의 강': 'flood',
    '고대 마법 탑': 'door', '기계 폐도': 'door', '붕괴된 마법 요새': 'door',
    '공허의 회랑': 'rift', '종말의 전장': 'rift',
};

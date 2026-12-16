import { Flame, Skull, Sparkles, type LucideIcon } from 'lucide-react';
import type { FieldNodeOmen } from '../../types/fieldNodeMap';

/** 기척이 붙은 조우 노드의 표시(원장 §204) — 발자국 대신 기운 쪽의 상징. 노드 지도 · 길 지도가 같은 표를 읽는다. */
export const OMEN_ICON: Record<FieldNodeOmen, LucideIcon> = {
    elite: Skull,
    campfire: Flame,
    event: Sparkles,
};

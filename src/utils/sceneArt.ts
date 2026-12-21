/**
 * 2026-12 글 흔적 걷어내기 V4 — 사건 · 이야기 화면의 큰 삽화.
 *
 * 이야기 단계(`_chainId` · `_chainStep`)는 그 단계의 장면 그림, 그 밖의 사건은 지금 지역의 큰 그림이다.
 * 그림 목록은 `scripts/visual_first_scenes_manifest.mjs`가 게임 데이터에서 만든 것과 같은 규칙이다 —
 * 이야기 장면은 사건(`event`)이 있는 단계만 그림이 있고(임무로 여는 단계는 화면이 없다), 지역은 지역 그림 키를 쓴다.
 * 그림이 없는 경우(모르는 지역)는 null이고 화면은 그리지 않는다.
 */
import { EVENT_CHAINS } from '../data/eventChains';
import { getLocationVisual } from './locationVisuals';

export type SceneArtKind = 'region' | 'story';

export interface SceneArt {
    readonly kind: SceneArtKind;
    readonly key: string;
    readonly src: string;
}

const SCENE_ROOT = '/assets/scenes';

const STORY_SCENE_KEYS: ReadonlySet<string> = new Set(
    EVENT_CHAINS.flatMap((chain) => chain.steps
        .filter((step) => Boolean(step.event))
        .map((step) => `${chain.id}-${step.step}`)),
);

/** 지역의 큰 그림. */
export const getRegionSceneArt = (location: string | null | undefined): SceneArt | null => {
    const visual = location ? getLocationVisual(location) : null;
    return visual ? { kind: 'region', key: visual.key, src: `${SCENE_ROOT}/region/${visual.key}.webp` } : null;
};

/** 이야기 단계의 장면 그림 — 그 단계에 사건 화면이 있을 때만. */
export const getStorySceneArt = (chainId: string | null | undefined, step: number | null | undefined): SceneArt | null => {
    if (!chainId || typeof step !== 'number') return null;
    const key = `${chainId}-${step}`;
    return STORY_SCENE_KEYS.has(key) ? { kind: 'story', key, src: `${SCENE_ROOT}/story/${key}.webp` } : null;
};

/** 사건 화면의 삽화 — 이야기 단계면 그 장면, 아니면 지역 그림. */
export const getEventSceneArt = (
    event: { readonly _chainId?: string | null; readonly _chainStep?: number | null } | null | undefined,
    location: string | null | undefined,
): SceneArt | null => getStorySceneArt(event?._chainId, event?._chainStep) ?? getRegionSceneArt(location);

/** 빌드 목록 · 공개 자산 계약이 읽는 전체 경로. */
export const getAllSceneArtSrcs = (regionNames: readonly string[]): string[] => [
    ...regionNames.map((name) => getRegionSceneArt(name)?.src).filter((src): src is string => Boolean(src)),
    ...[...STORY_SCENE_KEYS].map((key) => `${SCENE_ROOT}/story/${key}.webp`),
];

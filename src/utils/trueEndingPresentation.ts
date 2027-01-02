export type TrueEndingRevealState = 'narrative' | 'complete';

/** 진 엔딩 다섯 줄 — `MSG.TRUE_GOD_SLAIN`이 약속한 '세계의 진실'(되돌림의 근원과 돌기둥, 증언 abyss-3)을 여기서 말한다. */
export const ENDING_LINES = Object.freeze([
    '오랜 싸움이 끝났습니다.',
    '제국이 봉인하고 돌로 나누어 가졌던 것, 당신을 몇 번이고 돌려보낸 것이 마침내 잠들었습니다.',
    '땅 곳곳의 돌기둥이 하나씩 빛을 거둡니다. 묶여 있던 이들이 비로소 눈을 감습니다.',
    '수없이 쓰러지고 돌아온 끝에, 이 땅의 죽음은 다시 한 번뿐입니다.',
    '다만 마을 언덕의 돌기둥 하나가, 아직 당신의 이름을 부르고 있습니다.',
]);

/** 장면이 바뀌는 줄 — `ENDING_LINES`의 자리다. 줄을 옮기면 함께 옮긴다(계약이 문장으로 대조한다). */
export const ENDING_LINE_PILLARS_OUT = 2;
export const ENDING_LINE_DAWN = 3;
export const ENDING_LINE_GATE_CALLS = 4;

/** 진 엔딩 배경의 상태 — 보인 줄 수가 정한다. 먼 돌기둥이 꺼지고, 날이 밝고, 언덕의 돌문 하나가 남는다. */
export interface TrueEndingSceneState {
    pillars: 'lit' | 'out';
    sky: 'night' | 'dawn';
    gate: 'still' | 'calling';
}

export const getTrueEndingSceneState = (shownLines: number): TrueEndingSceneState => ({
    pillars: shownLines > ENDING_LINE_PILLARS_OUT ? 'out' : 'lit',
    sky: shownLines > ENDING_LINE_DAWN ? 'dawn' : 'night',
    gate: shownLines > ENDING_LINE_GATE_CALLS ? 'calling' : 'still',
});

/**
 * 먼 땅의 돌기둥 빛 — 시작의 마을 전경(`TOWN_PANORAMA_SIZE`) 속 산과 숲의 자리(그림에 대한 %)이고, 배열 순서가 꺼지는 순서다.
 * 휴대폰은 그림의 오른쪽 절반(x 43% 뒤)만 보여 그쪽에도 여섯 개를 둔다.
 */
export const DISTANT_PILLARS: ReadonlyArray<Readonly<{ x: number; y: number }>> = Object.freeze([
    { x: 15.5, y: 16.2 },
    { x: 92.4, y: 11.4 },
    { x: 46.2, y: 15.4 },
    { x: 30.2, y: 13.2 },
    { x: 83.6, y: 17.6 },
    { x: 7.4, y: 20.4 },
    { x: 53.4, y: 10.6 },
    { x: 37.6, y: 17.2 },
    { x: 95.2, y: 21.6 },
    { x: 23.4, y: 19.4 },
    { x: 48.6, y: 21.8 },
]);

export const getNextTrueEndingTimedStep = (lineIndex: number) => {
    const normalizedIndex = Math.min(
        ENDING_LINES.length,
        Math.max(0, Number.isFinite(lineIndex) ? Math.trunc(lineIndex) : 0),
    );
    if (normalizedIndex < ENDING_LINES.length) {
        return {
            delayMs: 1800,
            nextLineIndex: normalizedIndex + 1,
            revealState: 'narrative' as const,
        };
    }
    return {
        delayMs: 600,
        nextLineIndex: ENDING_LINES.length,
        revealState: 'complete' as const,
    };
};

export const resolveTrueEndingBackAction = (
    state: TrueEndingRevealState,
): 'reveal_all' | 'consume' => (
    state === 'narrative' ? 'reveal_all' : 'consume'
);

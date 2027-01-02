interface WalkBubbleProps {
    /** 말하는 사람의 머리 위 — 땅에 대한 자리(CSS 길이) */
    left: string;
    top: string;
    /** 오른쪽으로 넓어지는가 — 땅의 가운데 쪽이다(화면 밖으로 나가지 않는다) */
    opensRight: boolean;
    name: string;
    line: string;
    testId: string;
}

const TAIL_PX = 40;

/** 걷는 땅 위의 말풍선 — 마을 사람 · 길동무 · 다른 모험가가 함께 쓴다. 화면 읽기는 부르는 쪽의 알림 줄이 읽는다 */
const WalkBubble = ({ left, top, opensRight, name, line, testId }: WalkBubbleProps) => (
    <p
        aria-hidden="true"
        data-testid={testId}
        className="pointer-events-none absolute z-[3] m-0 w-max max-w-[200px] ae-stone-tag px-2.5 py-1.5 text-[13px] font-medium leading-5 text-ae-ink"
        style={{ left, top, transform: `translate(${opensRight ? `-${TAIL_PX}px` : `calc(-100% + ${TAIL_PX}px)`}, -100%)` }}
    >
        <span className="block text-[11px] font-bold leading-4 text-ae-gold-text">{name}</span>
        {line}
        <span className="absolute -bottom-1 h-2.5 w-2.5 rotate-45" style={{ background: 'rgb(var(--aether-stone-tag-rgb))', [opensRight ? 'left' : 'right']: TAIL_PX - 5 }} />
    </p>
);

export default WalkBubble;

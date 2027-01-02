import type { CSSProperties } from 'react';
import { PIXEL_ICONS, type PixelIconName } from './pixelIconMaps';

/**
 * 픽셀 아이콘(2026-12-28 고도화 설계서 L2) — 글자 지도(`pixelIconMaps`)를 칸마다 네모로 그린다. 몸은 글자색(`currentColor`)이고 빛 · 그늘 · 윤곽은
 * 그 위에 얹는 토큰 색이라, 부르는 쪽의 의미 색을 그대로 받는다. 크기는 칸의 정수배(`scale`)로만 정한다 — 그 밖의 크기는 칸이 뭉개진다.
 * 장식이다. 뜻은 옆의 글자나 부모의 읽기 이름이 말한다.
 */
export interface PixelIconProps {
    name: PixelIconName;
    /** 한 칸의 화면 크기(px) — 큰 단추 2, 칩 · 칸 1 */
    scale?: 1 | 2;
    className?: string;
    /** 지역 · 세트처럼 표에서 오는 색(`color`)만 */
    style?: Pick<CSSProperties, 'color'>;
    'data-testid'?: string;
}

type Tone = 'body' | 'light' | 'shade' | 'edge';
interface IconPaths { width: number; height: number; paths: Record<Tone, string> }

const isFilled = (rows: readonly string[], x: number, y: number): boolean => (rows[y]?.[x] ?? '.') !== '.';
const isEdge = (rows: readonly string[], x: number, y: number): boolean => !isFilled(rows, x, y)
    && (isFilled(rows, x - 1, y) || isFilled(rows, x + 1, y) || isFilled(rows, x, y - 1) || isFilled(rows, x, y + 1));

/** 조건에 맞는 칸을 가로로 이어 한 줄의 길로 만든다 — 그림은 한 칸 안쪽에 앉는다(둘레는 윤곽 자리) */
const tracePath = (width: number, height: number, test: (x: number, y: number) => boolean): string => {
    const runs: string[] = [];
    for (let y = -1; y <= height; y += 1) {
        for (let x = -1; x <= width; x += 1) {
            if (!test(x, y)) continue;
            const from = x;
            while (x + 1 <= width && test(x + 1, y)) x += 1;
            const length = x - from + 1;
            runs.push(`M${from + 1} ${y + 1}h${length}v1h-${length}z`);
        }
    }
    return runs.join('');
};

const buildIcon = (rows: readonly string[]): IconPaths => {
    const height = rows.length;
    const width = rows[0].length;
    const at = (glyph: string) => (x: number, y: number) => rows[y]?.[x] === glyph;
    return {
        width: width + 2,
        height: height + 2,
        paths: {
            body: tracePath(width, height, (x, y) => isFilled(rows, x, y)),
            light: tracePath(width, height, at('o')),
            shade: tracePath(width, height, at('%')),
            edge: tracePath(width, height, (x, y) => isEdge(rows, x, y)),
        },
    };
};

const ICONS = Object.fromEntries(Object.entries(PIXEL_ICONS).map(([name, rows]) => [name, buildIcon(rows)])) as Record<PixelIconName, IconPaths>;

const PixelIcon = ({ name, scale = 1, className, style, 'data-testid': testId }: PixelIconProps) => {
    const { width, height, paths } = ICONS[name];
    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            width={width * scale}
            height={height * scale}
            shapeRendering="crispEdges"
            aria-hidden="true"
            focusable="false"
            style={style}
            data-testid={testId}
            data-pixel-icon={name}
            className={className ? `ae-pixel-icon ${className}` : 'ae-pixel-icon'}
        >
            <path className="ae-pixel-edge" d={paths.edge} />
            <path fill="currentColor" d={paths.body} />
            <path className="ae-pixel-light" d={paths.light} />
            <path className="ae-pixel-shade" d={paths.shade} />
        </svg>
    );
};

export default PixelIcon;

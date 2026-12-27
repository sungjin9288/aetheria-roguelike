import { useEffect, useRef, type MouseEvent } from 'react';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldNodeViewNode } from '../../utils/fieldNodeView';
import { getFieldRoadMarkLayers, paintFieldRoadMark, type FieldRoadMarkLayer } from '../../utils/fieldRoadMarks';

/** 길 위의 표식 한 겹 — 지도 그림과 같은 밀도의 픽셀 캔버스 */
export const MarkLayer = ({ layer, biome }: { layer: FieldRoadMarkLayer; biome: FieldBiome }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pixels = paintFieldRoadMark(layer, biome);
    useEffect(() => {
        canvasRef.current?.getContext('2d')?.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [pixels]);
    return <canvas ref={canvasRef} width={pixels.width} height={pixels.height} className={`ae-road-mark is-${layer}`} />;
};

/**
 * 길 지도의 노드 자리 — 보이는 것은 바닥의 표식(흔들리는 풀숲 · 기척의 물건 · 안개)뿐이고, 단추는 키보드 · 화면 읽기의 것이다(투명, 초점
 * 테두리만). 손가락 · 마우스로 그 자리를 누르면 지도의 다른 곳처럼 그 칸까지 걷는다(`isPointerClick`).
 * 조우 자리는 종을 그리지 않는다 — 결과(전투 · 사건 · 빈 결과)는 밟았을 때 탐험이 정한다(원장 §202, 소유자 결정 "정체 모를 실루엣으로").
 * 상자 · 입구 푯말 · 마당의 돌문은 지도 그림에 있다 — 여기는 고인 빛뿐이다.
 */
const RoadNode = ({ node, position, biome, target, onSelect, isPointerClick }: {
    node: FieldNodeViewNode;
    position: { left: string; top: string };
    biome: FieldBiome;
    target: boolean;
    onSelect?: (id: number) => void;
    isPointerClick: (event: { readonly detail: number; readonly timeStamp: number }) => boolean;
}) => {
    const selectable = Boolean(onSelect) && node.tappable;
    // 밟은 풀숲은 납작해진다(지도 그림의 맨바닥) — 기척의 물건만 남아 지나온 길을 읽게 한다
    const layers = node.kind === 'encounter' ? getFieldRoadMarkLayers(node.omen, node.state === 'visited' || node.state === 'current') : [];
    const select = (event: MouseEvent) => {
        if (!isPointerClick(event)) onSelect?.(node.id);
    };
    return (
        <button
            type="button"
            data-testid={`field-node-${node.id}`}
            data-node-id={node.id}
            data-node-kind={node.kind}
            data-node-state={node.state}
            data-node-omen={node.omen ?? undefined}
            data-node-target={target ? 'true' : undefined}
            aria-label={node.label}
            aria-current={node.state === 'current' ? 'location' : undefined}
            disabled={!selectable}
            onClick={selectable ? select : undefined}
            className={`ae-road-node is-${node.kind} is-${node.state}${node.omen ? ` is-omen-${node.omen}` : ''}${target ? ' is-target' : ''}`}
            style={position}
        >
            {layers.length > 0 && (
                <span className="ae-road-marks" aria-hidden="true">
                    {layers.map((layer) => <MarkLayer key={layer} layer={layer} biome={biome} />)}
                </span>
            )}
        </button>
    );
};

export default RoadNode;

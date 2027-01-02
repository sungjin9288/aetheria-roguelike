import { useEffect, useRef, type MouseEvent } from 'react';
import PixelIcon from '../ui/PixelIcon';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldNodeViewNode } from '../../utils/fieldNodeView';
import { getFieldRoadMarkLayers, paintFieldRoadMark, type FieldRoadMarkLayer } from '../../utils/fieldRoadMarks';

/** 길 위의 표식 한 겹 — 지도 그림과 같은 밀도의 픽셀 캔버스 */
export const MarkLayer = ({ layer, biome, toned = false }: { layer: FieldRoadMarkLayer; biome: FieldBiome; toned?: boolean }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pixels = paintFieldRoadMark(layer, biome, toned);
    useEffect(() => {
        canvasRef.current?.getContext('2d')?.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [pixels]);
    return <canvas ref={canvasRef} width={pixels.width} height={pixels.height} className={`ae-road-mark is-${layer}`} />;
};

const getNodeLayers = (node: FieldNodeViewNode): readonly FieldRoadMarkLayer[] => {
    // 숲 조각의 제단은 돌기둥이 선다(조용한 길 노드에도)
    if (node.role === 'altar') return [node.roleSpent ? 'altarSpent' : 'altar'];
    // 모닥불 · 사건의 선돌만 풀숲에 놓인다. 조우 자리에는 아무것도 그리지 않는다 — 몬스터는 걷다가 만난다(WILD_WALK_PLAN §1)
    return node.omen && node.omen !== 'elite' ? getFieldRoadMarkLayers(node.omen, node.state === 'visited' || node.state === 'current') : [];
};

/**
 * 길 지도의 노드 자리 — 보이는 것은 바닥의 표식(돌기둥 · 모닥불 · 선돌)뿐이고, 단추는 키보드 · 화면 읽기의 것이다(투명, 초점
 * 테두리만). 손가락 · 마우스로 그 자리를 누르면 지도의 다른 곳처럼 그 칸까지 걷는다(`isPointerClick`).
 * 조우 자리 · 정예의 기척 · 무리는 그리지 않는다(2026-12-29 소유자 결정 "포켓몬스터처럼 랜덤으로").
 * 상자 · 입구 푯말 · 마당의 돌문은 지도 그림에 있다 — 여기는 고인 빛뿐이다.
 */
const RoadNode = ({ node, position, biome, toned = false, target, onSelect, isPointerClick }: {
    node: FieldNodeViewNode;
    position: { left: string; top: string };
    biome: FieldBiome;
    /** 땅과 함께 풀숲도 가라앉힌다(숲 조각) */
    toned?: boolean;
    target: boolean;
    onSelect?: (id: number) => void;
    isPointerClick: (event: { readonly detail: number; readonly timeStamp: number }) => boolean;
}) => {
    const selectable = Boolean(onSelect) && node.tappable;
    const layers = getNodeLayers(node);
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
            data-node-role={node.role ?? undefined}
            data-role-spent={node.role && node.roleSpent ? 'true' : undefined}
            data-node-target={target ? 'true' : undefined}
            aria-label={node.label}
            aria-current={node.state === 'current' ? 'location' : undefined}
            disabled={!selectable}
            onClick={selectable ? select : undefined}
            className={`ae-road-node is-${node.kind} is-${node.state}${node.omen ? ` is-omen-${node.omen}` : ''}${node.role ? ` is-role-${node.role}` : ''}${target ? ' is-target' : ''}`}
            style={position}
        >
            {node.wary && <span aria-hidden="true" data-testid="companion-wary" className="ae-road-wary"><PixelIcon name="warning" /></span>}
            {layers.length > 0 && (
                <span className="ae-road-marks" aria-hidden="true">
                    {layers.map((layer) => <MarkLayer key={layer} layer={layer} biome={biome} toned={toned} />)}
                </span>
            )}
        </button>
    );
};

export default RoadNode;

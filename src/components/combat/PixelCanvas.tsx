import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { FieldRoadPixels } from '../../utils/fieldRoadPaint';

interface PixelCanvasProps {
  pixels: FieldRoadPixels | null;
  /** 한 칸의 CSS px */
  cell: number;
  className?: string;
  style?: CSSProperties;
  testId?: string;
}

/** 화소 버퍼 한 장을 캔버스에 찍는다 — 칸 하나가 `cell` CSS px(기기 화소의 정수배)로 보인다. 장식이라 화면 낭독기는 읽지 않는다. */
const PixelCanvas = ({ pixels, cell, className = '', style, testId }: PixelCanvasProps) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !pixels) return;
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    canvas.getContext('2d')?.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  }, [pixels]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid={testId}
      data-stage-cell={cell}
      className={`ae-stage-pixels ${className}`}
      style={{ width: (pixels?.width ?? 0) * cell, height: (pixels?.height ?? 0) * cell, ...style }}
    />
  );
};

export default PixelCanvas;

import { useRef, useEffect, useCallback } from 'react';
import type { PDFOperator, Selection } from '../types/pdf';

interface SelectionOverlayProps {
  selection: Selection | null;
  operators: PDFOperator[];
  hoveredOpIdx: number;
  canvasWidth: number;
  canvasHeight: number;
}

export function SelectionOverlay({
  selection,
  operators,
  hoveredOpIdx,
  canvasWidth,
  canvasHeight,
}: SelectionOverlayProps) {
  // Calculate selection rectangle
  let selRect: { left: number; top: number; width: number; height: number } | null = null;
  if (selection) {
    const x1 = Math.min(selection.x1, selection.x2);
    const y1 = Math.min(selection.y1, selection.y2);
    const x2 = Math.max(selection.x1, selection.x2);
    const y2 = Math.max(selection.y1, selection.y2);
    selRect = {
      left: x1,
      top: y1,
      width: x2 - x1,
      height: y2 - y1,
    };
  }

  // Get hovered operator bounding box
  let hoveredRect: { left: number; top: number; width: number; height: number } | null = null;
  if (hoveredOpIdx >= 0 && operators[hoveredOpIdx]?.bbox) {
    const [bx1, by1, bx2, by2] = operators[hoveredOpIdx].bbox!;
    hoveredRect = {
      left: bx1,
      top: by1,
      width: bx2 - bx1,
      height: by2 - by1,
    };
  }

  return (
    <div className="absolute inset-0 pointer-events-none">
      {selRect && (
        <div
          className="absolute border-[1.5px] pointer-events-none"
          style={{
            left: selRect.left,
            top: selRect.top,
            width: selRect.width,
            height: selRect.height,
            borderColor: 'var(--sel-border)',
            backgroundColor: 'var(--sel)',
          }}
        />
      )}
      {hoveredRect && (
        <div
          className="absolute border-[1.5px] rounded-[1px] pointer-events-none"
          style={{
            left: hoveredRect.left,
            top: hoveredRect.top,
            width: hoveredRect.width,
            height: hoveredRect.height,
            borderColor: 'var(--highlight-border)',
            backgroundColor: 'var(--highlight)',
          }}
        />
      )}
    </div>
  );
}

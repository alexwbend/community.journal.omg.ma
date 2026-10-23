import { useState, useCallback, useRef } from 'react';
import type { HoveredOperator, Selection } from '../types/pdf';

export interface UseSelectionReturn {
  selection: Selection | null;
  isSelecting: boolean;
  hoveredOperator: HoveredOperator | null;
  setHoveredOperator: (operator: HoveredOperator | null) => void;
  startSelection: (pageNum: number, x: number, y: number) => void;
  updateSelection: (pageNum: number, x: number, y: number, canvasWidth: number, canvasHeight: number) => void;
  endSelection: () => void;
  clearSelection: () => void;
  getSelectionBBox: () => [number, number, number, number] | null;
}

export function useSelection(): UseSelectionReturn {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [hoveredOperator, setHoveredOperator] = useState<HoveredOperator | null>(null);
  const selStartRef = useRef<{ pageNum: number; x: number; y: number } | null>(null);

  const startSelection = useCallback((pageNum: number, x: number, y: number) => {
    setIsSelecting(true);
    selStartRef.current = { pageNum, x, y };
    setSelection({ pageNum, x1: x, y1: y, x2: x, y2: y });
  }, []);

  const updateSelection = useCallback(
    (pageNum: number, x: number, y: number, canvasWidth: number, canvasHeight: number) => {
      if (!isSelecting || selStartRef.current?.pageNum !== pageNum) return;
      setSelection({
        pageNum,
        x1: selStartRef.current?.x || x,
        y1: selStartRef.current?.y || y,
        x2: Math.max(0, Math.min(canvasWidth, x)),
        y2: Math.max(0, Math.min(canvasHeight, y)),
      });
    },
    [isSelecting]
  );

  const endSelection = useCallback(() => {
    setIsSelecting(false);
    selStartRef.current = null;
    // Clear tiny selections
    if (selection) {
      const w = Math.abs(selection.x2 - selection.x1);
      const h = Math.abs(selection.y2 - selection.y1);
      if (w < 3 && h < 3) {
        setSelection(null);
      }
    }
  }, [selection]);

  const clearSelection = useCallback(() => {
    setSelection(null);
    setIsSelecting(false);
    selStartRef.current = null;
  }, []);

  const getSelectionBBox = useCallback((): [number, number, number, number] | null => {
    if (!selection) return null;
    return [
      Math.min(selection.x1, selection.x2),
      Math.min(selection.y1, selection.y2),
      Math.max(selection.x1, selection.x2),
      Math.max(selection.y1, selection.y2),
    ];
  }, [selection]);

  return {
    selection,
    isSelecting,
    hoveredOperator,
    setHoveredOperator,
    startSelection,
    updateSelection,
    endSelection,
    clearSelection,
    getSelectionBBox,
  };
}

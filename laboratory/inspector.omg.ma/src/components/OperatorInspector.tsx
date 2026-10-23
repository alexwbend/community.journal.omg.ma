import { useState, useCallback } from 'react';
import type { PDFOperator, FilterMode } from '../types/pdf';
import { OperatorCategory } from '../utils/categoryColors';
import { OperatorList } from './OperatorList';
import { StatusBar } from './StatusBar';

interface OperatorInspectorProps {
  currentPage: number;
  operators: PDFOperator[];
  selectionBBox: [number, number, number, number] | null;
  filterMode: FilterMode;
  onFilterModeChange: (mode: FilterMode) => void;
  hoveredOpIdx: number;
  onHoverOperator: (idx: number) => void;
  cursorPage: number | null;
  cursorX: number | null;
  cursorY: number | null;
  selectionPage: number | null;
  selectionWidth: number | null;
  selectionHeight: number | null;
  visibleCategories: Record<OperatorCategory, boolean>;
}

export function OperatorInspector({
  currentPage,
  operators,
  selectionBBox,
  filterMode,
  onFilterModeChange,
  hoveredOpIdx,
  onHoverOperator,
  cursorPage,
  cursorX,
  cursorY,
  selectionPage,
  selectionWidth,
  selectionHeight,
  visibleCategories,
}: OperatorInspectorProps) {
  const [displayCount, setDisplayCount] = useState(0);

  const handleOperatorCountChange = useCallback((count: number) => {
    setDisplayCount(count);
  }, []);

  return (
    <div className="flex flex-col bg-[var(--bg1)] border-l border-[var(--border)] overflow-hidden w-[420px] min-w-[280px]">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border)] flex-shrink-0 text-[11px] font-mono">
        <span className="text-[var(--text2)] uppercase tracking-wider text-[10px]">Content Stream</span>
        <span className="bg-[var(--bg2)] text-[var(--text1)] px-1.5 py-px rounded-full text-[10px]">page {currentPage}</span>
        <span className="ml-auto bg-[var(--bg3)] text-[var(--accent)] px-1.5 py-px rounded-full text-[10px]">
          {displayCount > 0 ? `${displayCount} ${filterMode === 'sel' ? 'in sel' : 'ops'}` : '–'}
        </span>
      </div>

      {/* Filter Bar */}
      {operators.length > 0 && (
        <div className="flex gap-1.5 px-2.5 py-1.5 border-b border-[var(--border)] flex-shrink-0">
          <button
            onClick={() => onFilterModeChange('sel')}
            className={`font-mono text-[10px] px-2 py-0.5 rounded border transition-all duration-100 ${
              filterMode === 'sel'
                ? 'bg-[var(--bg3)] border-[var(--accent)] text-[var(--accent)]'
                : 'bg-transparent border-[var(--border2)] text-[var(--text2)] hover:border-[var(--text2)] hover:text-[var(--text1)]'
            }`}
          >
            Selection
          </button>
          <button
            onClick={() => onFilterModeChange('all')}
            className={`font-mono text-[10px] px-2 py-0.5 rounded border transition-all duration-100 ${
              filterMode === 'all'
                ? 'bg-[var(--bg3)] border-[var(--accent)] text-[var(--accent)]'
                : 'bg-transparent border-[var(--border2)] text-[var(--text2)] hover:border-[var(--text2)] hover:text-[var(--text1)]'
            }`}
          >
            All ops
          </button>
        </div>
      )}

      {/* Operator List */}
      <OperatorList
        operators={operators}
        selectionBBox={selectionBBox}
        filterMode={filterMode}
        hoveredOpIdx={hoveredOpIdx}
        onHoverOperator={onHoverOperator}
        onOperatorCountChange={handleOperatorCountChange}
        visibleCategories={visibleCategories}
      />

      {/* Status Bar */}
      <StatusBar
        cursorPage={cursorPage}
        cursorX={cursorX}
        cursorY={cursorY}
        selectionPage={selectionPage}
        selectionWidth={selectionWidth}
        selectionHeight={selectionHeight}
      />
    </div>
  );
}

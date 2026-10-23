import { useMemo } from 'react';
import type { PDFOperator, FilterMode } from '../types/pdf';
import { OPS_META } from '../utils/pdfOperators';
import { bboxIntersects } from '../utils/matrix';
import { CATEGORY_COLORS, OperatorCategory } from '../utils/categoryColors';

interface OperatorListProps {
  operators: PDFOperator[];
  selectionBBox: [number, number, number, number] | null;
  filterMode: FilterMode;
  hoveredOpIdx: number;
  onHoverOperator: (idx: number) => void;
  onOperatorCountChange: (count: number) => void;
  visibleCategories: Record<OperatorCategory, boolean>;
}

export function OperatorList({
  operators,
  selectionBBox,
  filterMode,
  hoveredOpIdx,
  onHoverOperator,
  onOperatorCountChange,
  visibleCategories,
}: OperatorListProps) {
  // Filter operators based on selection and category visibility
  const filteredOperators = useMemo(() => {
    let ops = operators;
    
    // Filter by category first
    ops = ops.filter((op) => {
      const meta = OPS_META[op.fn];
      const category = (meta?.cat as OperatorCategory) || 'gs';
      return visibleCategories[category] !== false;
    });
    
    // Then filter by selection
    if (filterMode === 'sel') {
      if (!selectionBBox) {
        return [];
      }
      ops = ops.filter((op) => bboxIntersects(op.bbox, selectionBBox));
    }
    
    return ops;
  }, [operators, selectionBBox, filterMode, visibleCategories]);

  // Count hidden operators
  const hiddenByCategory = useMemo(() => {
    if (filterMode !== 'sel' || !selectionBBox) return 0;
    
    const inSelection = operators.filter((op) => bboxIntersects(op.bbox, selectionBBox));
    const visibleInSelection = inSelection.filter((op) => {
      const meta = OPS_META[op.fn];
      const category = (meta?.cat as OperatorCategory) || 'gs';
      return visibleCategories[category] !== false;
    });
    
    return inSelection.length - visibleInSelection.length;
  }, [operators, selectionBBox, filterMode, visibleCategories]);

  // Notify parent of count change
  useMemo(() => {
    onOperatorCountChange(filteredOperators.length);
  }, [filteredOperators.length, onOperatorCountChange]);

  if (!operators.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 text-[var(--text2)] font-mono text-xs text-center p-5 h-full">
        <div className="text-4xl opacity-40">⬡</div>
        <div>No operators found</div>
      </div>
    );
  }

  if (filterMode === 'sel' && !selectionBBox) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 text-[var(--text2)] font-mono text-xs text-center p-5 h-full">
        <div className="text-4xl opacity-40">⊡</div>
        <div>
          Drag to select a region
          <br />
          on the PDF canvas
        </div>
      </div>
    );
  }

  if (filterMode === 'sel' && !filteredOperators.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 text-[var(--text2)] font-mono text-xs text-center p-5 h-full">
        <div className="text-4xl opacity-40">∅</div>
        <div>
          {hiddenByCategory > 0 
            ? `${hiddenByCategory} operator${hiddenByCategory !== 1 ? 's' : ''} hidden by category filter`
            : 'No operators in selection'
          }
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto py-1 font-mono text-[11.5px] leading-relaxed">
      {filteredOperators.map((op) => {
        const meta = OPS_META[op.fn];
        const inSel = selectionBBox && bboxIntersects(op.bbox, selectionBBox);
        const isHovered = hoveredOpIdx === op.index;
        const category = (meta?.cat as OperatorCategory) || 'gs';
        const catStyle = CATEGORY_COLORS[category];

        return (
          <div
            key={op.index}
            data-idx={op.index}
            onMouseEnter={() => onHoverOperator(op.index)}
            onMouseLeave={() => onHoverOperator(-1)}
            className={`
              flex items-baseline gap-0 px-2.5 py-0.5 cursor-pointer transition-colors duration-75 relative
              ${inSel ? 'bg-[rgba(137,180,250,0.06)] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-0.5 before:bg-[var(--accent)]' : ''}
              ${isHovered ? 'bg-[var(--bg3)]' : 'hover:bg-[var(--bg2)]'}
            `}
          >
            <span className="text-[var(--text2)] min-w-[36px] text-right pr-2.5 text-[10px] flex-shrink-0 select-none">
              {op.index}
            </span>
            {/* Category color indicator */}
            <div 
              className="w-1.5 h-1.5 rounded-full flex-shrink-0 mr-2 mt-1.5"
              style={{ backgroundColor: catStyle.color }}
              title={catStyle.label}
            />
            <span
              className="flex-1 min-w-0 whitespace-pre-wrap break-all"
              dangerouslySetInnerHTML={{
                __html: meta
                  ? meta.fmt(op.args || [])
                  : `<span class="text-[var(--text2)] italic">% op${op.fn}</span>`,
              }}
            />
            {meta && <span className="text-[var(--text2)] text-[10px] pl-2 flex-shrink-0 whitespace-nowrap">{meta.desc}</span>}
            {op.bbox && (
              <span className="text-[9px] text-[var(--text2)] px-1 py-px border border-[var(--border)] rounded ml-1.5 flex-shrink-0 whitespace-nowrap">
                {Math.round(op.bbox[0])},{Math.round(op.bbox[1])},{Math.round(op.bbox[2])},{Math.round(op.bbox[3])}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

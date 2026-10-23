import type { PDFOperator } from '../types/pdf';
import { CATEGORY_COLORS, OperatorCategory } from '../utils/categoryColors';
import { OPS_META } from '../utils/pdfOperators';

interface BoundingBoxOverlayProps {
  operators: PDFOperator[];
  canvasWidth: number;
  canvasHeight: number;
  visibleCategories: Record<OperatorCategory, boolean>;
}

export function BoundingBoxOverlay({
  operators,
  canvasWidth,
  canvasHeight,
  visibleCategories,
}: BoundingBoxOverlayProps) {
  // Filter operators with valid bounding boxes and visible categories
  const boxesWithBbox = operators.filter((op) => {
    if (op.bbox === null) return false;
    
    const meta = OPS_META[op.fn];
    const category = (meta?.cat as OperatorCategory) || 'gs';
    return visibleCategories[category] !== false; // Default to true if not set
  });

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {boxesWithBbox.map((op) => {
        const [x1, y1, x2, y2] = op.bbox!;
        const width = x2 - x1;
        const height = y2 - y1;

        // Skip if outside canvas bounds
        if (x2 < 0 || x1 > canvasWidth || y2 < 0 || y1 > canvasHeight) {
          return null;
        }

        // Get category and color
        const meta = OPS_META[op.fn];
        const category = (meta?.cat as OperatorCategory) || 'gs';
        const style = CATEGORY_COLORS[category] || CATEGORY_COLORS.gs;

        return (
          <div
            key={op.index}
            className="absolute border pointer-events-none"
            style={{
              left: x1,
              top: y1,
              width: width,
              height: height,
              borderColor: style.color,
              borderWidth: '1.5px',
              backgroundColor: style.backgroundColor,
            }}
            title={`Op ${op.index}: ${meta?.pdf || 'op' + op.fn} (${style.label})`}
          />
        );
      })}
    </div>
  );
}

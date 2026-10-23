// Category color mapping for bounding box visualization
// Using Catppuccin color palette

export type OperatorCategory = 'gs' | 'path' | 'paint' | 'clip' | 'text' | 'color' | 'xobj' | 'mc';

export interface CategoryStyle {
  color: string;
  backgroundColor: string;
  label: string;
  description: string;
}

export const CATEGORY_COLORS: Record<OperatorCategory, CategoryStyle> = {
  gs: {
    color: '#89b4fa', // Blue (accent)
    backgroundColor: 'rgba(137, 180, 250, 0.1)',
    label: 'Graphics State',
    description: 'Saves/restores graphics state, sets transformation matrices, line styles',
  },
  path: {
    color: '#f9e2af', // Yellow
    backgroundColor: 'rgba(249, 226, 175, 0.1)',
    label: 'Path',
    description: 'Moves to points, draws lines, curves, rectangles, closes paths',
  },
  paint: {
    color: '#f38ba8', // Red
    backgroundColor: 'rgba(243, 139, 168, 0.1)',
    label: 'Paint',
    description: 'Strokes, fills, and paints paths with various fill rules',
  },
  clip: {
    color: '#cba6f7', // Mauve
    backgroundColor: 'rgba(203, 166, 247, 0.1)',
    label: 'Clip',
    description: 'Defines clipping regions to constrain subsequent drawing',
  },
  text: {
    color: '#a6e3a1', // Green
    backgroundColor: 'rgba(166, 227, 161, 0.1)',
    label: 'Text',
    description: 'Shows text strings, sets fonts, positions text, character spacing',
  },
  color: {
    color: '#fab387', // Peach/Orange
    backgroundColor: 'rgba(250, 179, 135, 0.1)',
    label: 'Color',
    description: 'Sets color spaces and color values for stroke/fill operations',
  },
  xobj: {
    color: '#94e2d5', // Teal
    backgroundColor: 'rgba(148, 226, 213, 0.1)',
    label: 'XObject',
    description: 'Renders external objects: images, forms, and content streams',
  },
  mc: {
    color: '#f5c2e7', // Pink
    backgroundColor: 'rgba(245, 194, 231, 0.1)',
    label: 'Marked Content',
    description: 'Tags content for accessibility and logical structure',
  },
};

export function getCategoryForOp(opFn: number): OperatorCategory | null {
  // Import OPS_META dynamically to avoid circular dependency
  const { OPS_META } = require('./pdfOperators');
  const meta = OPS_META[opFn];
  return meta?.cat as OperatorCategory || null;
}

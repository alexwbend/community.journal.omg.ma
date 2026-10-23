import { useState } from 'react';
import { CATEGORY_COLORS, OperatorCategory } from '../utils/categoryColors';

interface CategoryLegendProps {
  visible: boolean;
  visibleCategories: Record<OperatorCategory, boolean>;
  onToggleCategory: (category: OperatorCategory) => void;
}

export function CategoryLegend({ visible, visibleCategories, onToggleCategory }: CategoryLegendProps) {
  const [expanded, setExpanded] = useState<OperatorCategory | null>(null);

  if (!visible) return null;

  const categories = Object.entries(CATEGORY_COLORS) as [OperatorCategory, { color: string; label: string; description: string }][];

  return (
    <div className="absolute top-4 right-4 bg-[var(--bg1)] border border-[var(--border)] rounded-md p-3 shadow-lg z-20 max-w-[280px]">
      <h3 className="text-[11px] font-mono text-[var(--text1)] mb-3 uppercase tracking-wider">Operator Categories</h3>
      <div className="space-y-2">
        {categories.map(([cat, style]) => {
          const isVisible = visibleCategories[cat];
          const isExpanded = expanded === cat;
          
          return (
            <div key={cat} className="space-y-1">
              <div className="flex items-start gap-2">
                <button
                  onClick={() => onToggleCategory(cat)}
                  className={`
                    w-4 h-4 rounded-sm border flex-shrink-0 transition-all duration-150 mt-0.5
                    ${isVisible 
                      ? 'opacity-100' 
                      : 'opacity-30 grayscale'
                    }
                  `}
                  style={{
                    backgroundColor: style.color,
                    borderColor: style.color,
                  }}
                  title={isVisible ? 'Click to hide' : 'Click to show'}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span 
                      className={`text-[11px] font-mono ${isVisible ? 'text-[var(--text1)]' : 'text-[var(--text2)] line-through'}`}
                    >
                      {style.label}
                    </span>
                    <button
                      onClick={() => setExpanded(isExpanded ? null : cat)}
                      className="text-[10px] text-[var(--text2)] hover:text-[var(--accent)] transition-colors"
                    >
                      {isExpanded ? '▲' : '▼'}
                    </button>
                  </div>
                  {isExpanded && (
                    <p className="text-[10px] text-[var(--text2)] mt-1 leading-relaxed">
                      {style.description}
                    </p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 pt-2 border-t border-[var(--border)] text-[9px] text-[var(--text2)] text-center">
        Click color to toggle • ▼ for info
      </div>
    </div>
  );
}

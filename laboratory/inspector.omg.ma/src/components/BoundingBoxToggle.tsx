import { useState, useCallback } from 'react';

interface BoundingBoxToggleProps {
  showAllBboxes: boolean;
  onToggle: () => void;
  disabled?: boolean;
}

export function BoundingBoxToggle({ showAllBboxes, onToggle, disabled }: BoundingBoxToggleProps) {
  return (
    <button
      onClick={onToggle}
      disabled={disabled}
      className={`
        font-mono text-[10px] px-2 py-0.5 rounded border transition-all duration-100 flex-shrink-0
        ${disabled 
          ? 'opacity-30 cursor-default bg-transparent border-[var(--border2)] text-[var(--text2)]' 
          : showAllBboxes
            ? 'bg-[var(--mauve)]/20 border-[var(--mauve)] text-[var(--mauve)]'
            : 'bg-transparent border-[var(--border2)] text-[var(--text2)] hover:border-[var(--text1)] hover:text-[var(--text1)]'
        }
      `}
      title={showAllBboxes ? 'Hide all bounding boxes' : 'Show all bounding boxes'}
    >
      {showAllBboxes ? 'Hide Boxes' : 'Show Boxes'}
    </button>
  );
}

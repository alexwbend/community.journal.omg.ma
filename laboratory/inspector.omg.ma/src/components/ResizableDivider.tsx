import { useState, useCallback, useEffect, useRef } from 'react';

interface ResizableDividerProps {
  onResize: (newWidth: number) => void;
  minWidth?: number;
  maxWidth?: number;
}

export function ResizableDivider({ onResize, minWidth = 240, maxWidth = 800 }: ResizableDividerProps) {
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      setIsDragging(true);
      startXRef.current = e.clientX;

      // Get the inspector panel width from the parent
      const parent = containerRef.current?.parentElement;
      if (parent) {
        const inspector = parent.querySelector('[data-inspector-panel]') as HTMLElement;
        if (inspector) {
          startWidthRef.current = inspector.offsetWidth;
        }
      }
      e.preventDefault();
    },
    []
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const delta = startXRef.current - e.clientX;
      const newWidth = Math.max(minWidth, Math.min(maxWidth, startWidthRef.current + delta));
      onResize(newWidth);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, minWidth, maxWidth, onResize]);

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      className={`w-1 cursor-col-resize flex-shrink-0 relative transition-colors duration-150 ${
        isDragging ? 'bg-[var(--accent)]' : 'bg-[var(--border)] hover:bg-[var(--accent)]'
      }`}
    >
      <div className="absolute inset-0 -mx-1" />
    </div>
  );
}

import { forwardRef, useRef, useEffect, useCallback, useState, useImperativeHandle, useMemo } from 'react';
import type { HoveredOperator, PageMetrics, PDFDocumentProxy, PDFOperator, RenderedPage, Selection } from '../types/pdf';
import type { OperatorCategory } from '../utils/categoryColors';
import { SelectionOverlay } from './SelectionOverlay';
import { BoundingBoxOverlay } from './BoundingBoxOverlay';
import { CategoryLegend } from './CategoryLegend';

export interface PDFViewerHandle {
  scrollToPage: (pageNum: number) => void;
}

interface PDFViewerProps {
  pdfDoc: PDFDocumentProxy | null;
  numPages: number;
  pageMetrics: Record<number, PageMetrics>;
  pageStates: Record<number, RenderedPage>;
  loading: boolean;
  showAllBboxes: boolean;
  visibleCategories: Record<OperatorCategory, boolean>;
  onToggleCategory: (category: OperatorCategory) => void;
  onRenderPage: (pageNum: number, canvas: HTMLCanvasElement) => Promise<RenderedPage | null>;
  selection: Selection | null;
  isSelecting: boolean;
  hoveredOperator: HoveredOperator | null;
  onStartSelection: (pageNum: number, x: number, y: number) => void;
  onUpdateSelection: (pageNum: number, x: number, y: number, canvasWidth: number, canvasHeight: number) => void;
  onEndSelection: () => void;
  onHoverOperator: (operator: HoveredOperator | null) => void;
  onCursorMove: (pageNum: number | null, x: number | null, y: number | null) => void;
  onVisiblePageChange: (pageNum: number) => void;
  onFileDrop: (file: File) => void;
}

function arePageListsEqual(left: number[], right: number[]) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

export const PDFViewer = forwardRef<PDFViewerHandle, PDFViewerProps>(function PDFViewer({
  pdfDoc,
  numPages,
  pageMetrics,
  pageStates,
  loading,
  showAllBboxes,
  visibleCategories,
  onToggleCategory,
  onRenderPage,
  selection,
  isSelecting,
  hoveredOperator,
  onStartSelection,
  onUpdateSelection,
  onEndSelection,
  onHoverOperator,
  onCursorMove,
  onVisiblePageChange,
  onFileDrop,
}, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const [renderQueue, setRenderQueue] = useState<number[]>([]);
  const visiblePageRef = useRef(1);

  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, index) => index + 1),
    [numPages]
  );

  const updateViewportState = useCallback(() => {
    const container = containerRef.current;
    if (!container || !numPages) return;

    const viewportTop = container.scrollTop;
    const viewportBottom = viewportTop + container.clientHeight;
    const focusLine = viewportTop + container.clientHeight * 0.35;
    const overscan = container.clientHeight * 1.5;
    let nextVisiblePage = 1;
    let closestDistance = Number.POSITIVE_INFINITY;
    const nextRenderQueue: number[] = [];

    for (const pageNum of pageNumbers) {
      const node = pageRefs.current.get(pageNum);
      if (!node) continue;

      const pageTop = node.offsetTop;
      const pageBottom = pageTop + node.offsetHeight;
      const pageCenter = pageTop + node.offsetHeight / 2;
      const distance = Math.abs(pageCenter - focusLine);

      if (distance < closestDistance) {
        closestDistance = distance;
        nextVisiblePage = pageNum;
      }

      if (pageBottom >= viewportTop - overscan && pageTop <= viewportBottom + overscan) {
        nextRenderQueue.push(pageNum);
      }
    }

    if (visiblePageRef.current !== nextVisiblePage) {
      visiblePageRef.current = nextVisiblePage;
      onVisiblePageChange(nextVisiblePage);
    }
    setRenderQueue((prev) => (arePageListsEqual(prev, nextRenderQueue) ? prev : nextRenderQueue));
  }, [numPages, onVisiblePageChange, pageNumbers]);

  useImperativeHandle(ref, () => ({
    scrollToPage: (pageNum: number) => {
      const clampedPage = Math.max(1, Math.min(numPages || 1, pageNum));
      const container = containerRef.current;
      const pageNode = pageRefs.current.get(clampedPage);
      if (!container || !pageNode) return;

      container.scrollTo({
        top: Math.max(0, pageNode.offsetTop - 20),
        behavior: 'smooth',
      });
    },
  }), [numPages]);

  // Global mouse up handler
  useEffect(() => {
    const handleGlobalMouseUp = () => {
      onEndSelection();
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
  }, [onEndSelection]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !pdfDoc) {
      visiblePageRef.current = 1;
      setRenderQueue((prev) => (prev.length ? [] : prev));
      return;
    }

    let frameId = 0;
    const scheduleUpdate = () => {
      cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(updateViewportState);
    };

    scheduleUpdate();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      cancelAnimationFrame(frameId);
      container.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [pageMetrics, pdfDoc, updateViewportState]);

  useEffect(() => {
    onCursorMove(null, null, null);
  }, [onCursorMove, pdfDoc]);

  // Handle drag and drop
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) {
        onFileDrop(file);
      }
    },
    [onFileDrop]
  );

  const hasContent = pdfDoc !== null;
  const hasPreparedPages = hasContent && Object.keys(pageMetrics).length === numPages;

  return (
    <div
      ref={containerRef}
      className="flex-1 min-w-[300px] overflow-auto bg-[var(--bg0)] relative px-5 py-6"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {!hasContent && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-[var(--text2)] font-mono text-xs text-center p-5">
          <div className="text-4xl opacity-40">⬡</div>
          <div>Open a PDF to begin</div>
        </div>
      )}

      {hasContent && (
        <>
          <CategoryLegend
            visible={showAllBboxes}
            visibleCategories={visibleCategories}
            onToggleCategory={onToggleCategory}
          />
          <div className="mx-auto flex w-full max-w-fit flex-col items-center gap-6">
            {!hasPreparedPages && (
              <div className="text-[11px] font-mono text-[var(--text2)]">preparing page layout...</div>
            )}
            {pageNumbers.map((pageNum) => {
              const metrics = pageMetrics[pageNum];
              const renderedPage = pageStates[pageNum];
              const width = renderedPage?.width ?? metrics?.width ?? 0;
              const height = renderedPage?.height ?? metrics?.height ?? 0;
              const isQueued = renderQueue.includes(pageNum);

              return (
                <div
                  key={pageNum}
                  ref={(node) => {
                    if (node) {
                      pageRefs.current.set(pageNum, node);
                    } else {
                      pageRefs.current.delete(pageNum);
                    }
                  }}
                  className="relative flex flex-col items-center"
                >
                  <div className="mb-2 text-[10px] font-mono uppercase tracking-[0.24em] text-[var(--text2)]">
                    page {pageNum}
                  </div>
                  <div
                    className="relative overflow-hidden rounded-sm border border-[var(--border)] bg-white shadow-[0_8px_40px_rgba(0,0,0,0.45)]"
                    style={{ width: width || undefined, minHeight: height || 240 }}
                  >
                    {isQueued && metrics ? (
                      <PageCanvas
                        pageNum={pageNum}
                        metrics={metrics}
                        renderedPage={renderedPage}
                        selection={selection?.pageNum === pageNum ? selection : null}
                        isSelecting={isSelecting}
                        hoveredOperator={hoveredOperator?.pageNum === pageNum ? hoveredOperator : null}
                        showAllBboxes={showAllBboxes}
                        visibleCategories={visibleCategories}
                        onRenderPage={onRenderPage}
                        onStartSelection={onStartSelection}
                        onUpdateSelection={onUpdateSelection}
                        onHoverOperator={onHoverOperator}
                        onCursorMove={onCursorMove}
                      />
                    ) : (
                      <div
                        className="flex items-center justify-center bg-[linear-gradient(180deg,rgba(240,240,240,0.92),rgba(255,255,255,1))]"
                        style={{ width: metrics?.width ?? width, height: metrics?.height ?? height ?? 240 }}
                      >
                        <span className="text-[10px] font-mono uppercase tracking-[0.24em] text-slate-400">queued</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
});

interface PageCanvasProps {
  pageNum: number;
  metrics: PageMetrics;
  renderedPage: RenderedPage | undefined;
  selection: Selection | null;
  isSelecting: boolean;
  hoveredOperator: HoveredOperator | null;
  showAllBboxes: boolean;
  visibleCategories: Record<OperatorCategory, boolean>;
  onRenderPage: (pageNum: number, canvas: HTMLCanvasElement) => Promise<RenderedPage | null>;
  onStartSelection: (pageNum: number, x: number, y: number) => void;
  onUpdateSelection: (pageNum: number, x: number, y: number, canvasWidth: number, canvasHeight: number) => void;
  onHoverOperator: (operator: HoveredOperator | null) => void;
  onCursorMove: (pageNum: number | null, x: number | null, y: number | null) => void;
}

function PageCanvas({
  pageNum,
  metrics,
  renderedPage,
  selection,
  isSelecting,
  hoveredOperator,
  showAllBboxes,
  visibleCategories,
  onRenderPage,
  onStartSelection,
  onUpdateSelection,
  onHoverOperator,
  onCursorMove,
}: PageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: metrics.width, height: metrics.height });

  useEffect(() => {
    if (!canvasRef.current) return;

    let cancelled = false;
    void onRenderPage(pageNum, canvasRef.current).then((page) => {
      if (!page || cancelled || !canvasRef.current) return;
      setCanvasSize({ width: canvasRef.current.width, height: canvasRef.current.height });
    });

    return () => {
      cancelled = true;
    };
  }, [onRenderPage, pageNum, metrics.width, metrics.height]);

  const viewport = renderedPage?.viewport ?? null;
  const operators = renderedPage?.operators ?? ([] as PDFOperator[]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      onStartSelection(pageNum, x, y);
      onHoverOperator(null);
      e.preventDefault();
    },
    [onHoverOperator, onStartSelection, pageNum]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      if (viewport && x >= 0 && y >= 0 && x <= canvasRef.current.width && y <= canvasRef.current.height) {
        const [px, py] = viewport.convertToPdfPoint(x, y);
        onCursorMove(pageNum, px, py);
      } else {
        onCursorMove(null, null, null);
      }

      if (isSelecting) {
        onUpdateSelection(pageNum, x, y, canvasRef.current.width, canvasRef.current.height);
      }
    },
    [isSelecting, onCursorMove, onUpdateSelection, pageNum, viewport]
  );

  const handleMouseLeave = useCallback(() => {
    onCursorMove(null, null, null);
  }, [onCursorMove]);

  return (
    <div
      className="relative inline-block cursor-crosshair"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <canvas ref={canvasRef} className="block bg-white" width={metrics.width} height={metrics.height} />
      {showAllBboxes && (
        <BoundingBoxOverlay
          operators={operators}
          canvasWidth={canvasSize.width}
          canvasHeight={canvasSize.height}
          visibleCategories={visibleCategories}
        />
      )}
      <SelectionOverlay
        selection={selection}
        operators={operators}
        hoveredOpIdx={hoveredOperator?.index ?? -1}
        canvasWidth={canvasSize.width}
        canvasHeight={canvasSize.height}
      />
    </div>
  );
}

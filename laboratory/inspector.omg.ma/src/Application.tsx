import { useState, useCallback, useEffect, useRef } from 'react';
import { usePDF } from './hooks/usePDF';
import { useSelection } from './hooks/useSelection';
import { Header } from './components/Header';
import { PDFViewer, type PDFViewerHandle } from './components/PDFViewer';
import { OperatorInspector } from './components/OperatorInspector';
import { ResizableDivider } from './components/ResizableDivider';
import type { FilterMode } from './types/pdf';
import { CATEGORY_COLORS } from './utils/categoryColors';
import type { OperatorCategory } from './utils/categoryColors';

export function Application() {
  const [filename, setFilename] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<FilterMode>('sel');
  const [inspectorWidth, setInspectorWidth] = useState(420);
  const [visiblePage, setVisiblePage] = useState(1);
  const [cursorPos, setCursorPos] = useState<{ pageNum: number | null; x: number | null; y: number | null }>({
    pageNum: null,
    x: null,
    y: null,
  });
  const [showAllBboxes, setShowAllBboxes] = useState(false);
  const viewerRef = useRef<PDFViewerHandle>(null);
  
  // Initialize all categories as visible
  const [visibleCategories, setVisibleCategories] = useState<Record<OperatorCategory, boolean>>(
    () => {
      const initial: Partial<Record<OperatorCategory, boolean>> = {};
      (Object.keys(CATEGORY_COLORS) as OperatorCategory[]).forEach(cat => {
        initial[cat] = true;
      });
      return initial as Record<OperatorCategory, boolean>;
    }
  );

  const {
    pdfDoc,
    numPages,
    scale,
    pageMetrics,
    pageStates,
    loading,
    error,
    loadPDF,
    setScale,
    renderPage,
  } = usePDF();

  const {
    selection,
    isSelecting,
    hoveredOperator,
    setHoveredOperator,
    startSelection,
    updateSelection,
    endSelection,
    clearSelection,
    getSelectionBBox,
  } = useSelection();

  // Handle file selection
  const handleFileSelect = useCallback(
    async (file: File) => {
      if (!file.name.endsWith('.pdf')) return;
      setFilename(file.name);
      setVisiblePage(1);
      setCursorPos({ pageNum: null, x: null, y: null });
      clearSelection();
      const reader = new FileReader();
      reader.onload = (e) => {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        void loadPDF(data);
      };
      reader.readAsArrayBuffer(file);
    },
    [clearSelection, loadPDF]
  );

  // Handle cursor movement
  const handleCursorMove = useCallback((pageNum: number | null, x: number | null, y: number | null) => {
    setCursorPos({ pageNum, x, y });
  }, []);

  const handleGoToPage = useCallback(
    (page: number) => {
      viewerRef.current?.scrollToPage(page);
    },
    []
  );

  // Handle bounding box toggle
  const handleToggleBboxes = useCallback(() => {
    setShowAllBboxes((prev) => !prev);
  }, []);

  // Handle category visibility toggle
  const handleToggleCategory = useCallback((category: OperatorCategory) => {
    setVisibleCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  }, []);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!pdfDoc) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        handleGoToPage(visiblePage - 1);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        handleGoToPage(visiblePage + 1);
      } else if (e.key === 'Escape') {
        clearSelection();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clearSelection, handleGoToPage, pdfDoc, visiblePage]);

  useEffect(() => {
    if (!pdfDoc) {
      setVisiblePage(1);
    }
  }, [pdfDoc]);

  // Calculate selection dimensions for status bar
  const selectionDimensions = selection
    ? {
        width: Math.abs(selection.x2 - selection.x1),
        height: Math.abs(selection.y2 - selection.y1),
      }
    : null;

  const inspectorPage = selection?.pageNum ?? visiblePage;
  const inspectorOperators = pageStates[inspectorPage]?.operators ?? [];
  const inspectorSelectionBBox = selection?.pageNum === inspectorPage ? getSelectionBBox() : null;
  const inspectorHoveredIdx = hoveredOperator?.pageNum === inspectorPage ? hoveredOperator.index : -1;

  return (
    <div className="flex flex-col h-screen bg-(--bg0) text-(--text0) overflow-hidden font-sans">
      {/* Loading bar */}
      {loading && (
        <div
          className="fixed top-0 left-0 right-0 h-0.5 z-50"
          style={{
            background: 'linear-gradient(90deg, var(--accent), var(--mauve))',
            animation: 'loading-bar 1.2s infinite',
          }}
        />
      )}

      {/* Error display */}
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 bg-(--red) text-(--bg0) px-4 py-2 rounded font-mono text-sm z-50">
          {error}
        </div>
      )}

      {/* Header */}
      <Header
        filename={filename}
        onFileSelect={handleFileSelect}
        currentPage={visiblePage}
        totalPages={numPages}
        onGoToPage={handleGoToPage}
        scale={scale}
        onScaleChange={setScale}
        showAllBboxes={showAllBboxes}
        onToggleBboxes={handleToggleBboxes}
        disabled={!pdfDoc}
      />

      {/* Main Content */}
      <div className="flex flex-1 min-h-0">
        {/* PDF Viewer */}
        <PDFViewer
          ref={viewerRef}
          pdfDoc={pdfDoc}
          numPages={numPages}
          pageMetrics={pageMetrics}
          pageStates={pageStates}
          loading={loading}
          showAllBboxes={showAllBboxes}
          visibleCategories={visibleCategories}
          onToggleCategory={handleToggleCategory}
          onRenderPage={renderPage}
          selection={selection}
          isSelecting={isSelecting}
          hoveredOperator={hoveredOperator}
          onStartSelection={startSelection}
          onUpdateSelection={updateSelection}
          onEndSelection={endSelection}
          onHoverOperator={setHoveredOperator}
          onCursorMove={handleCursorMove}
          onVisiblePageChange={setVisiblePage}
          onFileDrop={handleFileSelect}
        />

        {/* Resizable Divider */}
        <ResizableDivider
          onResize={setInspectorWidth}
          minWidth={280}
          maxWidth={800}
        />

        {/* Operator Inspector */}
        <div data-inspector-panel style={{ width: inspectorWidth, flex: `0 0 ${inspectorWidth}px` }}>
          <OperatorInspector
            currentPage={inspectorPage}
            operators={inspectorOperators}
            selectionBBox={inspectorSelectionBBox}
            filterMode={filterMode}
            onFilterModeChange={setFilterMode}
            hoveredOpIdx={inspectorHoveredIdx}
            onHoverOperator={(idx) => setHoveredOperator(idx >= 0 ? { pageNum: inspectorPage, index: idx } : null)}
            cursorPage={cursorPos.pageNum}
            cursorX={cursorPos.x}
            cursorY={cursorPos.y}
            selectionPage={selection?.pageNum ?? null}
            selectionWidth={selectionDimensions?.width ?? null}
            selectionHeight={selectionDimensions?.height ?? null}
            visibleCategories={visibleCategories}
          />
        </div>
      </div>

      {/* CSS Animation for loading bar */}
      <style>{`
        @keyframes loading-bar {
          0% { transform: scaleX(0); transform-origin: left; }
          50% { transform: scaleX(0.7); transform-origin: left; }
          100% { transform: scaleX(1); transform-origin: left; opacity: 0; }
        }
      `}</style>
    </div>
  );
}

export default Application;

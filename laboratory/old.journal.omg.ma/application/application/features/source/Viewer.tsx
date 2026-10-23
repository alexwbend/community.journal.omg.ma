import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Popover, Progress, Select, Tag } from "antd";
import { Loader } from "../../components/Loader";
import type { TableCell, TableGroup } from "./Entities";

const SEMANTIC_OPTIONS = [
  { value: 'heading1', label: 'Heading 1' },
  { value: 'heading2', label: 'Heading 2' },
  { value: 'heading3', label: 'Heading 3' },
  { value: 'heading4', label: 'Heading 4' },
  { value: 'heading5', label: 'Heading 5' },
  { value: 'heading6', label: 'Heading 6' },
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'list-item', label: 'List Item' },
  { value: 'code-block', label: 'Code Block' },
];

// PDF.js worker
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://unpkg.com/pdfjs-dist@5.4.449/build/pdf.worker.min.mjs";

export interface Fragment {
  text: string;
  state: {
    font: string;
    fontRef: string;
    fontSize: number;
    x: number;
    y: number;
    charSpacing: number;
    wordSpacing: number;
  };
  baseFont: string;
  width: number;
  height: number;
  page: number;
  pageHeight: number;
  color: string;
  symbol: string;
  symbolSemantic?: string | null;
}

export interface Artifact {
  id: number;
  number: string;
  date: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  fragments?: Fragment[];
  entities?: TableGroup[] | null;
}

export interface SymbolInfo {
  semantic: string | null;
}

interface PDFPageProps {
  pdf: pdfjsLib.PDFDocumentProxy;
  pageNum: number;
  scale: number;
  fragments: Fragment[];
  showAnnotations: boolean;
  symbolInfo: Record<string, SymbolInfo>;
  fingerprint?: number;
  onSemanticChange: (symbolValue: string, semantic: string | null) => void;
  cells: TableCell[];
  showTables: boolean;
}

function PDFPage({ pdf, pageNum, scale, fragments, showAnnotations, symbolInfo, fingerprint, onSemanticChange, cells, showTables }: PDFPageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [hoveredFragment, setHoveredFragment] = useState<number | null>(null);
  const [hoveredCell, setHoveredCell] = useState<number | null>(null);
  const [updatingSymbol, setUpdatingSymbol] = useState<string | null>(null);

  const handleSemanticChange = async (symbolValue: string, semantic: string | null) => {
    setUpdatingSymbol(symbolValue);
    try {
      await fetch(`http://localhost:1337/symbol`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fingerprint, value: symbolValue, semantic }),
      });
      onSemanticChange(symbolValue, semantic);
    } finally {
      setUpdatingSymbol(null);
    }
  };

  // Get page dimensions on mount
  useEffect(() => {
    pdf.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale });
      setDimensions({ width: viewport.width, height: viewport.height });
    });
  }, [pdf, pageNum, scale]);

  // Intersection observer for visibility
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => setIsVisible(entries[0]?.isIntersecting ?? false),
      { rootMargin: "200px" }
    );

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Render page only when visible
  useEffect(() => {
    if (!isVisible || !canvasRef.current) return;

    pdf.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current!;
      const context = canvas.getContext("2d")!;

      canvas.height = viewport.height;
      canvas.width = viewport.width;

      page.render({
        canvasContext: context,
        viewport: viewport,
        canvas: canvas,
      });
    });
  }, [pdf, pageNum, scale, isVisible]);

  return (
    <div
      ref={containerRef}
      className="relative inline-block shadow-lg mb-4 bg-white"
      style={{ width: dimensions.width, height: dimensions.height }}
    >
      {isVisible && <canvas ref={canvasRef} className="block" />}
      {isVisible && showAnnotations && fragments.map((fragment, i) => {
        const left = fragment.state.x * scale;
        const top = (fragment.pageHeight - fragment.state.y) * scale - fragment.height * scale;
        const width = fragment.width * scale;
        const height = fragment.height * scale;
        const isHovered = hoveredFragment === i;

        const info = symbolInfo[fragment.symbol] ?? { semantic: null };

        const popoverContent = (
          <div className="text-xs space-y-1.5 max-w-xs">
            <div className="font-medium text-sm break-all" dir="auto">{fragment.text}</div>
            <div className="border-t pt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-gray-600">
              <span className="text-gray-400">Font</span>
              <span className="font-mono truncate">{fragment.baseFont.replace(/^\//, "")}</span>
              <span className="text-gray-400">Size</span>
              <span>{fragment.state.fontSize}pt</span>
              <span className="text-gray-400">Position</span>
              <span>({fragment.state.x.toFixed(1)}, {fragment.state.y.toFixed(1)})</span>
              <span className="text-gray-400">Dimensions</span>
              <span>{fragment.width.toFixed(1)} × {fragment.height.toFixed(1)}</span>
              <span className="text-gray-400">Symbol</span>
              <span className="font-mono truncate">{fragment.symbol}</span>
              <span className="text-gray-400">Color</span>
              <span className="flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-3 rounded-sm border border-gray-200"
                  style={{ backgroundColor: fragment.color }}
                />
                {fragment.color}
              </span>
            </div>
            <div className="border-t pt-1.5">
              <div className="text-gray-400 mb-1">Semantic Type</div>
              <Select
                size="small"
                allowClear
                placeholder="Set semantic type…"
                value={info.semantic ?? undefined}
                loading={updatingSymbol === fragment.symbol}
                options={SEMANTIC_OPTIONS}
                className="w-full"
                onClick={(e) => e.stopPropagation()}
                onChange={(value) => handleSemanticChange(fragment.symbol, value ?? null)}
                onClear={() => handleSemanticChange(fragment.symbol, null)}
              />
            </div>
          </div>
        );

        return (
          <Popover
            key={i}
            content={popoverContent}
            trigger="hover"
            placement="right"
            mouseEnterDelay={0.15}
            overlayStyle={{ maxWidth: 300 }}
          >
            <div
              onMouseEnter={() => setHoveredFragment(i)}
              onMouseLeave={() => setHoveredFragment(null)}
              style={{
                position: "absolute",
                left,
                top,
                width,
                height,
                backgroundColor: fragment.color,
                opacity: isHovered ? 0.45 : 0.2,
                border: isHovered
                  ? `1px solid ${fragment.color}`
                  : !info.semantic
                  ? "4px solid red"
                  : "none",
                cursor: "pointer",
                transition: "opacity 0.15s",
                zIndex: 1,
              }}
            />
          </Popover>
        );
      })}
      {isVisible && showTables && (() => {
        const ph = fragments[0]?.pageHeight ?? (dimensions.height / scale);
        return cells.map((cell, i) => {
          const left = cell.x * scale;
          const top = (ph - (cell.y + cell.h)) * scale;
          const width = cell.w * scale;
          const height = cell.h * scale;
          const isHovered = hoveredCell === i;

          const popoverContent = (
            <div className="text-xs space-y-1.5 max-w-xs">
              <div className="flex items-center gap-2">
                <Tag color="teal">Row {cell.row + 1}</Tag>
                <Tag color="cyan">Col {cell.col + 1}</Tag>
              </div>
              <div className="border-t pt-1.5 font-medium" dir="auto">
                {cell.text.trim() || <span className="text-gray-400 italic">empty</span>}
              </div>
              <div className="text-gray-400">
                {cell.w.toFixed(0)} × {cell.h.toFixed(0)} pt at ({cell.x.toFixed(0)}, {cell.y.toFixed(0)})
              </div>
            </div>
          );

          return (
            <Popover
              key={`cell-${i}`}
              content={popoverContent}
              trigger="hover"
              placement="right"
              mouseEnterDelay={0.1}
              overlayStyle={{ maxWidth: 260 }}
            >
              <div
                onMouseEnter={() => setHoveredCell(i)}
                onMouseLeave={() => setHoveredCell(null)}
                style={{
                  position: "absolute",
                  left,
                  top,
                  width,
                  height,
                  backgroundColor: isHovered ? "rgba(0,180,160,0.25)" : "rgba(0,180,160,0.08)",
                  border: `${isHovered ? 2 : 1}px solid rgba(0,180,160,${isHovered ? 0.9 : 0.5})`,
                  cursor: "pointer",
                  transition: "all 0.12s",
                  zIndex: 2,
                  boxSizing: "border-box",
                }}
              >
                {isHovered && (
                  <div
                    style={{
                      position: "absolute",
                      top: 2,
                      right: 4,
                      fontSize: 9,
                      color: "rgba(0,120,110,0.9)",
                      fontFamily: "monospace",
                      lineHeight: 1,
                      pointerEvents: "none",
                    }}
                  >
                    r{cell.row + 1}·c{cell.col + 1}
                  </div>
                )}
              </div>
            </Popover>
          );
        });
      })()}
    </div>
  );
}

interface ViewerProps {
  artifact: Artifact;
  fingerprint?: number;
  symbolInfo: Record<string, SymbolInfo>;
  onSemanticChange: (symbolValue: string, semantic: string | null) => void;
  entities?: TableGroup[] | null;
}

export default function Viewer({ artifact, fingerprint, symbolInfo, onSemanticChange: handleSemanticChange, entities }: ViewerProps) {
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [showTables, setShowTables] = useState(true);
  const scale = 1.5;

  const fragments = artifact.fragments ?? [];
  const total = fragments.length;
  const withSemantic = fragments.filter(f => symbolInfo[f.symbol]?.semantic).length;
  const coverage = total > 0 ? Math.round((withSemantic / total) * 100) : 0;

  // Group fragments by page number
  const fragmentsByPage = (artifact.fragments ?? []).reduce<Record<number, Fragment[]>>(
    (acc, fragment) => {
      (acc[fragment.page] ??= []).push(fragment);
      return acc;
    },
    {}
  );

  // Group table cells by page
  const cellsByPage = (entities ?? []).reduce<Record<number, TableCell[]>>(
    (acc, table) => {
      (acc[table.page] ??= []).push(...table.cells);
      return acc;
    },
    {}
  );

  const pdfUrl = `https://<public-r2-bucket>.r2.dev/${artifact.number}.pdf`;

  useEffect(() => {
    setLoading(true);
    setError(null);

    pdfjsLib
      .getDocument(pdfUrl)
      .promise.then((pdfDoc) => {
        setPdf(pdfDoc);
        setTotalPages(pdfDoc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [pdfUrl]);

  if (error) {
    return (
      <div className="text-center">
        <div className="text-red-500 text-lg">Error loading PDF</div>
        <div className="text-gray-500 mt-2">{error}</div>
      </div>
    );
  }

  if (loading) {
    return <Loader />;
  }

  return (
    <div className="flex flex-col items-center overflow-auto h-full">
      <div className="sticky top-0 z-10 mb-2 flex flex-col items-center gap-1 w-full px-2 py-2 bg-white border-b border-gray-200 shadow-sm">
        <div className="flex items-center gap-3 w-full">
          <button
            onClick={() => setShowAnnotations((v) => !v)}
            className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
              showAnnotations
                ? "bg-blue-500 text-white hover:bg-blue-600"
                : "bg-gray-200 text-gray-700 hover:bg-gray-300"
            }`}
          >
            {showAnnotations ? "Hide" : "Show"} Fragments
          </button>
          {(entities?.length ?? 0) > 0 && (
            <button
              onClick={() => setShowTables((v) => !v)}
              className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                showTables
                  ? "bg-teal-500 text-white hover:bg-teal-600"
                  : "bg-gray-200 text-gray-700 hover:bg-gray-300"
              }`}
            >
              {showTables ? "Hide" : "Show"} Tables
            </button>
          )}
          <span className="text-xs text-gray-500">{withSemantic}/{total} labeled</span>
        </div>
        <Progress
          percent={coverage}
          size="small"
          strokeColor={coverage === 100 ? "#52c41a" : "#1677ff"}
          className="w-full"
        />
      </div>
      {Array.from({ length: totalPages }, (_, i) => (
        <PDFPage
          key={i + 1}
          pdf={pdf!}
          pageNum={i + 1}
          scale={scale}
          fragments={fragmentsByPage[i + 1] ?? []}
          showAnnotations={showAnnotations}
          symbolInfo={symbolInfo}
          fingerprint={fingerprint}
          onSemanticChange={handleSemanticChange}
          cells={cellsByPage[i + 1] ?? []}
          showTables={showTables}
        />
      ))}
    </div>
  );
}
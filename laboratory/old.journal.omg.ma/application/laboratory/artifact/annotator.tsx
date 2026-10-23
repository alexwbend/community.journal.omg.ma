import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import * as pdfjsLib from 'pdfjs-dist';
import source_pdf from "./source/BO_7462_Ar.pdf";
import annotationsData from "./annotations.json";

// PDF.js worker - match installed pdfjs-dist version
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';

interface TextFragment {
  text: string;
  state: {
    font: string;
    fontSize: number;
    x: number;
    y: number;
    charSpacing: number;
    wordSpacing: number;
  };
  width: number;
  height: number;
  page: number;
  pageHeight: number;
  color: string;
  isRTL: boolean;
}

interface AnnotationData {
  page: number;
  type: 'highlight' | 'comment';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
}

// Convert hex color to rgba with alpha
const hexToRgba = (hex: string, alpha: number) => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const TextAnnotation = ({ fragment, scale }: { fragment: TextFragment; scale: number }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  // PDF coordinates are from bottom-left, convert to top-left
  // Use pageHeight from fragment data to ensure consistency with extraction
  const style = {
    left: fragment.state.x * scale,
    top: (fragment.pageHeight - fragment.state.y) * scale,
    width: fragment.width * scale,
    height: fragment.height * scale,
    backgroundColor: hexToRgba(fragment.color, isHovered ? 0.6 : 0.4),
  };

  return (
    <div
      className="absolute pointer-events-auto cursor-pointer"
      style={style}
      onMouseEnter={() => { setShowTooltip(true); setIsHovered(true); }}
      onMouseLeave={() => { setShowTooltip(false); setIsHovered(false); }}
    >
      {showTooltip && (
        <div
          className="absolute bg-gray-800 text-white px-3 py-2 rounded text-sm max-w-xs z-50 shadow-lg whitespace-nowrap"
          style={{ top: '100%', left: 0, marginTop: 4, fontSize: 14 }}
        >
          {fragment.text} ({fragment.state.font}, {fragment.state.fontSize}pt)
        </div>
      )}
    </div>
  );
};

const Annotation = ({ annotation, scale }: { annotation: AnnotationData; scale: number }) => {
  const [showTooltip, setShowTooltip] = useState(false);

  const style = {
    left: annotation.x * scale,
    top: annotation.y * scale,
    width: annotation.width * scale,
    height: annotation.height * scale,
  };

  const typeClasses = annotation.type === 'highlight'
    ? 'bg-yellow-300/40 border border-amber-400/60 hover:bg-yellow-300/60'
    : 'bg-blue-400/30 border-2 border-blue-500/80 rounded';

  return (
    <div
      className={`absolute pointer-events-auto cursor-pointer ${typeClasses}`}
      style={style}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      {showTooltip && annotation.text && (
        <div
          className="absolute bg-gray-800 text-white px-3 py-2 rounded text-sm max-w-xs z-50 shadow-lg"
          style={{ top: '100%', left: 0, marginTop: 4 }}
        >
          {annotation.text}
        </div>
      )}
    </div>
  );
};

const PDFPage = ({ pdf, pageNum, scale, annotations, textFragments }: { pdf: pdfjsLib.PDFDocumentProxy; pageNum: number; scale: number; annotations: AnnotationData[]; textFragments: TextFragment[] }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [pageHeight, setPageHeight] = useState(0);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;

    pdf.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current!;
      const context = canvas.getContext('2d')!;

      canvas.height = viewport.height;
      canvas.width = viewport.width;
      setDimensions({ width: viewport.width, height: viewport.height });
      setPageHeight(page.getViewport({ scale: 1 }).height);

      page.render({
        canvasContext: context,
        viewport: viewport,
      });
    });
  }, [pdf, pageNum, scale]);

  const pageAnnotations = annotations.filter(a => a.page === pageNum);
  const pageTextFragments = textFragments.filter(f => f.page === pageNum);

  return (
    <div className="relative inline-block shadow-lg mb-4">
      <canvas ref={canvasRef} className="block" />
      <div
        className="absolute top-0 left-0 pointer-events-none"
        style={{ width: dimensions.width, height: dimensions.height }}
      >
        {pageTextFragments.map((fragment, idx) => (
          <TextAnnotation
            key={idx}
            fragment={fragment}
            scale={scale}
          />
        ))}
        {pageAnnotations.map((annotation, idx) => (
          <Annotation
            key={idx}
            annotation={annotation}
            scale={scale}
          />
        ))}
      </div>
    </div>
  );
};

const PDFViewer = ({ url, annotations = [], textFragments = [] }: { url: string; annotations?: AnnotationData[]; textFragments?: TextFragment[] }) => {
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const scale = 1.5;

  useEffect(() => {
    if (!url) return;

    setLoading(true);
    setError(null);

    pdfjsLib.getDocument(url).promise
      .then((pdfDoc) => {
        setPdf(pdfDoc);
        setTotalPages(pdfDoc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [url]);

  if (error) {
    return (
      <div className="p-8 text-center">
        <div className="text-red-500 text-lg">Error loading PDF</div>
        <div className="text-gray-500 mt-2">{error}</div>
      </div>
    );
  }

  if (loading) {
    return <div className="p-8 text-gray-500">Loading PDF...</div>;
  }

  return (
    <div className="flex flex-col items-center p-4">
      {Array.from({ length: totalPages }, (_, i) => (
        <PDFPage
          key={i + 1}
          pdf={pdf!}
          pageNum={i + 1}
          scale={scale}
          annotations={annotations}
          textFragments={textFragments}
        />
      ))}
    </div>
  );
};

const Application = () => {
  const pdfUrl = source_pdf;
  const textFragments = annotationsData as TextFragment[];

  const annotations: AnnotationData[] = [];

  return (
    <div className="min-h-screen">
      <PDFViewer url={pdfUrl} annotations={annotations} textFragments={textFragments} />
    </div>
  );
};

const root = createRoot(document.getElementById('application')!);
root.render(<Application />);

import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useParams } from "react-router";
import { useState, useEffect, useRef } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Button } from "antd";
import Markdown from "react-markdown";

// PDF.js worker - use unpkg for latest versions
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://unpkg.com/pdfjs-dist@5.4.449/build/pdf.worker.min.mjs";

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
}

interface LineAnnotation {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  page?: number;
  pageHeight?: number;
}

interface ParagraphAnnotation {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  page?: number;
  color?: string;
  text?: string;
  lines?: {
    fragments?: { value: string }[];
  }[];
}

type SemanticType = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'p' | null;

// Convert hex color to rgba with alpha
const hexToRgba = (hex: string, alpha: number) => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const TextAnnotation = ({
  fragment,
  scale,
}: {
  fragment: TextFragment;
  scale: number;
}) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  // PDF coordinates are from bottom-left, convert to top-left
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
      onMouseEnter={() => {
        setShowTooltip(true);
        setIsHovered(true);
      }}
      onMouseLeave={() => {
        setShowTooltip(false);
        setIsHovered(false);
      }}
    >
      {showTooltip && (
        <div
          className="absolute bg-gray-800 text-white px-3 py-2 rounded text-sm z-50 shadow-lg whitespace-nowrap"
          style={{ top: "100%", left: 0, marginTop: 4, fontSize: 14 }}
        >
          {fragment.text} ({fragment.state.font}, {fragment.state.fontSize}pt, x: {fragment.state.x.toFixed(2)}, y: {fragment.state.y.toFixed(2)})
        </div>
      )}
    </div>
  );
};

const LineBox = ({
  line,
  scale,
  pageHeight,
}: {
  line: LineAnnotation;
  scale: number;
  pageHeight: number;
}) => {
  const style = {
    left: line.x * scale,
    top: (pageHeight - line.y - line.h) * scale,
    width: line.w * scale,
    height: line.h * scale,
  };

  return (
    <div
      className="absolute border-2 border-blue-500 pointer-events-none"
      style={style}
    />
  );
};

const ParagraphBox = ({
  paragraph,
  scale,
  pageHeight,
  semanticType,
  onSemanticChange,
}: {
  paragraph: ParagraphAnnotation;
  scale: number;
  pageHeight: number;
  semanticType?: SemanticType;
  onSemanticChange?: (key: number, type: SemanticType) => void;
}) => {
  const [showMenu, setShowMenu] = useState(false);
  const padding = 5;
  const style = {
    left: Math.ceil((paragraph.x * scale) - padding),
    top: Math.ceil(((pageHeight - paragraph.y - paragraph.h) * scale) - padding),
    width: Math.ceil((paragraph.w * scale) + (padding * 2)),
    height: Math.ceil((paragraph.h * scale) + (padding * 2)),
  };

  const semanticOptions: { value: SemanticType; label: string }[] = [
    { value: 'h1', label: 'Heading 1' },
    { value: 'h2', label: 'Heading 2' },
    { value: 'h3', label: 'Heading 3' },
    { value: 'h4', label: 'Heading 4' },
    { value: 'h5', label: 'Heading 5' },
    { value: 'p', label: 'Paragraph' },
    { value: null, label: 'None' },
  ];

  const getBorderColor = () => {
    if (semanticType) {
      const colors: Record<string, string> = {
        h1: '#dc2626', h2: '#ea580c', h3: '#ca8a04',
        h4: '#16a34a', h5: '#0891b2', p: '#7c3aed'
      };
      return colors[semanticType] ?? paragraph.color ?? '#ef4444';
    }
    return paragraph.color ?? '#ef4444';
  };

  return (
    <div
      className="absolute border-2 pointer-events-auto cursor-pointer"
      style={{ ...style, borderColor: getBorderColor() }}
      onClick={() => setShowMenu(!showMenu)}
    >
      {semanticType && (
        <span className="absolute -top-5 left-0 text-xs font-bold px-1 rounded" style={{ backgroundColor: getBorderColor(), color: 'white' }}>
          {semanticType}
        </span>
      )}
      {showMenu && (
        <div
          className="absolute bg-white shadow-lg rounded border z-50"
          style={{ top: '100%', left: 0, marginTop: 4 }}
          onClick={(e) => e.stopPropagation()}
        >
          {semanticOptions.map((opt) => (
            <div
              key={opt.value ?? 'none'}
              className={`px-3 py-1 hover:bg-gray-100 cursor-pointer text-sm whitespace-nowrap ${
                semanticType === opt.value ? 'bg-blue-100' : ''
              }`}
              onClick={() => {
                onSemanticChange?.(paragraph.key, opt.value);
                setShowMenu(false);
              }}
            >
              {opt.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const PDFPage = ({
  pdf,
  pageNum,
  scale,
  textFragments,
  lines,
  paragraphs,
  semanticMap,
  onSemanticChange,
}: {
  pdf: pdfjsLib.PDFDocumentProxy;
  pageNum: number;
  scale: number;
  textFragments: TextFragment[];
  lines: LineAnnotation[];
  paragraphs: ParagraphAnnotation[];
  semanticMap: Record<number, SemanticType>;
  onSemanticChange: (key: number, type: SemanticType) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [pageHeight, setPageHeight] = useState(0);

  // Get page dimensions on mount (doesn't render the page)
  useEffect(() => {
    pdf.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale });
      setDimensions({ width: viewport.width, height: viewport.height });
      // Store unscaled page height for coordinate conversion
      const unscaledViewport = page.getViewport({ scale: 1 });
      setPageHeight(unscaledViewport.height);
    });
  }, [pdf, pageNum, scale]);

  // Intersection observer for visibility
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => setIsVisible(entries[0]?.isIntersecting ?? false),
      { rootMargin: "200px" } // Pre-load pages 200px before they're visible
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

  const pageTextFragments = textFragments.filter((f) => f.page === pageNum);
  const pageLines = lines.filter((l) => l.page === pageNum);
  const pageParagraphs = paragraphs.filter((p) => p.page === pageNum);

  return (
    <div
      ref={containerRef}
      className="relative inline-block shadow-lg mb-4 bg-white"
      style={{ width: dimensions.width, height: dimensions.height }}
    >
      {isVisible && <canvas ref={canvasRef} className="block" />}
      {isVisible && (
        <div
          className="absolute top-0 left-0 pointer-events-none"
          style={{ width: dimensions.width, height: dimensions.height }}
        >
          {pageParagraphs.map((paragraph, idx) => (
            <ParagraphBox
              key={`para-${idx}`}
              paragraph={paragraph}
              scale={scale}
              pageHeight={pageHeight}
              semanticType={semanticMap[paragraph.key]}
              onSemanticChange={onSemanticChange}
            />
          ))}
          {pageLines.map((line, idx) => (
            <LineBox key={`line-${idx}`} line={line} scale={scale} pageHeight={pageHeight} />
          ))}
          {pageTextFragments.map((fragment, idx) => (
            <TextAnnotation key={`token-${idx}`} fragment={fragment} scale={scale} />
          ))}
        </div>
      )}
    </div>
  );
};

const PDFViewer = ({
  url,
  textFragments = [],
  lines = [],
  paragraphs = [],
  semanticMap,
  onSemanticChange,
}: {
  url: string;
  textFragments?: TextFragment[];
  lines?: LineAnnotation[];
  paragraphs?: ParagraphAnnotation[];
  semanticMap: Record<number, SemanticType>;
  onSemanticChange: (key: number, type: SemanticType) => void;
}) => {
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const scale = 1.5;

  useEffect(() => {
    if (!url) return;

    setLoading(true);
    setError(null);

    pdfjsLib
      .getDocument(url)
      .promise.then((pdfDoc) => {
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
    <div className="flex flex-col items-center p-4 overflow-auto h-full shrink-0">
      {Array.from({ length: totalPages }, (_, i) => (
        <PDFPage
          key={i + 1}
          pdf={pdf!}
          pageNum={i + 1}
          scale={scale}
          textFragments={textFragments}
          lines={lines}
          paragraphs={paragraphs}
          semanticMap={semanticMap}
          onSemanticChange={onSemanticChange}
        />
      ))}
    </div>
  );
};

const MarkupPreview = ({
  paragraphs,
  semanticMap,
}: {
  paragraphs: ParagraphAnnotation[];
  semanticMap: Record<number, SemanticType>;
}) => {
  const sortedParagraphs = [...paragraphs].sort((a, b) => {
    // Sort by page first
    if (a.page !== b.page) return (a.page ?? 0) - (b.page ?? 0);
    // Then by y descending (higher y = top of page in PDF coords)
    // Use a larger tolerance (50px) to group items on same visual row
    if (Math.abs(a.y - b.y) > 50) return b.y - a.y;
    // For same row, sort by x descending (higher x = right side, comes first for RTL)
    return b.x - a.x;
  });

  const getParagraphText = (p: ParagraphAnnotation): string => {
    if (p.lines && p.lines.length > 0) {
      return p.lines
        .map((line) => (line.fragments ?? []).map((f) => f.text).reverse().join(''))
        .join(' ');
    }
    return p.text ?? `[Paragraph ${p.key}]`;
  };

  const markdown = sortedParagraphs
    .filter((p) => semanticMap[p.key])
    .map((p) => {
      const tag = semanticMap[p.key];
      const text = getParagraphText(p);
      const prefix = {
        h1: '# ',
        h2: '## ',
        h3: '### ',
        h4: '#### ',
        h5: '##### ',
        p: '',
      }[tag!] ?? '';
      return `${prefix}${text}`;
    })
    .join('\n\n');

  return (
    <div className="flex flex-col gap-2 h-full">
      <div className="bg-gray-100 p-4 rounded overflow-auto flex-1 prose prose-sm max-w-none" dir="rtl">
        {markdown ? (
          <Markdown>{markdown}</Markdown>
        ) : (
          <span className="text-gray-500 text-sm">(Select semantic types for paragraphs)</span>
        )}
      </div>
    </div>
  );
};

function Issue() {
  const { number } = useParams<{ number: string }>();

  const query = useQuery({
    queryKey: ["issue", number],
    queryFn: async () =>
      fetch(new URL(`/issue/${number}`, "http://localhost:1337")).then(
        (response) => response.json()
      ),
  });

  const mutation = useMutation({
    mutationFn: async () =>
      fetch(new URL(`/issue/${number}/parse`, "http://localhost:1337"), {
        method: "POST",
      }),
    onSuccess: () => {
      query.refetch();
    },
  });

  const issue = query.data;
  const [showFragments, setShowFragments] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [showParagraphs, setShowParagraphs] = useState(true);
  const [semanticMap, setSemanticMap] = useState<Record<number, SemanticType>>({});

  const handleSemanticChange = (key: number, type: SemanticType) => {
    // Find the paragraph that was clicked
    const clickedParagraph = paragraphs.find((p) => p.key === key);
    if (!clickedParagraph) return;

    // Find all paragraphs with the same signature (color)
    const matchingParagraphs = paragraphs.filter(
      (p) => p.color === clickedParagraph.color
    );

    setSemanticMap((prev) => {
      const next = { ...prev };
      for (const p of matchingParagraphs) {
        if (type === null) {
          delete next[p.key];
        } else {
          next[p.key] = type;
        }
      }
      return next;
    });
  };

  const tokens = issue?.fragments?.tokens ?? [];
  const lines = issue?.fragments?.groups?.lines ?? [];
  const paragraphs = issue?.fragments?.groups?.paragraphs ?? [];

  console.log("fragments keys:", Object.keys(issue?.fragments ?? {}));
  console.log("groups keys:", Object.keys(issue?.fragments?.groups ?? {}));
  console.log("lines count:", lines.length);
  console.log("first line:", JSON.stringify(lines[0], null, 2));

  return (
    <div className="p-4 h-full flex gap-4">
      {query.isSuccess && (
        <PDFViewer
          url={`https://<public-r2-bucket>.r2.dev/${issue.number}.pdf`}
          textFragments={showFragments ? tokens : []}
          lines={showLines ? lines : []}
          paragraphs={showParagraphs ? paragraphs : []}
          semanticMap={semanticMap}
          onSemanticChange={handleSemanticChange}
        />
      )}
      <div className="flex flex-col gap-4">
        <div className="flex justify-end gap-2">
          <a
            href={`https://<public-r2-bucket>.r2.dev/${issue?.number}.pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline flex items-center"
          >
            open pdf
          </a>
          <Button
            className="cursor-pointer"
            onClick={() => setShowFragments((v) => !v)}
          >
            {showFragments ? "hide" : "show"} tokens
          </Button>
          <Button
            className="cursor-pointer"
            onClick={() => setShowLines((v) => !v)}
          >
            {showLines ? "hide" : "show"} lines
          </Button>
          <Button
            className="cursor-pointer"
            onClick={() => setShowParagraphs((v) => !v)}
          >
            {showParagraphs ? "hide" : "show"} paragraphs
          </Button>
          <Button
            className="cursor-pointer"
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
          >
            parse
          </Button>
        </div>
        <div className="flex-1 overflow-hidden">
          <MarkupPreview paragraphs={paragraphs} semanticMap={semanticMap} />
        </div>
      </div>
    </div>
  );
}

function Issues() {
  const [page, setPage] = useState(1);
  const limit = 20;

  const query = useQuery({
    queryKey: ["issues", page],
    queryFn: async () => {
      const url = new URL("/issue", "http://localhost:1337");
      url.searchParams.set("page", String(page));
      url.searchParams.set("limit", String(limit));
      return fetch(url).then((response) => response.json());
    },
  });

  const totalPages = query.data?.pagination?.pages ?? 1;

  return (
    <div className="p-2 flex flex-col gap-4">
      <h1 className="text-lg">issues</h1>
      <div className="flex flex-col gap-2">
        {query.data?.data.map((issue: { id: string; number: string }) => (
          <Link
            key={issue.id}
            to={`/issues/${issue.number}`}
            className="text-blue-600 hover:underline"
          >
            <h1>{issue.number}</h1>
          </Link>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <Button
          size="small"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous
        </Button>
        <span className="text-sm text-gray-600">
          {page} / {totalPages}
        </span>
        <Button
          size="small"
          disabled={page >= totalPages}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

function Application() {
  return (
    <div className="h-screen flex divide-x">
      <div className="w-64">
        <Issues />
      </div>
      <div className="grow">
        <Routes>
          <Route path="/issues/:number" element={<Issue />} />
        </Routes>
      </div>
    </div>
  );
}

const queryClient = new QueryClient();

const root = createRoot(document.getElementById("application")!);
root.render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <Application />
    </BrowserRouter>
  </QueryClientProvider>
);
